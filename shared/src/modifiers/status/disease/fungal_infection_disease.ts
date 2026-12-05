import { updateMaxValues } from "../../../adjustStats.ts";
import { canHaveSpecialLogs } from "../../../diseases.ts";
import { soil } from "../../../dirt.ts";
import type { Modifier } from "../../../modifiers.ts";

export const fungal_infection_disease: Modifier = {
  onCycle(next, player) {
    if (!canHaveSpecialLogs(player)) return; // dirt is a symptom: a Bacteriophilia Mush gets it too
    soil(next, player, { superDirty: true });
  },
  maxMorale: (damage, _player, state) => (damage -2 < 0) ? 1 : damage - 2,
  maxHp: (damage, _player, state) => (damage -2 < 0) ? 1 : damage - 2,
  contaminationCapacity: (amount, _player, state) => (amount -1 < 0) ? 1 : amount - 1,
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};