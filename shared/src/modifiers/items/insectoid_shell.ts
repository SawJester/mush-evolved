import type { Modifier } from "../../modifiers.ts";

// Item "insectoid_shell", the Invertebrate Shell (owner, 2026-11-29, eMushpedia): each one lying on the floor of the
// shooter's room (`ItemType.modifier.where` "floor"; carried ones don't count) multiplies a turret shot's damage by
// `config.invertebrateShell.turretDamageFactor` (x2). They stack: two shells make 4 damage 16. Its explosion when it
// breaks is not a modifier: invertebrateShell.ts.
export const insectoid_shell_item: Modifier = {
  turretDamage: (damage, _player, state) => damage * state.config.invertebrateShell.turretDamageFactor,
};
