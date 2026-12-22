import { changeMP } from "../../../adjustStats.ts";
import { soil } from "../../../dirt.ts";
import { canHaveSpecialLogs, catchIncidentDisease, diseaseAffects } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.rejuvenation_disease;


// Rejuvenation (owner, 2026-11-14): lasts 8-12 cycles (config.ts). At each cycle change: a 50% chance to lose 1 MP,
// a 10% chance to get dirty (super-dirty: an apron or Stickler doesn't stop it), and a 3% chance to catch a
// disease from `config.diseases.incidentDiseases` the player doesn't have yet; lying down, a 30% chance that the bed
// gives no extra AP (the bed's +1 and Lethargy's bonus). A Mush carries it without suffering any of it.
export const rejuvenation_disease: Modifier = {
  spoilsRest: (next, player) => diseaseAffects(player) && rollFloat(next) < N.noRestChance,
  onCycle(next, player) {
    if (!diseaseAffects(player)) {
      // Dirt is a symptom: a Bacteriophilia Mush gets it too (diseases.ts, canHaveSpecialLogs).
      if (canHaveSpecialLogs(player) && rollFloat(next) < N.dirtChance) soil(next, player, { superDirty: true });
      return;
    }
    if (rollFloat(next) < N.mpLossChance && player.mp > 0) changeMP(next, player, -N.mpLoss);
    if (rollFloat(next) < N.dirtChance) soil(next, player, { superDirty: true });
    if (rollFloat(next) < N.diseaseChance) catchIncidentDisease(next, player);
  },
};
