import type { Modifier } from "../../modifiers.ts";

// Item "plastenite_armor" (owner, 2026-11-17): carried and working, it takes `plasteniteArmor.absorb` off a non-critical
// punch or weapon hit, or an expedition fight (`combatDamage`, modifiers.ts). Several absorb no more than one
// (`ItemType.modifier.stacks: false`); a broken one does nothing.
export const plastenite_armor_item: Modifier = {
  combatAbsorb: (absorb, state) => absorb + state.config.plasteniteArmor.absorb,
};
