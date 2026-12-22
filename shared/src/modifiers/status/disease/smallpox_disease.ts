import { changeMP, updateMaxValues } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import { diseaseAffects } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.smallpox_disease;


// Smallpox: at each cycle change a 40% chance to lose 1 MP and a 50% chance to lose 2 health; -2 max morale and
// -2 max health. The numbers and its 12-20 cycle duration (config.ts) are the owner's (2026-11-14).
export const smallpox_disease: Modifier = {
  onCycle(next, player) {
    if (!diseaseAffects(player)) return; // a Mush carries it but loses nothing
    if (rollFloat(next) < N.mpLossChance && player.mp > 0) changeMP(next, player, -N.mpLoss);
    if (rollFloat(next) < N.hpLossChance) damage(next, player, N.hpLoss, "injury", undefined, { disease: true });
  },
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
};
