// ---- Spectating (#514) ------------------------------------------------------
// A dead Mush watches a living Mush teammate's game through their eyes, read-only (owner, 2026-12-17). The watcher
// gets the teammate's own view, with nothing to act on, plus their own dead-Mush channels (graveyard to read and post,
// the Mush channel to read). The server stores whom a seat watches by mind, so a Transfer moves the watch to the new
// body; it resolves that mind to a body with `bodyOf` and checks `canWatch` before every send. Who may watch whom is
// here; the view itself is spectatorView.ts.
//
// The view takes a visibility level. Only "teammate" exists: a Mush may see any private information of another Mush
// while watching. A later, restricted level for Chun spectators is #733.

import { findPlayer } from "./helpers.ts";
import type { GameState, PlayerId, PlayerState } from "./types.ts";

/** How much of the watched seat's view a spectator gets. Only Mush teammates watch for now (#514); Chun's is #733. */
export type SpectatorLevel = "teammate";

/** A dead Mush in a running game: someone who may watch a teammate (whether one is alive is `watchTargets`). */
function mayWatch(state: Readonly<GameState>, viewer: Readonly<PlayerState> | undefined): viewer is PlayerState {
  return state.phase === "playing" && viewer !== undefined && !viewer.alive && viewer.role === "mush";
}

/** A living Mush other than the viewer: someone who may be watched. A cured one is human again, so no longer. */
const watchable = (target: Readonly<PlayerState>, viewer: Readonly<PlayerState>): boolean => target.id !== viewer.id && target.alive && target.role === "mush";

/** Whether body `viewer` may watch body `target` now: a dead Mush watching a living Mush teammate while the game runs. */
export function canWatch(state: Readonly<GameState>, viewer: PlayerId, target: PlayerId): boolean {
  const you = findPlayer(state, viewer);
  const them = findPlayer(state, target);
  return mayWatch(state, you) && them !== undefined && watchable(them, you);
}

/** The bodies `viewer` may watch now, in crew order; empty for anyone who may not watch. */
export function watchTargets(state: Readonly<GameState>, viewer: PlayerId): PlayerId[] {
  const you = findPlayer(state, viewer);
  return mayWatch(state, you) ? state.players.filter((p) => watchable(p, you)).map((p) => p.id) : [];
}

