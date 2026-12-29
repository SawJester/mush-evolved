// PILGRED, the Daedalus's faster-than-light reactor, broken at the start; repairing it is the way home (decided 2026-10-21,
// plan in docs/scratchpad/archive/pilgred-plan.md). Progress is state (`GameState.pilgred`), seen only by the living in a room
// with the PILGRED terminal. Repairs go in stages (owner, 2026-12-28): progress stops at the next mark of `config.pilgred.stageMarks`, and reaching it fixes what
// the stage's repairs are worth, starts a fresh relay run, and blocks every repair through the whole next cycle. Once it is repaired, the Commander can return to Sol (actions/return_to_sol.ts).

import { nextMark } from "./assay.ts";
import { grantGlory } from "./glory.ts";
import { makeToken, poolProgress, type PoolProgress, type RelayPool, type RelayToken } from "./relay.ts";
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

/** One reached stage: how many of the pool's tokens there were when it was reached, the game cycle, and the percent its progress stopped at. */
export type PilgredStage = { tokens: number; cycle: number; mark: number };

/** The repair: percent done, every repair's token in order, and the stages reached. */
export type PilgredState = { progress: number; pool: RelayPool; stages: PilgredStage[] };

/** A finished stage's repairs, arranged among themselves alone, and what they added. */
export type PilgredStageWork = { stage: Readonly<PilgredStage>; tokens: readonly RelayToken[]; percent: number; arranged: PoolProgress };

/**
 * The repair split by stage: each reached stage's work, the repairs made since (`run`, the only ones a new repair pairs
 * with), the percent the reached stages add up to (`banked`) and the most `run` can add (`left`): progress never passes
 * the first mark above `progress`. A game from before stages has none, so its whole pool is the current run.
 */
export function pilgredStages(state: Readonly<Pick<GameState, "pilgred" | "config">>, progress = state.pilgred.progress): { done: PilgredStageWork[]; run: RelayPool; banked: number; left: number } {
  const { pool, stages } = state.pilgred;
  let from = 0;
  let banked = 0;
  const done = stages.map((stage): PilgredStageWork => {
    const tokens = pool.tokens.slice(from, stage.tokens);
    const arranged = poolProgress({ tokens }, state.config.pilgred.progress, stage.mark - banked);
    from = stage.tokens;
    banked += arranged.progress;
    return { stage, tokens, percent: arranged.progress, arranged };
  });
  const cap = nextMark(state.config.pilgred.stageMarks, progress) ?? PILGRED_COMPLETE;
  return { done, run: { tokens: pool.tokens.slice(from) }, banked, left: cap - banked };
}

/** Adds this player's repair to the current stage, stopping at its mark: the rest is lost (owner, 2026-12-28). PILGRED is never boosted by BIOS CPU priority. */
export function addPilgredRepair(state: GameState, player: Readonly<PlayerState>): void {
  const config = state.config.pilgred.progress;
  state.pilgred.pool.tokens.push(makeToken(state, config, player, PILGRED_SKILLS));
  const { run, banked, left } = pilgredStages(state);
  state.pilgred.progress = banked + poolProgress(run, config, left).progress;
}

/**
 * Ends the stage if the progress went from `before` to its mark. Returns the mark reached, or null.
 */
export function endPilgredStage(state: GameState, before: number): number | null {
  const { progress, pool, stages } = state.pilgred;
  const mark = nextMark(state.config.pilgred.stageMarks, before);
  if (mark === null || progress < mark) return null;
  stages.push({ tokens: pool.tokens.length, cycle: state.cycle, mark });
  return mark;
}

/** Cycle changes until repairs are allowed again, 0 when they are: the rest of the stage's cycle, then `lockCycles` whole ones. */
export function pilgredLockLeft(state: Readonly<Pick<GameState, "pilgred" | "config" | "cycle">>): number {
  const last = state.pilgred.stages.at(-1);
  return last ? Math.max(0, last.cycle + state.config.pilgred.lockCycles + 1 - state.cycle) : 0;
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
