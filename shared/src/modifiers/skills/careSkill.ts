import type { Modifier } from "../../modifiers.ts";

/**
 * A skill that grants care points: `config.heal.effect[key]` at the start of every day (the `carePointsPerDay` fold; picking
 * it grants twice that, `skillPicked`). Skills that work like this are built from a factory, not a base class, so
 * a skill can combine several (hooks fold over the modifier registry).
 */
export function careSkill(key: "nursePointsPerDay"): Modifier {
  return {
    carePointsPerDay: (sum, _player, state) => sum + state.config.heal.effect[key],
  };
}
