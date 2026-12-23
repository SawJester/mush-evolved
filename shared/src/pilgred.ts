// PILGRED, the Daedalus's faster-than-light reactor, broken at the start; repairing it is the way home (decided 2026-10-21,
// plan in docs/scratchpad/archive/pilgred-plan.md). Progress is state (`GameState.pilgred`), seen only by the living in a room
// with the PILGRED terminal. Once it is repaired, the Commander can return to Sol (actions/return_to_sol.ts).

import { grantGlory } from "./glory.ts";
import { allLaunchKeysIn, hasTitleAccess } from "./titles.ts";
import type { GameState, PlayerState } from "./types.ts";

export const PILGRED_COMPLETE = 100;
/** Repair progress between two of Raluca's glory marks (`pilgredGlory`). */
export const PILGRED_GLORY_STEP = 20;

/** Skills that speed up a repair, each by `config.pilgred.progress.skillBoost` (the original's PILGRED_TAGS). */
export const PILGRED_SKILLS = ["engineer", "physicist"] as const;

/**
 * Raluca's glory for PILGRED rising from `before` to its current progress (#547; owner, 2026-12-03): `PILGRED_MOTHER`
 * for each 20% mark crossed below 100, `PILGRED_MOTHER_DONE` on reaching 100, whoever or whatever raised it.
 */
export function pilgredGlory(state: GameState, before: number): void {
  const step = PILGRED_GLORY_STEP;
  const mark = (progress: number) => Math.floor(Math.min(progress, PILGRED_COMPLETE) / step);
  const from = Math.max(0, mark(before));
  const to = mark(state.pilgred.progress);
  for (let m = from + 1; m <= to; m++) grantGlory(state, m * step >= PILGRED_COMPLETE ? "PILGRED_MOTHER_DONE" : "PILGRED_MOTHER", "all");
}

export function isPilgredRepaired(state: Readonly<Pick<GameState, "pilgred">>): boolean {
  return state.pilgred.progress >= PILGRED_COMPLETE;
}

/** PILGRED terminals in the player's room. */
export function pilgredTerminalsHere(state: Readonly<GameState>, player: Readonly<PlayerState>) {
  return (state.equipment[player.room] ?? []).filter((equipment) => equipment.type === "PILGRED");
}

/** Command terminals (`PILOT_MODULE`) in the player's room, where the ship can be sent home. */
export function commandTerminalsHere(state: Readonly<GameState>, player: Readonly<PlayerState>) {
  return (state.equipment[player.room] ?? []).filter((equipment) => equipment.type === "PILOT_MODULE");
}

/**
 * Whether this player may send the ship to Sol, wherever they stand: PILGRED is repaired and they hold the Commander
 * title, Mush included (owner, 2026-10-21), or has its access another way through `hasTitleAccess` (a hacked Command
 * terminal, the `freeHacking` cheat), all three launch keys are in, and the ship hasn't already launched (#480).
 */
export function canReturnToSol(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  return state.launched === null && isPilgredRepaired(state) && allLaunchKeysIn(state) && hasTitleAccess(state, player, "commander");
}
