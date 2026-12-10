// What a sanction does to running ships (#659; sanctions.md, "Enforcement & live rooms"), once it is in D1. The staff
// routes that issue sanctions (#660) call `enforceLive` after `SanctionStore.issueSanction`; a false answer is their
// `roomActionFailed`, and calling it again is safe (a kick answers `not_aboard` once done, a rename sets the same name).
//
// - A site ban always kicks the player off the ship they are aboard (owner, 2026-12-08), whatever the moderator chose.
// - A standalone kick, or a game ban with "also kick", kicks from the room the sanction names (`kickedRoomId`).
// - A name reset renames the player's seat on the ship they are aboard, at once.
// - A warning or a site ban flags the ship they are aboard to read their standing from D1 on their next connect
//   (`GameRoom.checkStanding`); without a flag a game socket connects with no D1 read. For a site ban this covers a
//   kick that failed.
// - A game or site ban drops the account's vote in every language's lobby (owner, 2026-12-09).
// Joining needs nothing here: the Matchmaker reads the account's standing on every join, resume and vote.

import { getServerByName } from "partyserver";
import { LOBBY_LANGUAGES, type SanctionKind, WARNING_KINDS } from "@mush2/shared";
import { accountStoreFor } from "./accountStore.ts";
import type { CheckStandingResult, KickResult, RenameSeatResult } from "./GameRoom.ts";
import { failure, logWarn } from "./log.ts";

export interface LiveRoomDeps {
  /** The ship D1 says the account is aboard, if any (`AccountStore.currentShip`). */
  currentShip: (accountId: string) => Promise<string | null>;
  /** `GameRoom.kick` on that room. */
  kick: (roomId: string, accountId: string) => Promise<KickResult>;
  /** `GameRoom.renameSeat` on that room. */
  renameSeat: (roomId: string, accountId: string, name: string) => Promise<RenameSeatResult>;
  /** `GameRoom.checkStanding` on that room. */
  checkStanding: (roomId: string, accountId: string) => Promise<CheckStandingResult>;
  /** `Matchmaker.dropVote` in every lobby language. */
  dropVote: (accountId: string) => Promise<void>;
}

/** The real rooms, for the staff routes that issue sanctions. */
export function liveRoomDepsFor(env: Env): LiveRoomDeps {
  const room = (roomId: string) => getServerByName(env.GameRoom, roomId);
  return {
    currentShip: (accountId) => accountStoreFor(env).currentShip(accountId),
    kick: async (roomId, accountId) => (await room(roomId)).kick(accountId),
    renameSeat: async (roomId, accountId, name) => (await room(roomId)).renameSeat(accountId, name),
    checkStanding: async (roomId, accountId) => (await room(roomId)).checkStanding(accountId),
    dropVote: async (accountId) => {
      await Promise.all(LOBBY_LANGUAGES.map(async (lang) => (await getServerByName(env.Matchmaker, lang)).dropVote(accountId)));
    },
  };
}

/** The parts of an issued sanction that act on a running ship. */
export interface LiveSanction {
  accountId: string;
  kind: SanctionKind;
  kickedRoomId: string | null;
  resetName: string | null;
}

/** Applies the sanction to the rooms it acts on. True when every room did what it should (or had nothing to do). */
export async function enforceLive(s: LiveSanction, deps: LiveRoomDeps): Promise<boolean> {
  try {
    const refusesResume = s.kind === "site_ban" || WARNING_KINDS.includes(s.kind);
    const current = refusesResume || s.kind === "name_reset" ? await deps.currentShip(s.accountId) : null;
    let ok = true;
    // Before the kick, so a site ban whose kick fails still refuses the next connect.
    if (refusesResume && current !== null && (await deps.checkStanding(current, s.accountId)) === "unavailable") ok = false;
    const kickFrom = new Set<string>();
    if (s.kickedRoomId !== null && (s.kind === "kick" || s.kind === "game_ban" || s.kind === "site_ban")) kickFrom.add(s.kickedRoomId);
    if (s.kind === "site_ban" && current !== null) kickFrom.add(current);
    for (const roomId of kickFrom) {
      const result = await deps.kick(roomId, s.accountId);
      // `single_player`: a single-player game isn't moderated; nothing to do there.
      if (result === "failed" || result === "unavailable") ok = false;
    }
    if (s.kind === "name_reset" && s.resetName !== null && current !== null) {
      const result = await deps.renameSeat(current, s.accountId, s.resetName);
      if (result === "failed" || result === "unavailable") ok = false;
    }
    if (s.kind === "game_ban" || s.kind === "site_ban") {
      // Caught here, so a failed lobby answers false like a failed room; a retry drops the vote again.
      try {
        await deps.dropVote(s.accountId);
      } catch (e) {
        logWarn("drop_vote_failed", failure(e));
        ok = false;
      }
    }
    return ok;
  } catch (e) {
    logWarn("live_sanction_failed", failure(e));
    return false;
  }
}
