// How many humans were left over the game (#912), for the end screen's graph: `GameState.humansLeft` starts when the
// Mush are chosen and gains one moment per human lost or won back. The rules never read it.
//
// - Nobody gets any of it before the game ends (it names every Mush). `humansLeftView` is the only way out.
// - It never holds a killer, or who caused a conversion.
// - Null before Mush selection, and for good in a game whose selection came before this was stored: its earlier moments
//   are lost, so it has no graph rather than a wrong one.

import type { GameState, HumansLeft, HumansMomentKind, PlayerState } from "./types.ts";

/**
 * Starts the record as the Mush are chosen: everyone alive aboard, unclaimed bodies included (owner, 2026-12-27), with
 * the Mush as the first moments. Mutates a state the caller already cloned.
 */
export function startHumansLeft(state: GameState): void {
  const aboard = state.players.filter((p) => p.alive);
  state.humansLeft = { start: aboard.length, moments: [] };
  for (const p of aboard) if (p.role === "mush") recordHumansMoment(state, p, "chosen");
}

/** Notes that `player` stopped being a living human, or became one again (`cured`). Mutates a state the caller already cloned. */
export function recordHumansMoment(state: GameState, player: Readonly<PlayerState>, kind: HumansMomentKind): void {
  state.humansLeft?.moments.push({ kind, cycle: state.cycle, mind: player.mind, character: player.character });
}

/** The record once the game has ended; null before that, on a staff-retired ship, and where it wasn't kept. */
export function humansLeftView(state: Readonly<GameState>): HumansLeft | null {
  if (state.phase !== "ended" || state.ending === "retired" || state.humansLeft === null) return null;
  return { start: state.humansLeft.start, moments: state.humansLeft.moments.map((m) => ({ ...m })) };
}
