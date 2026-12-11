// Server-only report target resolution against a live GameRoom's authoritative state and chat pages (#74).
// Called by `GameRoom.resolveReport`; never sends hidden state back to a client.

import {
  bodyOf,
  reportContextScan,
  type ChannelId,
  type ChatMessage,
  type GameState,
  type PlayerId,
  type ReportContextMessage,
  type ReportTargetBy,
  type SeatHolder,
} from "@mush2/shared";
import { holderAt } from "./seatHolders.ts";

/** Request sent to `GameRoom.resolveReport` by the report API route (#74). */
export type ResolveReportInput =
  | { targetKind: "player"; target: PlayerId; targetBy: ReportTargetBy; cycle: number | null }
  | { targetKind: "message"; channel: string; seq: number };

/** Server-only resolution of a live room's report target (and message context); never sent to a client. */
export type ResolveReportResult =
  | { ok: true; targetKind: "player"; targetAccountId: string; targetSeat: PlayerId; cycle: number | null }
  | {
      ok: true;
      targetKind: "message";
      targetAccountId: string;
      targetSeat: PlayerId;
      messageId: number;
      channel: ChannelId;
      messageSeq: number;
      cycle: number;
      context: ReportContextMessage[];
    }
  | { ok: false; reason: "not_found" | "single_player" | "not_participant" | "self_report" | "bot_target" | "invalid" };

/** The seat that sent player message `id` (#74): a message's `from` is a body, which a Transfer can move to another seat. */
export const senderKey = (id: number) => `sender:${id}`;

/** What report resolution reads from its room. */
export interface RoomReportHost {
  game(): GameState | null;
  available(): boolean;
  singlePlayer(): boolean;
  accounts(): Readonly<Record<PlayerId, string>>;
  storage: Pick<DurableObjectStorage, "get" | "list">;
}

/**
 * Resolves a player or message report against a live room's authoritative state and chat pages (#74).
 * Re-checks room availability after each storage await so a concurrent retire/reclaim can't race it.
 */
export async function resolveRoomReport(
  host: RoomReportHost,
  reporterAccountId: string,
  request: ResolveReportInput,
): Promise<ResolveReportResult> {
  if (!host.available() || !host.game()) return { ok: false, reason: "not_found" };
  if (host.singlePlayer()) return { ok: false, reason: "single_player" };

  // Build seat holder history from `account:<seat>` and `holder:<seq>` so players who left the ship (#529) can
  // still report and be reported accurately.
  const [accountEntries, holderEntries] = await Promise.all([
    host.storage.list<string>({ prefix: "account:" }),
    host.storage.list<{ seat: PlayerId; accountId: string; at: number }>({ prefix: "holder:" }),
  ]);
  const game = host.available() ? host.game() : null;
  if (!game) return { ok: false, reason: "not_found" };

  const holders: SeatHolder[] = [];
  for (const [key, accountId] of accountEntries) {
    const seat = key.slice("account:".length);
    holders.push({ seat, accountId, fromSeq: 0, at: 0 });
  }
  for (const [key, entry] of holderEntries) {
    const fromSeq = Number(key.slice("holder:".length));
    holders.push({ seat: entry.seat, accountId: entry.accountId, fromSeq, at: entry.at });
  }

  const accounts = host.accounts();
  // Find the reporter's seat: currently aboard, or any seat they held earlier in this game.
  let reporterSeat: PlayerId | undefined = Object.entries(accounts).find(([, acc]) => acc === reporterAccountId)?.[0];
  if (!reporterSeat) {
    for (const h of holders) {
      if (h.accountId === reporterAccountId) reporterSeat = h.seat;
    }
  }
  if (!reporterSeat) return { ok: false, reason: "not_participant" };

  const accountForSeat = (seat: PlayerId, at?: number): string | null => {
    if (at !== undefined) {
      const atMoment = holderAt(holders, seat, { at });
      if (atMoment) return atMoment;
    }
    const current = host.accounts()[seat];
    if (current) return current;
    return holderAt(holders, seat, { seq: Number.MAX_SAFE_INTEGER });
  };

  if (request.targetKind === "player") {
    if (request.cycle !== null && (!Number.isInteger(request.cycle) || request.cycle < 1 || request.cycle > game.cycle)) {
      // i18n-ignore: API reason code
      return { ok: false, reason: "invalid" };
    }
    let targetSeat: PlayerId;
    if (request.targetBy === "body") {
      const targetBody = game.players.find((p) => p.id === request.target);
      if (!targetBody) return { ok: false, reason: "not_found" };
      if (targetBody.isBot) return { ok: false, reason: "bot_target" };
      targetSeat = targetBody.mind;
    } else {
      if (game.phase !== "ended") {
        // i18n-ignore: API reason code
        return { ok: false, reason: "invalid" };
      }
      const targetBodyId = bodyOf(game, request.target);
      const targetBody = targetBodyId ? game.players.find((p) => p.id === targetBodyId) : undefined;
      if (targetBody?.isBot) return { ok: false, reason: "bot_target" };
      targetSeat = request.target;
    }
    const targetAccountId = accountForSeat(targetSeat);
    if (!targetAccountId) return { ok: false, reason: "not_found" };
    if (targetAccountId === reporterAccountId) return { ok: false, reason: "self_report" };
    return { ok: true, targetKind: "player", targetAccountId, targetSeat, cycle: request.cycle };
  }

  // Message report: verify the reporter still holds their seat (a departed account's old seat may have been taken
  // over, infected, or added to private channels since they left, so checking the body's current visibility would
  // leak those channels), then verify readability and extract +-10m cross-channel + >=10 own-channel context.
  if (accounts[reporterSeat] !== reporterAccountId) return { ok: false, reason: "not_found" };
  const reporterBodyId = bodyOf(game, reporterSeat);
  const reporterBody = reporterBodyId ? game.players.find((p) => p.id === reporterBodyId) : undefined;
  if (!reporterBody) return { ok: false, reason: "not_found" };
  const scan = reportContextScan(game, reporterBody, request.channel as ChannelId, request.seq);
  let step = scan.next();
  while (!step.done) {
    const keys = step.value;
    const got = new Map<string, ChatMessage[]>();
    for (let i = 0; i < keys.length; i += 128) {
      for (const [key, page] of await host.storage.get<ChatMessage[]>(keys.slice(i, i + 128))) got.set(key, page);
    }
    if (!host.available() || !host.game()) return { ok: false, reason: "not_found" };
    step = scan.next(got);
  }
  const found = step.value;
  if (!found) return { ok: false, reason: "not_found" };

  const currentGame = host.game();
  if (!currentGame) return { ok: false, reason: "not_found" };
  const senderBody = currentGame.players.find((p) => p.id === found.cited.from);
  if (!senderBody) return { ok: false, reason: "not_found" };
  if (senderBody.isBot) return { ok: false, reason: "bot_target" };
  // The seat that sent it (`sender:<id>`), not the one playing the body now: a Transfer since may have moved the body
  // to another seat. A message from before that key existed falls back to the body's seat now.
  const targetSeat = (await host.storage.get<PlayerId>(senderKey(found.cited.id))) ?? senderBody.mind;
  const targetAccountId = accountForSeat(targetSeat, found.cited.at);
  if (!targetAccountId) return { ok: false, reason: "not_found" };
  if (targetAccountId === reporterAccountId) return { ok: false, reason: "self_report" };

  return {
    ok: true,
    targetKind: "message",
    targetAccountId,
    targetSeat,
    messageId: found.cited.id,
    channel: found.cited.channel,
    messageSeq: found.cited.seq,
    cycle: found.cited.cycle,
    context: found.context,
  };
}
