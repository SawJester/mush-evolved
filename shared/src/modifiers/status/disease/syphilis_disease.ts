import { updateMaxValues } from "../../../adjustStats.ts";
import { sneeze } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.syphilis_disease;


// Syphilis (owner, 2026-11-17): lasts 20-32 cycles and spreads by STT/DTT (config.ts). -3 max morale and -3 max
// health; every loss of health is 2 bigger; a 16% chance to sneeze (a special log) on entering a room. A Mush carries
// and spreads it without suffering it (the folds never reach a Mush's diseases; `sneeze` keeps to special logs).
export const syphilis_disease: Modifier = {
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  damageTaken: (amount) => amount + N.extraDamage,
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.sneezeChance) sneeze(next, player);
  },
};
