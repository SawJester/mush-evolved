// The game's key moments (#913), which the replay's timeline marks and its moment buttons stop at. `GameState.keyMoments`
// gains one where the rules log or announce it. The rules never read it.
//
// - Nobody gets any of it while the game runs: it leaves only in the finished game's replay index (replayChunks.ts).
// - `knownBy` lets the replay hide, with All-seeing off, what the followed player didn't know yet. It is a display
//   filter, not a secret: anyone who can open the replay can turn All-seeing on.
// - Never a killer, or who caused a conversion.
// - Null for good in a game that was under way when this was added: its earlier moments are lost.

import { ANNOUNCEMENTS_CHANNEL, type GameState, type KeyMoment, type PlayerState } from "./types.ts";
import type { DeathCause } from "./death.ts";
import { readChannels } from "./chat.ts";
import { isComatose } from "./statuses.ts";

type Subject = Pick<KeyMoment, "character" | "cause" | "title" | "project" | "research" | "destination">;

function push(state: GameState, kind: KeyMoment["kind"], subject: Subject, who: (p: PlayerState) => boolean, isPublic: boolean): void {
  state.keyMoments?.push({ kind, cycle: state.cycle, ...subject, ...(isPublic && { public: true as const }), knownBy: state.players.filter(who).map((p) => p.mind) });
}

/** A moment everyone's view shows (the crew list, the titles, the ship's state), so everyone but the comatose knows it. */
export function recordPublicMoment(state: GameState, kind: KeyMoment["kind"], subject: Subject = {}): void {
  push(state, kind, subject, (p) => !isComatose(p), true);
}

/** A moment only NERON's announcement tells: known to whoever reads the announcements now. */
export function recordAnnouncedMoment(state: GameState, kind: KeyMoment["kind"], subject: Subject = {}): void {
  push(state, kind, subject, (p) => readChannels(state, p).includes(ANNOUNCEMENTS_CHANNEL), true);
}

/** Someone became Mush, or human again: known to them, to the Mush (who see who is Mush) and to `by`, who cured them. */
export function recordRoleMoment(state: GameState, player: Readonly<PlayerState>, kind: "converted" | "cured", by?: Readonly<PlayerState>): void {
  push(state, kind, { character: player.character }, (p) => p.id === player.id || p.id === by?.id || (p.role === "mush" && !isComatose(p)), false);
}

/**
 * A death: marked when it happens and for everyone, even while the crew doesn't know (owner, 2026-12-27, #464). The cause comes with it whoever is
 * followed, even if they never learned it (owner, 2026-12-27, #737).
 */
export function recordDeathMoment(state: GameState, player: Readonly<PlayerState>, cause: DeathCause): void {
  push(state, "died", { character: player.character, cause }, (p) => p.id === player.id || !isComatose(p), true);
}
