import { changeMP, updateMaxValues } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import { soil } from "../../../dirt.ts";
import { canHaveSpecialLogs, diseaseAffects, vomit } from "../../../diseases.ts";
import { ITEM_TYPES } from "../../../itemTypes.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.flu_disease;


// Flu (owner, 2026-11-17): lasts 8-12 cycles and spreads by STT/DTT, and with a 2% chance to each other player in the
// room at a cycle change and on an encounter (config.ts, through `spreadAtCycle` and `spreadOnEncounter`). At each cycle change a 33% chance to lose 1 MP,
// a 33% chance to lose 1 health and a 40% chance to get dirty (super-dirty: past an apron or Stickler); -3 max morale and -3 max health; eating food
// makes the player vomit, and so does entering a room 8% of the time. A Mush spreads it and still vomits (`vomit` keeps
// to special logs) but suffers no stats.
export const flu_disease: Modifier = {
  onCycle(next, player) {
    if (!diseaseAffects(player)) {
      // Dirt is a symptom: a Bacteriophilia Mush gets it too (diseases.ts, canHaveSpecialLogs).
      if (canHaveSpecialLogs(player) && rollFloat(next) < N.dirtChance) soil(next, player, { superDirty: true });
      return;
    }
    if (rollFloat(next) < N.mpLossChance && player.mp > 0) changeMP(next, player, -N.mpLoss);
    if (rollFloat(next) < N.hpLossChance) damage(next, player, N.hpLoss, "injury", undefined, { disease: true });
    if (rollFloat(next) < N.dirtChance) soil(next, player, { superDirty: true });
  },
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onConsume(next, player, item) {
    // Food only: a drug (satiety 0) is no meal.
    const consume = ITEM_TYPES[item.type]?.consume;
    if (consume && consume.satiety > 0) vomit(next, player);
  },
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.vomitChance) vomit(next, player);
  },
};
