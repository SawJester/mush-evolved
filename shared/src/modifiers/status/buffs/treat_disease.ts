import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

// Treat Disease, an alien fruit buff (fruits.ts `applyFruit`): each cycle change, every disease the holder has (not a
// disorder, injury or curse) loses one more cycle of its duration (`statusCycleChange`).
export const treat_disease: Modifier = {
  diseaseRecovery: (extra, next, _player, diseaseId) => (next.config.diseases.allDiseases.includes(diseaseId) ? extra + STATUS_NUMBERS.treat_disease.extraCycles : extra),
};
