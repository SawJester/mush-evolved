import { changeMP, updateMaxValues } from "../../../adjustStats.ts";
import { diseaseAffects, itchy } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.rubella_disease;


// Rubella (owner, 2026-11-17): lasts 12-20 cycles and spreads with a 2% chance to each other player in the room at a
// cycle change and on an encounter (config.ts, through `spreadAtCycle` and `spreadOnEncounter`; not by STT/DTT). At each cycle change a 50% chance to lose 1 MP; -3 max
// morale and -3 max health; a 16% chance to scratch (itchy, a special log) on entering a room; lying down, a 30% chance
// that the bed gives no extra AP (as Rejuvenation). A human with it can't cook or repair (`rubellaBlocks`, checked by
// cook, express_cook, repair, repair_hull, repair_pilgred and renovate). A Mush carries it without suffering any of it.
export const rubella_disease: Modifier = {
  onCycle(next, player) {
    if (!diseaseAffects(player)) return;
    if (rollFloat(next) < N.mpLossChance && player.mp > 0) changeMP(next, player, -N.mpLoss);
  },
  maxMorale: (value) => (value - N.maxMorale < 0 ? 1 : value - N.maxMorale),
  maxHp: (value) => (value - N.maxHp < 0 ? 1 : value - N.maxHp),
  onPick: (next, player) => {
    updateMaxValues(next, player);
  },
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.itchChance) itchy(next, player);
  },
  spoilsRest: (next, player) => diseaseAffects(player) && rollFloat(next) < N.noRestChance,
};
