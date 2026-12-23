import { updateMaxValues } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.punctured_lung_injury;


// Punctured Lung (owner, 2026-11-18; eMushpedia Blessures): actions that already cost AP cost 2 more (as for Burnt
// Hand: not free ones, skill-point ones or moves), -2 max health, -2 health at each cycle change (death from it is
// `injury`), and mute (`mute`, as Torn Tongue: no `talking` action, chat post or new private channel).
export const punctured_lung_injury: Modifier = {
  mute: true,
  actionCost: (cost, { action }) => (action.type !== "move" && cost.ap >= 1 ? { ...cost, ap: cost.ap + N.apCost } : cost),
  maxHp: (value) => Math.max(1, value - N.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onCycle: (next, player) => damage(next, player, N.hpLoss, "injury"),
};
