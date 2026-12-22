import { updateMaxValues } from "../../../adjustStats.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";


/**
 * A burn: actions that already cost AP cost `apCost` more (free ones, and ones paid by skill points, stay free);
 * moving between rooms is unaffected, as on eMushpedia's Injuries page. -`maxHp` max health.
 */
const burn = ({ maxHp, apCost }: { maxHp: number; apCost: number }): Modifier => ({
  actionCost: (cost, { action }) => (action.type !== "move" && cost.ap >= 1 ? { ...cost, ap: cost.ap + apCost } : cost),
  maxHp: (value) => Math.max(1, value - maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
});

// Burnt Hand (owner, 2026-11-17): +1 AP.
export const burnt_hand_injury: Modifier = burn(STATUS_NUMBERS.burnt_hand_injury);
// Burned Arm (owner, 2026-11-21; eMushpedia's "Bras brûlés"): Burnt Hand's upgrade (INJURY_UPGRADES, diseases.ts), +2 AP.
export const burned_arm_injury: Modifier = burn(STATUS_NUMBERS.burned_arm_injury);
