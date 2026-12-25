// The rolls a player's Punch (actions/punch.ts) and a hostile's. A landing punch is plain, a critical (`punch.crit`: a higher damage range) or a nose
// critical (`punch.nose`: plain damage, and a chance to break the target's nose). A miss may be a fumble, which only
// changes its log line.

import { addDisease } from "./diseases.ts";
import { roll, rollFloat } from "./rng.ts";
import type { GameState, PlayerState } from "./types.ts";

export interface PunchRoll {
  kind: "plain" | "crit" | "nose";
  /** Either critical: it goes through Plastenite Armor and Hard-boiled. */
  critical: boolean;
  /** Base damage, before the puncher's modifiers and the target's armor. */
  amount: number;
}

/** What a landing punch does. One roll picks the kind, so the two criticals never overlap. */
export function rollPunch(state: GameState): PunchRoll {
  const { crit, nose, effect } = state.config.punch;
  const picked = rollFloat(state);
  const kind = picked < crit.chance ? "crit" : picked < crit.chance + nose.chance ? "nose" : "plain";
  return { kind, critical: kind !== "plain", amount: roll(state, kind === "crit" ? crit.damage : effect.damage) };
}

/** After a nose critical's damage: breaks the nose of a victim who survived it, at `punch.nose.injuryChance`. */
export function maybeBreakNose(state: GameState, victim: PlayerState): void {
  if (victim.alive && rollFloat(state) < state.config.punch.nose.injuryChance) addDisease(state, victim, "broken_nose_injury");
}

/** Whether a missed punch is a fumble. */
export const rollPunchFumble = (state: GameState): boolean => rollFloat(state) < state.config.punch.fumbleChance;
