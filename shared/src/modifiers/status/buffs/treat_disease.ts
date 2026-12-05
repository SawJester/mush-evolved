import type { Modifier } from "../../../modifiers.ts";

// Treat Disease, an alien fruit buff (fruits.ts `applyFruit`): each cycle change, every disease the holder has (not a
// disorder, injury or curse) loses one more cycle of its duration (`diseaseTrackerCycleChange`).
export const treat_disease: Modifier = {
  diseaseRecovery: (extra, next, _player, diseaseId) => (next.config.diseases.allDiseases.includes(diseaseId) ? extra + 1 : extra),
};
