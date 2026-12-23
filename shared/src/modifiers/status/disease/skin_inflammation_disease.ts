import { damage } from "../../../death.ts";
import { soil } from "../../../dirt.ts";
import { canHaveSpecialLogs, diseaseAffects, itchy } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";
import { STATUS_NUMBERS } from "../numbers.ts";

const N = STATUS_NUMBERS.skin_inflammation_disease;


// Skin inflammation: a 16% chance to scratch (itchy, a special log) on entering a room, a 10% chance to become dirty
// at each cycle change, and -6 health when showering. The numbers are the owner's (2026-11-14); the trigger for the
// itch (entering a room, like gastroenteritis's vomit) and the duration (config.ts) are placeholders.
export const skin_inflammation_disease: Modifier = {
  onEnterRoom(next, player) {
    if (rollFloat(next) < N.itchChance) itchy(next, player);
  },
  onCycle(next, player) {
    if (!canHaveSpecialLogs(player)) return; // dirt is a symptom: a Bacteriophilia Mush gets it too
    if (rollFloat(next) < N.dirtChance) soil(next, player, { superDirty: true });
  },
  onShower(next, player) {
    if (!diseaseAffects(player)) return;
    damage(next, player, N.showerDamage, "injury", undefined, { disease: true });
  },
};
