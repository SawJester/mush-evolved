import { updateMaxValues } from "../../../adjustStats.ts";
import { canHaveSpecialLogs } from "../../../diseases.ts";
import { soil } from "../../../dirt.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.fungal_infection_disease;

export const fungal_infection_disease: Modifier = {
  onCycle(next, player) {
    if (!canHaveSpecialLogs(player)) return; // dirt is a symptom: a Bacteriophilia Mush gets it too
    soil(next, player, { superDirty: true });
  },
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  contaminationCapacity: (amount, _player, state) => amount - N.sporesFewer < 0 ? 1 : amount - N.sporesFewer,
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};