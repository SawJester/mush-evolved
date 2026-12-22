import { updateMaxValues } from "../../../adjustStats.ts";
import type { Modifier } from "../../../modifiers.ts";
import { isShot } from "../shots.ts";
import { STATUS_NUMBERS } from "../numbers.ts";


/** `apCost` more AP on an action that already costs AP (Burnt Hand's scope), -`maxHp` max health, shots x`shotFactor`. */
function mangledLimb({ apCost, maxHp, shotFactor }: { apCost: number; maxHp: number; shotFactor: number }): Modifier {
  return {
    actionCost: (cost, { action }) => (action.type !== "move" && cost.ap >= 1 ? { ...cost, ap: cost.ap + apCost } : cost),
    actionSucessRate: (chance, { action, tags }) => (isShot(action, tags) ? chance * shotFactor : chance),
    maxHp: (value) => Math.max(1, value - maxHp),
    onPick: (next, player) => {
      updateMaxValues(next, player);
    },
  };
}

// Shredded Hand (owner, 2026-11-22; eMushpedia's "Main en charpie"): +2 AP, -2 max health, shots x0.6. Cancels Broken
// Finger, Missing Finger and Burnt Hand (INJURY_CANCELS, diseases.ts).
export const shredded_hand_injury: Modifier = mangledLimb(STATUS_NUMBERS.shredded_hand_injury);

// Shattered Arm (owner, 2026-11-22; eMushpedia's "Bras en charpie"): +3 AP, -3 max health, shots x0.6. Cancels the
// finger and hand injuries, Shredded Hand and Busted Arm Joint; Shattered Shoulder cancels it (INJURY_CANCELS).
export const shattered_arm_injury: Modifier = mangledLimb(STATUS_NUMBERS.shattered_arm_injury);
