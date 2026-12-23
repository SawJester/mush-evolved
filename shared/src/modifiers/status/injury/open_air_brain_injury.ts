import { updateMaxValues } from "../../../adjustStats.ts";
import { killPlayer } from "../../../death.ts";
import type { Modifier } from "../../../modifiers.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.open_air_brain_injury;


// Open Air Brain (owner, 2026-11-18; eMushpedia Blessures): -5 max health, -2 max morale, and you die of sepsis (`sepsis`)
// after your next action resolves (`onActionDone`), when you become dirty (`onDirty`), or at the next cycle change.
export const open_air_brain_injury: Modifier = {
  maxHp: (value) => Math.max(1, value - N.maxHp),
  maxMorale: (value) => Math.max(1, value - N.maxMorale),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onActionDone: (next, player) => killPlayer(next, player, "sepsis"),
  onDirty: (next, player) => killPlayer(next, player, "sepsis"),
  onCycle: (next, player) => killPlayer(next, player, "sepsis"),
};
