import { changeAP, updateMaxValues } from "../../../adjustStats.ts";
import { foaming, vomit } from "../../../diseases.ts";
import { ITEM_TYPES } from "../../../itemTypes.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.liver_disfunction_injury;


// Liver Dysfunction (owner, 2026-11-22; eMushpedia's "Foie hors d'état"): an action that already costs AP costs 1 more,
// with Burnt Hand's scope (free actions and moves unaffected); -2 max health; consuming any item (food or drug) costs
// 2 AP afterwards; eating food (satiety above 0) makes the player vomit; on every room entered, foaming and a 40% chance
// to vomit.
export const liver_disfunction_injury: Modifier = {
  actionCost: (cost, { action }) => (action.type !== "move" && cost.ap >= 1 ? { ...cost, ap: cost.ap + N.apCost } : cost),
  maxHp: (value) => Math.max(1, value - N.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onConsume(next, player, item) {
    changeAP(next, player, -N.consumeApLoss);
    if ((ITEM_TYPES[item.type]?.consume?.satiety ?? 0) > 0) vomit(next, player);
  },
  onEnterRoom(next, player) {
    foaming(next, player);
    if (rollFloat(next) < N.vomitChance) vomit(next, player);
  },
};
