import type { Modifier } from "../../modifiers.ts";

// Hard-boiled, the Mush skill `tough` (owner, 2026-11-22, eMushpedia): takes `tough.absorb` off each non-critical punch
// or weapon hit, stacking with Plastenite Armor (`combatDamage`, modifiers.ts). Not expedition fights.
export const tough: Modifier = {
  combatAbsorb: (absorb, state, _player, source) => (source === "hit" ? absorb + state.config.tough.absorb : absorb),
};
