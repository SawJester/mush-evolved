// What a hostile NPC's carried gear does for it (owner, 2026-12-06: "like for a player"). A hostile has no modifiers, so
// the player items' hooks (modifiers/items/) can't run for it; these apply the same config numbers and stacking rules:
//   - Plastenite Armor (working, once however many): takes `plasteniteArmor.absorb` off a non-critical punch or weapon
//     hit on it, never below `combatDamageFloor`, as `combatDamage` does for a player.
//   - Sniper Helmet (working, each one) and NCC Lens (working, once): multiply its shot accuracy as `aimFactor` does.
// Pure; a leaf apart from config reads.

import { NCC_LENS_ITEM, PLASTENITE_ARMOR_ITEM, SNIPER_HELMET_ITEM } from "../itemIds.ts";
import { aimFactor } from "../modifiers/items/aim.ts";
import type { ActionTag } from "../actions/action.ts";
import type { Action, GameState, ItemState } from "../types.ts";
import type { HostileState } from "./hostile.ts";

/** The working items a hostile holds of `type`. */
const working = (state: Readonly<GameState>, self: Readonly<HostileState>, type: string): ItemState[] =>
  state.items.filter((i) => i.type === type && !i.broken && i.at.kind === "hostile" && i.at.id === self.id);

/** A combat hit's damage on a hostile after its armor (callers leave out crits, instant kills and self-damage). */
export function hostileCombatDamage(state: Readonly<GameState>, self: Readonly<HostileState>, amount: number): number {
  if (amount <= 0 || working(state, self, PLASTENITE_ARMOR_ITEM).length === 0) return amount;
  return Math.max(Math.min(amount, state.config.combatDamageFloor), amount - state.config.plasteniteArmor.absorb);
}

/** The factor its helmets and lens put on an action's success chance: 1 for anything that isn't a shot. */
export function hostileAimFactor(state: Readonly<GameState>, self: Readonly<HostileState>, action: Action, tags: readonly ActionTag[]): number {
  const ctx = { action, tags };
  let factor = aimFactor(state.config.sniperHelmet, ctx) ** working(state, self, SNIPER_HELMET_ITEM).length;
  if (working(state, self, NCC_LENS_ITEM).length > 0) factor *= aimFactor(state.config.nccLens, ctx);
  return factor;
}
