// The disqualification routes (#663), in the /api chain (auth.ts): a finished multiplayer game, or players in it, whose
// stats and glory then don't count. Like staffSanctionRoutes.ts: the session, then `asStaff`, then everything is audited.
//
//   GET  /api/staff/games/<id>/disqualifications       the game's players and its disqualifications (disqualify; audited)
//   POST /api/staff/disqualifications                  disqualify the game or some of its players (disqualify)
//   POST /api/staff/disqualifications/<id>/reverse     reverse one (disqualify)
//
// Hidden information: a whole game's disqualification is public (`FinishedGame.disqualified`); a player's is told only
// to that player (their notice and /api/sanctions/mine) and to staff.
//
// Rank: a player is disqualified, or that is reversed, only by staff who outrank them, as for sanctions (`maySanction`),
// so nobody acts on themselves. The whole game needs only the permission, even from someone who played in it (owner,
// 2026-12-30). Nobody reverses a retired ship's: it had no real ending (`retired_ship`).

import {
  maySanction,
  type DisqualifyRefusal,
  type StaffDisqualifyResponse,
  type StaffGamePlayer,
  type StaffGameResponse,
  type StaffReverseDisqualificationResponse,
} from "@mush2/shared";
import type { StaffDisqualifyRequestBody, StaffReverseDisqualificationRequestBody } from "./apiSchemas.ts";
import type { CurrentSession } from "./auth.ts";
import type { GameStore } from "./gameStore.ts";
import { json, type JsonResponse } from "./http.ts";
import { parseId } from "./sanctionRoutes.ts";
import type { SanctionStore } from "./sanctionStore.ts";
import { type Authorized, asStaff, type StaffDeps } from "./staff.ts";
import { cleanText } from "./staffSanctionRoutes.ts";

export interface StaffDisqualificationRouteDeps extends StaffDeps {
  session: () => Promise<CurrentSession | null>;
  games: GameStore;
  sanctions: SanctionStore;
}

const cookiesOf = (session: CurrentSession | null) => (session?.renewedCookie ? [session.renewedCookie] : []);

/** Which of these accounts `actor` doesn't outrank (`maySanction`), in the order given. */
async function outrankedAccounts(deps: StaffDeps, actor: Authorized, accountIds: readonly string[]): Promise<string[]> {
  const roles = await deps.staff.rolesOf(accountIds);
  return accountIds.filter((id) => !maySanction(actor.roles, roles.get(id) ?? []));
}

/** `GET /api/staff/games/<id>/disqualifications`. */
export async function staffGameRoute(
  roomId: string,
  deps: StaffDisqualificationRouteDeps,
): Promise<JsonResponse<StaffGameResponse, 200 | 401 | 403 | 404>> {
  const session = await deps.session();
  const reply = (r: StaffGameResponse, status: 200 | 401 | 403 | 404) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "disqualify");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const game = await deps.games.staffGame(roomId);
  if (!game) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:not_found", targetRoom: roomId.slice(0, 64), detail: "disqualifications" });
    return reply({ ok: false, reason: "not_found" }, 404);
  }
  const accountIds = game.players.map((p) => p.accountId);
  const [disqualifications, sanctions, outranked] = await Promise.all([
    deps.sanctions.gameDisqualifications(actor.ticket, roomId),
    deps.sanctions.linkableSanctions(accountIds),
    outrankedAccounts(deps, actor, accountIds),
  ]);
  const players = game.players.map((p): StaffGamePlayer => ({ ...p, outranked: outranked.includes(p.accountId) }));
  const staffIds = disqualifications.flatMap((d) => [d.issuedBy, d.reversedBy]).filter((id): id is string => id !== null);
  const names = await deps.accounts.displayNames([...accountIds, ...staffIds]);
  const { endedAt, retired } = game;
  return reply({ ok: true, game: { roomId, endedAt, retired, players, disqualifications, sanctions, names } }, 200);
}

const REFUSAL_STATUS = { invalid: 400, invalid_sanction: 400, not_found: 404, outranked: 403, already_disqualified: 409 } as const;

/** `POST /api/staff/disqualifications`. All of the players named, or none. */
export async function staffDisqualifyRoute(
  body: StaffDisqualifyRequestBody | null,
  deps: StaffDisqualificationRouteDeps,
): Promise<JsonResponse<StaffDisqualifyResponse, 200 | 400 | 401 | 403 | 404 | 409>> {
  const session = await deps.session();
  const reply = (r: StaffDisqualifyResponse, status: 200 | 400 | 401 | 403 | 404 | 409) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "disqualify");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const { roomId } = body;
  const refuse = async (reason: DisqualifyRefusal, targetAccount: string | null = null) => {
    await deps.staff.audit(actor.ticket, {
      outcome: `refused:${reason}`,
      targetRoom: roomId,
      targetAccount,
      detail: body.seats?.join(", ") ?? "game",
    });
    return reply({ ok: false, reason }, REFUSAL_STATUS[reason]);
  };

  const game = await deps.games.staffGame(roomId);
  if (!game) return refuse("not_found");
  const seats = body.seats && new Set(body.seats);
  const chosen = seats ? game.players.filter((p) => seats.has(p.seat)) : null;
  // A seat that isn't a player with an account: a bot, an unknown seat or a deleted account.
  if (seats && chosen?.length !== seats.size) return refuse("invalid");
  if (chosen) {
    const chosenIds = chosen.map((p) => p.accountId);
    const [outranked] = await outrankedAccounts(deps, actor, chosenIds);
    if (outranked !== undefined) return refuse("outranked", outranked);
  }

  const sanctionId = body.sanctionId ?? null;
  if (sanctionId !== null) {
    // An accepted appeal reverses what is linked, so a player's disqualification links only to their own sanction.
    if (chosen && chosen.length !== 1) return refuse("invalid_sanction");
    const linkable = await deps.sanctions.linkableSanctions((chosen ?? game.players).map((p) => p.accountId));
    if (!linkable.some((s) => s.sanctionId === sanctionId)) return refuse("invalid_sanction");
  }

  const players = chosen && chosen.map(({ seat, accountId }) => ({ seat, accountId }));
  const done = await deps.sanctions.disqualify(actor.ticket, {
    roomId,
    players,
    sanctionId,
    ruleCode: body.ruleCode ?? null,
    reason: cleanText(body.reason),
  });
  if (done.ok) return reply({ ok: true, ids: done.ids }, 200);
  const reason = done.reason === "already_disqualified" ? "already_disqualified" : "invalid";
  return reply({ ok: false, reason }, REFUSAL_STATUS[reason]);
}

/** `POST /api/staff/disqualifications/<id>/reverse`. The same rank check as disqualifying. */
export async function staffReverseDisqualificationRoute(
  rawId: string,
  body: StaffReverseDisqualificationRequestBody | null,
  deps: StaffDisqualificationRouteDeps,
): Promise<JsonResponse<StaffReverseDisqualificationResponse, 200 | 400 | 401 | 403 | 404 | 409>> {
  const session = await deps.session();
  const reply = (r: StaffReverseDisqualificationResponse, status: 200 | 400 | 401 | 403 | 404 | 409) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "disqualify");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const id = parseId(rawId);
  const found = id === null ? null : await deps.sanctions.staffDisqualification(id);
  if (id === null || !found) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:not_found", detail: `disqualification ${rawId.slice(0, 32)}` });
    return reply({ ok: false, reason: "not_found" }, 404);
  }
  const outranked = found.accountId === null ? [] : await outrankedAccounts(deps, actor, [found.accountId]);
  if (outranked.length > 0) {
    await deps.staff.audit(actor.ticket, {
      outcome: "refused:outranked",
      targetRoom: found.roomId,
      targetAccount: found.accountId,
      detail: String(id),
    });
    // i18n-ignore: API reason code
    return reply({ ok: false, reason: "outranked" }, 403);
  }
  const outcome = await deps.sanctions.reverseDisqualification(actor.ticket, id, cleanText(body.reason));
  if (outcome === "reversed") return reply({ ok: true }, 200);
  return reply({ ok: false, reason: outcome }, outcome === "not_found" ? 404 : 409);
}
