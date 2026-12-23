import { gainMorale } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import { diseaseAffects } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.sepsis_disease;


// Sepsis (owner, 2026-11-17): what a failed surgery gives the patient, for 1-3 cycles (config.ts). -6 health when caught,
// then -4 health and -1 morale at each cycle change. Death from it is `sepsis`. A Mush carries it but loses nothing.
export const sepsis_disease: Modifier = {
  onPick(next, player) {
    if (diseaseAffects(player)) damage(next, player, N.catchDamage, "sepsis");
  },
  onCycle(next, player) {
    if (!diseaseAffects(player)) return;
    gainMorale(next, player, -N.moraleLoss);
    damage(next, player, N.hpLoss, "sepsis");
  },
};
