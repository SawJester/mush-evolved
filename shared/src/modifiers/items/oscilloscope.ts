import type { Modifier } from "../../modifiers.ts";

// Item "oscilloscope" (owner, 2026-10-28; eMush's Wavoscope): carried and working, it multiplies the odds of a hull repair
// and a patrol-ship renovation by `config.oscilloscope.repairFactor` (x2). Once however many are carried.
export const oscilloscope_item: Modifier = {
  actionSucessRate: (chance, { action, state }) =>
    action.type === "repair_hull" || action.type === "renovate" ? chance * state.config.oscilloscope.repairFactor : chance,
};
