import type { Modifier } from "../../../modifiers.ts";

// Perception, an alien fruit buff (fruits.ts `applyFruit`): every action that rolls a success chance has it multiplied
// by `botany.fruits.buffs.perception.factor` while `statusCycles.perception` runs.
export const perception: Modifier = {
  actionSucessRate: (chance, { state }) => chance * state.config.botany.fruits.buffs.perception.factor,
};
