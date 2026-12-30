// PILGRED, the Daedalus's faster-than-light reactor, broken at the start; repairing it is the way home (decided 2026-10-21,
// plan in docs/scratchpad/archive/pilgred-plan.md). Progress is state (`GameState.pilgred`), seen only by the living in a room
// with the PILGRED terminal. Repairs go in stages (owner, 2026-12-28): progress stops at the next mark of
// `config.pilgred.stageMarks` until the next cycle change. Repairs stay open meanwhile, and what they add past the mark is banked and applied then, up to
// the mark after it (owner, 2026-12-29). Once it is repaired, the Commander can return to Sol (actions/return_to_sol.ts).

import { nextMark } from "./assay.ts";
import { neronAnnounce } from "./chat.ts";
import { grantGlory } from "./glory.ts";
import { recordPublicMoment } from "./moments.ts";
import { makeToken, poolProgress, type RelayPool, type TokenWorth } from "./relay.ts";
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

/**
 * One finished stage: how many of the pool's tokens there were when it ended, the game cycle, and the percent the repair
 * could total at most with them. That is `PILGRED_COMPLETE` since repairs past a mark are kept (owner, 2026-12-29); in a
 * stage from before, it is the mark, since the rest was lost.
 */
export type PilgredStage = { tokens: number; cycle: number; mark: number };

/**
 * The repair: percent done, every repair's token in order, the finished stages, and whether progress is `held` at the mark
 * it reached until the next cycle change.
 */
export type PilgredState = { progress: number; pool: RelayPool; stages: PilgredStage[]; held: boolean };

/** A finished stage's repairs, arranged among themselves alone, and what they added. */
export type PilgredStageWork = { stage: Readonly<PilgredStage>; tokens: TokenWorth[]; percent: number };

/** The repair split by stage. */
export type PilgredWork = {
  done: PilgredStageWork[];
  /** The repairs made since the last finished stage, the only ones a new repair pairs with. */
  run: RelayPool;
  /** The most `run` can add. */
  left: number;
  /** What every repair adds up to, past the progress when some of it is banked. */
  total: number;
};

/** A game from before stages has none, so its whole pool is the current run. */
export function pilgredWork(state: Readonly<Pick<GameState, "pilgred" | "config">>): PilgredWork {
  const { pool, stages } = state.pilgred;
  const config = state.config.pilgred.progress;
  let from = 0;
  let finished = 0;
  const done = stages.map((stage): PilgredStageWork => {
    const tokens = pool.tokens.slice(from, stage.tokens);
    const arranged = poolProgress({ tokens }, config, stage.mark - finished);
    from = stage.tokens;
    finished += arranged.progress;
    return { stage, tokens: arranged.tokens, percent: arranged.progress };
  });
  const run = { tokens: pool.tokens.slice(from) };
  const left = PILGRED_COMPLETE - finished;
  const total = finished + poolProgress(run, config, left).progress;
  return { done, run, left, total };
}

/** Moves progress up to what the repairs are worth, stopping at the next mark, which then holds it. Returns the mark reached, or null. */
function advancePilgred(state: GameState): number | null {
  const { pilgred } = state;
  const { total } = pilgredWork(state);
  const mark = nextMark(state.config.pilgred.stageMarks, pilgred.progress) ?? PILGRED_COMPLETE;
  if (total < mark) {
    pilgred.progress = total;
    return null;
  }
  pilgred.progress = mark;
  pilgred.held = mark < PILGRED_COMPLETE;
  return mark;
}

/**
 * Adds this player's repair and returns how much it is worth. What goes past the mark progress is held at is banked
 * (owner, 2026-12-29). NERON announces the mark reached, and each further one the banked work now covers with the
 * cycles until progress gets there. PILGRED is never boosted by BIOS CPU priority.
 */
export function addPilgredRepair(state: GameState, player: Readonly<PlayerState>): number {
  const { pilgred, config } = state;
  const before = pilgredWork(state).total;
  pilgred.pool.tokens.push(makeToken(state, config.pilgred.progress, player, PILGRED_SKILLS));
  const { total } = pilgredWork(state);

  const reached = pilgred.held ? null : advancePilgred(state);
  if (reached !== null) announceStage(state, reached);

  const ahead = config.pilgred.stageMarks.filter((mark) => mark > pilgred.progress);
  for (const [i, mark] of ahead.entries()) {
    if (mark > before && mark <= total) neronAnnounce(state, "pilgredStageAhead", { percent: mark, count: i + 1 });
  }
  return total - before;
}

/** NERON's line for a mark reached, naming nobody. 100% has its own completion lines. */
function announceStage(state: GameState, mark: number): void {
  if (mark < PILGRED_COMPLETE) neronAnnounce(state, "pilgredStage", { percent: mark });
}

/**
 * The cycle change releases progress held at a mark (owner, 2026-12-29): the stage ends, so the next repair starts a fresh
 * relay run, and banked work applies, up to the next mark. The repair can be completed this way, with nobody named.
 */
export function pilgredCycle(state: GameState): void {
  const { pilgred } = state;
  if (!pilgred.held) return;
  pilgred.held = false;
  const before = pilgred.progress;
  const mark = advancePilgred(state);
  const tokens = pilgred.pool.tokens.length;
  // Nothing was repaired during this hold if the last stage already ended with every token.
  if (tokens > (pilgred.stages.at(-1)?.tokens ?? 0)) pilgred.stages.push({ tokens, cycle: state.cycle, mark: PILGRED_COMPLETE });
  pilgredGlory(state, before);
  if (mark !== null) announceStage(state, mark);
  if (!isPilgredRepaired(state)) return;
  neronAnnounce(state, "pilgredDoneBanked");
  recordPublicMoment(state, "pilgredDone");
}

/** Whether the repairs made are enough to finish PILGRED, even if progress is still held at an earlier mark. */
export function isPilgredCovered(state: Readonly<Pick<GameState, "pilgred" | "config">>): boolean {
  return isPilgredRepaired(state) || pilgredWork(state).total >= PILGRED_COMPLETE;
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
