import { updateMaxValues } from "../../../adjustStats.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.destroyed_ears_injury;


// Destroyed Ears (owner, 2026-11-17), Damaged Ears' upgrade: -3 max health, -1 max morale, and the same deafness (`deaf`,
// see damaged_ears_injury.ts).
export const destroyed_ears_injury: Modifier = {
  deaf: true,
  maxHp: (value) => Math.max(1, value - N.maxHp),
  maxMorale: (value) => Math.max(1, value - N.maxMorale),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};
