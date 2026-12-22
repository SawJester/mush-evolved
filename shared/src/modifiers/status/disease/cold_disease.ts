import { updateMaxValues } from "../../../adjustStats.ts";
import { logPrivate } from "../../../log.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { changeMP } from "../../../adjustStats.ts";
import { diseaseAffects } from "../../../diseases.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.cold_disease;

export const cold_disease: Modifier = {
  onCycle(next, player) {
    // Spreading at a cycle change and on an encounter is `spreadAtCycle` / `spreadOnEncounter` (diseases.ts), from config.ts.
    if (!diseaseAffects(player)) return; // a Mush spreads it but loses nothing
    if (rollFloat(next) >= N.mpLossChance || player.mp <= 0) return;

  
    changeMP(next, player, -N.mpLoss);
    logPrivate(next, player.id, "coldDiseaseMpLost");
  },
  punchDamage: (damage, _player, state) => damage - N.punchDamage < 0 ? 1 : damage - N.punchDamage,
  maxMorale: (damage, _player, state) => damage - N.maxMorale < 0 ? 1 : damage - N.maxMorale,
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};
