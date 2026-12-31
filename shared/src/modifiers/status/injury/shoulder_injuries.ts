import { layDropped } from "../../../spot.ts";
import { updateMaxValues } from "../../../adjustStats.ts";
import { ITEM_TYPES } from "../../../itemTypes.ts";
import { itemParams, itemsIn } from "../../../items.ts";
import { logPublic } from "../../../log.ts";
import type { Modifier } from "../../../modifiers.ts";
import { isShot } from "../shots.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

// Bruised Shoulder (owner, 2026-11-18): -1 max health, and every shot's success chance (`isShot`, shots.ts) x0.9.
export const bruised_shoulder_injury: Modifier = {
  actionSucessRate: (chance, { action, tags }) => (isShot(action, tags) ? chance * STATUS_NUMBERS.bruised_shoulder_injury.shotFactor : chance),
  maxHp: (value) => Math.max(1, value - STATUS_NUMBERS.bruised_shoulder_injury.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};

/**
 * A shoulder too hurt for heavy items: `maxHp` max health, every shot's success chance x`shotFactor`, `apCost`
 * more AP on an action that already costs AP (Burnt Hand's scope: free actions and moves unaffected), and no heavy items
 * (`noHeavy`): taking one is refused (TransferAction), and any carried when it starts drop into the room, each with the
 * usual public "dropped" line. An item that can't be dropped (`canDrop: false`) stays.
 */
function heavyBlockingShoulder({ maxHp, shotFactor, apCost = 0 }: { maxHp: number; shotFactor: number; apCost?: number }): Modifier {
  return {
    noHeavy: true,
    actionSucessRate: (chance, { action, tags }) => (isShot(action, tags) ? chance * shotFactor : chance),
    ...(apCost > 0 && {
      actionCost: (cost, { action }) => (action.type !== "move" && cost.ap >= 1 ? { ...cost, ap: cost.ap + apCost } : cost),
    }),
    maxHp: (value) => Math.max(1, value - maxHp),
    onPick: (next, player) => {
      updateMaxValues(next, player);
      for (const item of itemsIn(next, { kind: "player", id: player.id })) {
        const type = ITEM_TYPES[item.type];
        if (!type?.heavy || type.canDrop === false) continue;
        item.at = { kind: "room", id: player.room };
        layDropped(next, player, item);
        logPublic(next, player.room, "dropped", { name: player.character, ...itemParams(next, item) });
      }
    },
  };
}

// Broken Shoulder (owner, 2026-11-18), Bruised Shoulder's upgrade: -2 max health, every shot x0.8, and no heavy items.
export const broken_shoulder_injury: Modifier = heavyBlockingShoulder(STATUS_NUMBERS.broken_shoulder_injury);

// Shattered Shoulder (owner, 2026-11-22; eMushpedia's "Épaule pulvérisée"), Broken Shoulder's upgrade
// (INJURY_UPGRADES, diseases.ts): +2 AP on actions, -3 max health, every shot x0.6 (40% off, relative, as the other
// shoulders), and no heavy items.
export const shattered_shoulder_injury: Modifier = heavyBlockingShoulder(STATUS_NUMBERS.shattered_shoulder_injury);
