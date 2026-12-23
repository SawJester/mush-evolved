import { updateMaxValues } from "../../../adjustStats.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.broken_nose_injury;

export const broken_nose_injury: Modifier = {
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};