// What the statements about Mush actions share: which actions they may name, and how one is chosen.

import { finishedMushDays, usedMushActions } from "../mushLedger.ts";
import { rollInt, rollWeighted } from "../rng.ts";
import type { GameState, MushDay } from "../types.ts";

/**
 * Every action a statement may name, by `mushActionName`: Mush-only, and kept in the action history (an action hidden
 * there is hidden here; owner, 2026-12-26). Written out, since the registry (actions.ts) imports Fungal Vision and so
 * this; sporacle.test.ts fails if it differs from the actions' `mushOnly` and `recorded`.
 */
export const MUSH_ACTIONS: readonly string[] = [
  "body_transfer",
  "consume_spore",
  "contaminate",
  "delog",
  "demoralize",
  "enter_nimble",
  "exit_nimble",
  "extract_spore",
  "fungal_cuisine",
  "give_disease",
  "green_jelly",
  "grow_fairy_ring",
  "ignite",
  "mass_mouldering",
  "mush_caress",
  "neron_depress",
  "nightmare",
  "radio_piracy",
  "reset_skills",
  "sabotage",
  "sabotage_door",
  "sabotage_expedition",
  "spike",
  "spoil_research",
  "tap_fairy_ring",
  "trap_room",
];

/**
 * One action from `pool`, or null if it is empty. Half the time one the Mush have used this game, whenever `pool` has
 * both kinds (owner, 2026-12-26): few of them are used in a game, so an even pick would mostly name the others.
 */
export function pickAction(state: GameState, pool: readonly string[]): string | null {
  const known = usedMushActions(state);
  const used = pool.filter((a) => known.has(a));
  const unused = pool.filter((a) => !known.has(a));
  const from = used.length === 0 ? unused : unused.length === 0 || rollInt(state, 2) === 0 ? used : unused;
  return from.length === 0 ? null : from[rollInt(state, from.length)]!;
}

/** Whether the Mush did any nameable action on a finished day, so a statement about one can be both true and false. */
export const anyActionDay = (state: Readonly<GameState>): boolean => finishedMushDays(state).some((d) => Object.keys(d.actions).length > 0);

/**
 * A finished day, weighted towards recent ones as in `DayStatement`, and an action that was (`used`) or wasn't used on
 * it, never `avoid`. Null if no day has one.
 */
export function pickDayAction(state: GameState, used: boolean, avoid: unknown): { day: number; action: string } | null {
  const names = MUSH_ACTIONS.filter((a) => a !== avoid);
  const onDay = (d: Readonly<MushDay>) => names.filter((a) => a in d.actions === used);
  const days = finishedMushDays(state).map((d, i) => ({ day: d.day, pool: onDay(d), weight: i + 1 })).filter((d) => d.pool.length > 0);
  if (days.length === 0) return null;
  const { day, pool } = days[rollWeighted(state, days.map((d) => d.weight))]!;
  return { day, action: pickAction(state, pool)! };
}
