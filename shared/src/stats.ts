// Gameplay statistics (#565, part of #562): each mind's per-game counters, kept in a sparse map on `PlayerState.stats`
// (untouched keys omitted so `viewDiff` and replay chunks stay tiny) and hidden from every view until `phase === "ended"`.
// This file is the only place `PlayerState.stats` changes (tools/tests/stats/statsWrites.test.ts).

import type { GameState, PlayerState, StatId } from "./types.ts";

/**
 * Adds `n` (default 1) to `player.stats[stat]`. Counts across multiplayer, single player, pre-selection, and both
 * roles; taking over an unclaimed body during pre-selection (`takeOver` in `preselection.ts`) keeps any pre-selection
 * stats already recorded on it. No-op once `phase === "ended"`, on an unclaimed body (`isUnclaimed`, #529), or when
 * `n` is not a positive finite number. Mutates a state the caller already cloned.
 */
export function recordStat(state: GameState, player: PlayerState, stat: StatId, n = 1): void {
  // `isUnclaimed` (preselection.ts) inlined to keep this leaf module cycle-free, like `glory.ts`.
  if (state.phase === "ended" || player.unclaimed === true || !(n > 0) || !Number.isFinite(n)) return;
  player.stats[stat] = (player.stats[stat] ?? 0) + n;
}
