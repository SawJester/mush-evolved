import type { Modifier } from "../../../modifiers.ts";

// Energize, an alien fruit buff (fruits.ts `applyFruit`): each AP converted into MP gives
// `botany.fruits.buffs.energize.extraMpPerConversion` more MP while `statusCycles.energize` runs.
export const energize: Modifier = {
  movement: (rules, _player, state) => ({
    ...rules,
    mpPerConversion: rules.mpPerConversion + state.config.botany.fruits.buffs.energize.extraMpPerConversion,
  }),
};
