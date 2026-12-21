// Gameplay statistics (#564, #565, #566, part of #562): each mind's per-game counters (`PlayerState.stats`) and the
// explicit ship-wide ledger (`GameState.shipStats`), kept in sparse maps (untouched keys omitted so `viewDiff` and
// replay chunks stay tiny) and hidden from every view until `phase === "ended"`.
// This file is the only place `PlayerState.stats` and `GameState.shipStats` change (tools/tests/stats/statsWrites.test.ts).

import { MULTI_PLAYER_STAT_IDS, SKILL_STAT_IDS, type GeneralStatId, type MultiPlayerStatId, type ShipMaxStatId, type ShipMinStatId, type ShipStatId, type StatId } from "./statIds.ts";
import type { GameState, PlayerState } from "./types.ts";

/** Per-mind stats that never mirror to `state.shipStats`: multi-player stats (different ship-wide id) and skill stats (per mind only, #760). */
const PER_MIND_ONLY_STATS: ReadonlySet<StatId> = new Set<StatId>([...MULTI_PLAYER_STAT_IDS, ...SKILL_STAT_IDS]);

/**
 * Adds `n` (default 1) to `player.stats[stat]` and, for single-player stats, to `state.shipStats[stat]`. Counts across
 * multiplayer, single player, pre-selection, and both roles; taking over an unclaimed body during pre-selection
 * (`takeOver` in `preselection.ts`) keeps any pre-selection stats already recorded on it. No-op once `phase === "ended"`,
 * on an unclaimed body (`isUnclaimed`, #529), or when `n` is not a positive finite number. Mutates a state the caller
 * already cloned.
 */
export function recordStat(state: GameState, player: PlayerState, stat: StatId, n = 1): void {
  // `isUnclaimed` (preselection.ts) inlined to keep this leaf module cycle-free, like `glory.ts`.
  if (state.phase === "ended" || player.unclaimed === true || !(n > 0) || !Number.isFinite(n)) return;
  player.stats[stat] = (player.stats[stat] ?? 0) + n;
  if (!PER_MIND_ONLY_STATS.has(stat)) {
    const shipKey = stat as Exclude<GeneralStatId, MultiPlayerStatId>;
    state.shipStats[shipKey] = (state.shipStats[shipKey] ?? 0) + n;
  }
}

/**
 * Records a multi-player event under the same stat id: adds `n` (default 1) to each eligible player's
 * `player.stats[stat]` and once to `state.shipStats[stat]`. No-op once `phase === "ended"`, when `n` is not a positive
 * finite number, or when no eligible (claimed) player is passed. Mutates a state the caller already cloned.
 */
export function recordGroupStat(state: GameState, players: readonly PlayerState[], stat: Exclude<GeneralStatId, MultiPlayerStatId>, n = 1): void {
  if (state.phase === "ended" || !(n > 0) || !Number.isFinite(n)) return;
  let any = false;
  for (const p of players) {
    if (p.unclaimed === true) continue;
    p.stats[stat] = (p.stats[stat] ?? 0) + n;
    any = true;
  }
  if (any) state.shipStats[stat] = (state.shipStats[stat] ?? 0) + n;
}

/**
 * Adds `n` (default 1) to `state.shipStats[stat]`. Used for pure ship-wide stats and once-per-event multi-player
 * counterparts (`ship_sectors_explored`, `expeditions_launched`). No-op once `phase === "ended"` or when `n` is not a
 * positive finite number. Mutates a state the caller already cloned.
 */
export function recordShipStat(state: GameState, stat: ShipStatId, n = 1): void {
  if (state.phase === "ended" || !(n > 0) || !Number.isFinite(n)) return;
  state.shipStats[stat] = (state.shipStats[stat] ?? 0) + n;
}

/**
 * Updates a minimum-watermark ship stat (`lowest_hull_reached`, `lowest_oxygen_reached`, `lowest_fuel_reached`).
 * Unlike additive counters, `0` is recorded when reached. No-op once `phase === "ended"` or when `value` is negative or
 * non-finite. Mutates a state the caller already cloned.
 */
export function recordShipMin(state: GameState, stat: ShipMinStatId, value: number): void {
  if (state.phase === "ended" || !Number.isFinite(value) || value < 0) return;
  const prev = state.shipStats[stat];
  state.shipStats[stat] = prev === undefined ? value : Math.min(prev, value);
}

/**
 * Updates a maximum-watermark ship stat (`peak_simultaneous_fires`). Unlike `recordShipMin`, `0` is omitted so a ship
 * that never experienced the event doesn't show a 0 row. No-op once `phase === "ended"` or when `value` is not a
 * positive finite number. Mutates a state the caller already cloned.
 */
export function recordShipMax(state: GameState, stat: ShipMaxStatId, value: number): void {
  if (state.phase === "ended" || !(value > 0) || !Number.isFinite(value)) return;
  const prev = state.shipStats[stat];
  state.shipStats[stat] = prev === undefined ? value : Math.max(prev, value);
}

/**
 * Stamps end-of-game ship-wide snapshots right before `phase` flips to `"ended"` (`endGame` in `victory.ts`):
 * final minimum watermarks (covering ships that never dropped below starting values), `total_cycles`, `total_days`,
 * `humans_survived`, and `mush_survived`.
 */
export function finalizeShipStats(state: GameState): void {
  if (state.phase === "ended") return;
  recordShipMin(state, "lowest_hull_reached", state.ship.hull);
  recordShipMin(state, "lowest_oxygen_reached", state.ship.oxygen);
  recordShipMin(state, "lowest_fuel_reached", state.ship.fuel);
  if (state.cycle > 0) {
    state.shipStats.total_cycles = state.cycle;
    state.shipStats.total_days = Math.floor((state.cycle - 1) / state.config.cyclesPerDay) + 1;
  }
  const humans = state.players.filter((p) => p.alive && p.role === "human" && p.unclaimed !== true).length;
  const mush = state.players.filter((p) => p.alive && p.role === "mush" && p.unclaimed !== true).length;
  if (humans > 0) state.shipStats.humans_survived = humans;
  if (mush > 0) state.shipStats.mush_survived = mush;
}
