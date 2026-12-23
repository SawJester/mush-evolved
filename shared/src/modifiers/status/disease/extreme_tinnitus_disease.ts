import { gainMorale, updateMaxValues } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
//import { logPrivate } from "../../../log.ts";
import { diseaseAffects } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.extreme_tinnitus_disease;

export const extreme_tinnitus_disease: Modifier = {
  onShipMovement(next, player) {
    if (!diseaseAffects(player)) return;
    damage(next, player, N.hpLoss, "injury", undefined, { disease: true });
    gainMorale(next, player, -N.moraleLoss);
  },
  maxMorale: (damage, _player, state) => damage - N.maxMorale < 0 ? 1 : damage - N.maxMorale,
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};