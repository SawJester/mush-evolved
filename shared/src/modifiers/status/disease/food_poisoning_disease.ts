import { updateMaxValues } from "../../../adjustStats.ts";
import { vomit } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.food_poisoning_disease;


// Food Poisoning (owner, 2026-11-15): lasts 8-12 cycles (config.ts). -3 max health and -3 max morale; a 16% chance to
// vomit on entering a room (special logs; it dirties a crewmate there, `vomit`); every loss of health is 1 bigger; 1
// spore fewer converts; and nothing can be consumed, food or drug (actions/consume.ts). A Mush carries it without
// suffering any of it.
export const food_poisoning_disease: Modifier = {
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  damageTaken: (amount) => amount + N.extraDamage,
  contaminationCapacity: (amount) => (amount - N.sporesFewer < 1 ? 1 : amount - N.sporesFewer),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.vomitChance) vomit(next, player);
  },
};
