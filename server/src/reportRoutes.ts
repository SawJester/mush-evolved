// Player & message reporting routes (#74), routed by auth.ts after its rate limits.
//
//   POST /api/reports                 SubmitReportResponse: files a player, message, joke or post-it report
//   GET  /api/reports/seats?rooms=... ReportSeatsResponse: the signed-in account's own seat in each finished
//                                     multiplayer room it participated in (for /games and /replay/<id>)
//
// Notes are NOT put through the chat filter (they may quote what the filter would hide; only moderators read them).
// Repeat reports from the same reporter on the same target are dropped silently (answering `{ ok: true }`) and do not
// count toward the 10-per-day cap.

import {
  MAX_GAMES_PAGE,
  MAX_REPORT_NOTE_LENGTH,
  type ReportSeatsResponse,
  type SubmitReportRequest,
  type SubmitReportResponse,
} from "@mush2/shared";
import type { currentSession } from "./auth.ts";
import type { ResolveReportInput, ResolveReportResult } from "./GameRoom.ts";
import type { GameStore } from "./gameStore.ts";
import { json, type JsonResponse } from "./http.ts";
import type { NewReport, ReportStore } from "./reportStore.ts";

/** Largest JSON body accepted by POST /api/reports (500-char UTF-8/escaped note + fields). */
export const MAX_REPORT_BODY = 4096;

/** The API reason code for a malformed request (an id the client turns into text). */
const INVALID = "invalid" as const;

/** A room ID as rooms are named (a UUID), checked before it reaches D1 or a Durable Object. */
const ROOM_ID = /^[A-Za-z0-9-]{1,64}$/;

export interface ReportRouteDeps {
  reports: ReportStore;
  games: GameStore;
  now: number;
  session: () => ReturnType<typeof currentSession>;
  /** Calls `GameRoom.resolveReport` on the room's Durable Object. */
  resolveInRoom: (roomId: string, reporterAccountId: string, input: ResolveReportInput) => Promise<ResolveReportResult>;
}

const replySubmit = (
  body: SubmitReportResponse,
  status: 200 | 400 | 401 | 403 | 404 | 429,
  cookies: string[] = [],
): JsonResponse<SubmitReportResponse, 200 | 400 | 401 | 403 | 404 | 429> => json(body, status, cookies);

const statusForFailure = (
  reason: Extract<SubmitReportResponse, { ok: false }>["reason"],
): 400 | 401 | 403 | 404 | 429 => {
  switch (reason) {
    case "signed_out":
      return 401;
    case "not_participant":
      return 403;
    case "not_found":
      return 404;
    case "daily_limit":
    case "rate_limited":
      return 429;
    default:
      return 400;
  }
};

/**
 * Resolves a player report directly from D1 `games`/`game_players` (finished games, without waking the DO).
 * Known gap: `game_players` records only each seat's final holder, so an account that left and was replaced by
 * another player is not recognized as a participant (or reportable by seat) after the game ends.
 */
async function resolveFinishedPlayerReport(
  games: GameStore,
  roomId: string,
  reporterAccountId: string,
  targetSeat: string,
  cycle: number | null,
): Promise<ResolveReportResult | null> {
  const lookup = await games.reportLookup(roomId);
  if (!lookup) return null;
  if (lookup.singlePlayer) return { ok: false, reason: "single_player" };
  if (!lookup.players.some((p) => p.accountId === reporterAccountId)) return { ok: false, reason: "not_participant" };
  const target = lookup.players.find((p) => p.seat === targetSeat);
  if (!target) return { ok: false, reason: "not_found" };
  if (target.isBot) return { ok: false, reason: "bot_target" };
  if (!target.accountId) return { ok: false, reason: "not_found" };
  if (target.accountId === reporterAccountId) return { ok: false, reason: "self_report" };
  if (cycle !== null && (!Number.isInteger(cycle) || cycle < 1 || cycle > lookup.cycles)) return { ok: false, reason: INVALID };
  return { ok: true, targetKind: "player", targetAccountId: target.accountId, targetSeat: target.seat, cycle };
}

/** `POST /api/reports`. */
export async function submitReportRoute(
  body: SubmitReportRequest | null,
  deps: ReportRouteDeps,
): Promise<JsonResponse<SubmitReportResponse, 200 | 400 | 401 | 403 | 404 | 429>> {
  const session = await deps.session();
  if (!session) return replySubmit({ ok: false, reason: "signed_out" }, 401);
  const cookies = session.renewedCookie ? [session.renewedCookie] : [];

  if (!body || !ROOM_ID.test(body.roomId)) return replySubmit({ ok: false, reason: INVALID }, 400, cookies);

  // Note is NOT put through the chat filter (moderators only; may quote filtered text).
  const trimmedNote = body.note !== undefined ? body.note.trim() : "";
  if (trimmedNote.length > MAX_REPORT_NOTE_LENGTH) return replySubmit({ ok: false, reason: INVALID }, 400, cookies);
  const note = trimmedNote.length > 0 ? trimmedNote : null;

  const resolveViaRoom = async (input: ResolveReportInput): Promise<ResolveReportResult> => {
    const status = await deps.games.reportRoomStatus(body.roomId);
    if (!status) return { ok: false, reason: "not_found" };
    if (status.singlePlayer) return { ok: false, reason: "single_player" };
    return deps.resolveInRoom(body.roomId, session.accountId, input);
  };

  let resolved: ResolveReportResult;
  if (body.targetKind === "player") {
    const targetBy = body.targetBy ?? "body";
    const cycle = body.cycle ?? null;
    if (cycle !== null && (!Number.isInteger(cycle) || cycle < 1)) {
      return replySubmit({ ok: false, reason: INVALID }, 400, cookies);
    }
    // Finished-game player reports keyed by seat resolve straight from D1 without waking the DO (and work after reclaim).
    if (targetBy === "seat") {
      const fromDb = await resolveFinishedPlayerReport(deps.games, body.roomId, session.accountId, body.target, cycle);
      resolved = fromDb ?? (await resolveViaRoom({ targetKind: "player", target: body.target, targetBy, cycle }));
    } else {
      resolved = await resolveViaRoom({ targetKind: "player", target: body.target, targetBy, cycle });
    }
  } else if (body.targetKind === "message") {
    resolved = await resolveViaRoom({
      targetKind: "message",
      channel: body.channel,
      seq: body.seq,
    });
  } else if (body.targetKind === "joke") {
    resolved = await resolveViaRoom({ targetKind: "joke", body: body.body, seq: body.seq });
  } else {
    resolved = await resolveViaRoom({ targetKind: "post_it", item: body.item });
  }

  const isText = body.targetKind === "joke" || body.targetKind === "post_it";
  if (!resolved.ok && resolved.reason === "bot_target" && isText) {
    // Nobody may learn who wrote a joke or a post-it (#978), so a bot's is answered like anyone's, and dropped.
    const isOverLimit = await deps.reports.isAtDailyLimit(session.accountId, deps.now);
    return isOverLimit ? replySubmit({ ok: false, reason: "daily_limit" }, 429, cookies) : replySubmit({ ok: true }, 200, cookies);
  }
  if (!resolved.ok) {
    return replySubmit({ ok: false, reason: resolved.reason }, statusForFailure(resolved.reason), cookies);
  }

  const { ok: _ok, ...target } = resolved;
  const newReport: NewReport = { ...target, roomId: body.roomId, reporterAccountId: session.accountId, reason: body.reason, note };

  const stored = await deps.reports.submit(newReport, deps.now);
  if (stored.outcome === "daily_limit") {
    return replySubmit({ ok: false, reason: "daily_limit" }, 429, cookies);
  }
  // Both "created" and "duplicate" answer `{ ok: true }` so the reporter sees only "Report sent".
  return replySubmit({ ok: true }, 200, cookies);
}

/** `GET /api/reports/seats?rooms=id1,id2,...`: which of these finished multiplayer rooms the signed-in user played in. */
export async function reportSeatsRoute(
  roomsParam: string | undefined,
  deps: Pick<ReportRouteDeps, "games" | "session">,
): Promise<JsonResponse<ReportSeatsResponse, 200 | 400 | 401>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" as const }, 401);
  const cookies = session.renewedCookie ? [session.renewedCookie] : [];

  if (!roomsParam) return json({ ok: true as const, seats: {} }, 200, cookies);
  const ids = [...new Set(roomsParam.split(",").filter((s) => s.length > 0))];
  if (ids.length > MAX_GAMES_PAGE || ids.some((id) => !ROOM_ID.test(id))) {
    return json({ ok: false, reason: INVALID }, 400, cookies);
  }

  const seats = await deps.games.seatsForAccount(session.accountId, ids);
  return json({ ok: true as const, seats }, 200, cookies);
}
