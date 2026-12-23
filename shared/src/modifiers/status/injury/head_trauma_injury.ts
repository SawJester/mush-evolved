import { updateMaxValues } from "../../../adjustStats.ts";
import { killPlayer } from "../../../death.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.head_trauma_injury;


// Head Trauma (owner, 2026-11-18): -3 max health, -3 max morale, a 50% chance to die of sepsis (`sepsis`) after each of
// your actions resolves (`onActionDone`), and a 25% chance at each cycle change.
export const head_trauma_injury: Modifier = {
  maxHp: (value) => Math.max(1, value - N.maxHp),
  maxMorale: (value) => Math.max(1, value - N.maxMorale),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onActionDone: (next, player) => {
    if (player.alive && rollFloat(next) < N.actionDeathChance) killPlayer(next, player, "sepsis");
  },
  onCycle: (next, player) => {
    if (player.alive && rollFloat(next) < N.cycleDeathChance) killPlayer(next, player, "sepsis");
  },
};
