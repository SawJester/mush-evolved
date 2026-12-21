import { damage } from "../../../death.ts";
import { canHaveSpecialLogs, diseaseAffects, foaming } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";
import { rollFloat } from "../../../rng.ts";

/** Chance to foam from the mouth on entering a room. */
const ENTER_FOAM_CHANCE = 0.16;
/** Chance to attack someone with a carried weapon on entering a room. */
const ENTER_ATTACK_CHANCE = 0.16;

// Space rabies: `spaceRabies.cycleDamage` (1) health lost at each cycle change, not raised by the disease's own +1
// (owner, 2026-12-07), and a `biteChance` (50%) bite, a melee attack (rabiesBite.ts, passed in as `tools`); on entering a room a 16% chance to
// foam and a 16% chance to attack another player with a weapon they carry; every other loss of health is 1 bigger
// (`damageTaken`). The numbers are the owner's (2026-11-14, bite and cycle damage 2026-12-07); "attack players with a
// held weapon" is read as the carrier striking someone with their own weapon.
export const space_rabies_disease: Modifier = {
  onCycle(next, player, tools) {
    if (diseaseAffects(player)) damage(next, player, next.config.spaceRabies.cycleDamage, "injury", undefined, { unmodified: true, disease: true });
    tools.rabiesBite(next, player);
  },
  onEnterRoom(next, player, tools) {
    if (rollFloat(next) < ENTER_FOAM_CHANCE) foaming(next, player);
    // A symptom: a Bacteriophilia Mush showing symptoms attacks too (owner, 2026-12-03).
    if (canHaveSpecialLogs(player) && rollFloat(next) < ENTER_ATTACK_CHANCE) tools.attackWithHeldWeapon(next, player);
  },
  damageTaken: (amount) => amount + 1,
};
