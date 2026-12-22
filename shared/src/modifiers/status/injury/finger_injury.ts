import { updateMaxValues } from "../../../adjustStats.ts";
import { addDisease } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.missing_finger_injury;


/** More AP on an action that already costs AP, with Burnt Hand's scope (free actions and moves unaffected). */
const fingerCost = (apCost: number): Modifier["actionCost"] => (cost, { action }) =>
  action.type !== "move" && cost.ap >= 1 ? { ...cost, ap: cost.ap + apCost } : cost;

// Broken Finger (owner, 2026-11-22; eMushpedia's "Doigt cassé"): +1 AP on actions. Missing Finger is its upgrade
// (INJURY_UPGRADES, diseases.ts).
export const broken_finger_injury: Modifier = { actionCost: fingerCost(STATUS_NUMBERS.broken_finger_injury.apCost) };

// Missing Finger (owner, 2026-11-22; eMushpedia's "Doigt manquant"): +1 AP on actions, -1 max health, and a 20% chance
// of a Haemorrhage when it appears.
export const missing_finger_injury: Modifier = {
  actionCost: fingerCost(N.apCost),
  maxHp: (value) => Math.max(1, value - N.maxHp),
  onPick(next, player) {
    updateMaxValues(next, player);
    if (rollFloat(next) < N.haemorrhageChance) addDisease(next, player, "haemorrhage_injury");
  },
};
