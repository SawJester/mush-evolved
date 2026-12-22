import { updateMaxValues } from "../../../adjustStats.ts";
import { damage } from "../../../death.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

/** Bleeding: `maxHp` max health, and `hpLoss` health at each cycle change (death from it is `bled`). */
const bleeding = ({ maxHp, hpLoss }: { maxHp: number; hpLoss: number }): Modifier => ({
  maxHp: (value) => Math.max(1, value - maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onCycle: (next, player) => damage(next, player, hpLoss, "bled"),
});

// Haemorrhage (owner, 2026-11-18): -1 max health, -1 health at each cycle change.
export const haemorrhage_injury = bleeding(STATUS_NUMBERS.haemorrhage_injury);

// Critical Haemorrhage (owner, 2026-11-18): -2 max health, -2 health at each cycle change.
export const critical_haemorrhage_injury = bleeding(STATUS_NUMBERS.critical_haemorrhage_injury);
