import type { Modifier } from "../../modifiers.ts";

/** The actions an Engineer point can pay for (owner, 2026-11-09). Install and uninstall never roll, so only these have odds. */
const TOOL_ACTIONS: readonly string[] = ["repair", "dismantle", "reinforce", "repair_hull", "renovate"];

// Carried tools (owner, 2026-11-28): every working wrench or alien bottle opener the actor carries multiplies the odds of
// the actions above by `config.repair.wrenchFactor` (x1.5), stacking with each other (`ItemType.modifier.stacks`) and
// with the Technician factor.
const repairTool: Modifier = {
  actionSucessRate: (chance, { action, state }) => (TOOL_ACTIONS.includes(action.type) ? chance * state.config.repair.wrenchFactor : chance),
};

export const wrench_item: Modifier = repairTool;
export const alien_can_opener_item: Modifier = repairTool;
