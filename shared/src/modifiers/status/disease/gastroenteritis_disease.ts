import { changeAP, changeMP, updateMaxValues } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import { soil } from "../../../dirt.ts";
import { canHaveSpecialLogs, diseaseAffects, vomit } from "../../../diseases.ts";
import { ITEM_TYPES } from "../../../itemTypes.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { sickPiloting } from "./sickPiloting.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.gastroenteritis_disease;


// Gastroenteris: -1 MP, a 30% chance to lose 1 health and a dirty player at each cycle change; -2 max morale; eating
// food makes the player vomit, and so does entering a room 16% of the time; piloting costs +1 AP (sickPiloting.ts; owner, 2026-12-03).
// The numbers are the owner's (2026-11-14); its duration (config.ts) is a placeholder, the same as the fungal infection's.
export const gastroenteritis_disease: Modifier = {
  ...sickPiloting,
  onCycle(next, player) {
    if (!diseaseAffects(player)) {
      // Dirt is a symptom: a Bacteriophilia Mush gets it too (diseases.ts, canHaveSpecialLogs).
      if (canHaveSpecialLogs(player)) soil(next, player, { superDirty: true });
      return;
    }
    changeMP(next, player, -N.mpLoss);
    if (rollFloat(next) < N.hpLossChance) damage(next, player, N.hpLoss, "injury", undefined, { disease: true });
    soil(next, player, { superDirty: true });
  },
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onConsume(next, player, item) {
    // -1 AP on anything consumed, after the item's own AP; a Mush's meal has none (consume.ts) and suffers no stats.
    if (diseaseAffects(player)) changeAP(next, player, -N.consumeApLoss);
    const consume = ITEM_TYPES[item.type]?.consume;
    // Food only: a drug (satiety 0) is no meal.
    if (consume && consume.satiety > 0) vomit(next, player);
  },
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.vomitChance) vomit(next, player);
  },
};
