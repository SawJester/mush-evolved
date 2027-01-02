// Item charges: what each type starts with, and what refills them.

import { type ItemTypeId, LOCKBOX_ITEM, LUNCHBOX_ITEM, MICROWAVE_ITEM } from "./itemIds.ts";
import type { DeepReadonly, GameConfig, GameState } from "./types.ts";

/** The charges an item of this type starts with, or undefined if it has none. Charged weapons start full. */
export function startCharges(config: DeepReadonly<GameConfig>, type: ItemTypeId): number | undefined {
  if (type === MICROWAVE_ITEM) return config.expressCook.charges.start;
  if (type === LUNCHBOX_ITEM) return config.lunchbox.charges;
  if (type === LOCKBOX_ITEM) return config.lockbox.capacity;
  if (type === "scooter") return config.scooter.charges.start;
  return config.weapons.types[type]?.charges;
}

/** Each microwave regains `expressCook.charges.perDay`, up to the max. Mutates a state the caller already cloned. */
export function rechargeMicrowaves(state: GameState): void {
  const { max, perDay } = state.config.expressCook.charges;
  for (const item of state.items) if (item.type === MICROWAVE_ITEM) item.charges = Math.min(max, (item.charges ?? 0) + perDay);
}

/** Each Antigrav Scooter regains `scooter.charges.perCycle`, up to the max. Mutates a state the caller already cloned. */
export function rechargeScooters(state: GameState): void {
  const { max, perCycle } = state.config.scooter.charges;
  for (const item of state.items) if (item.type === "scooter") item.charges = Math.min(max, (item.charges ?? 0) + perCycle);
}

/**
 * Each working gun (a weapon with `gun` and `charges`, or with `rechargePerCycle`: the Stun Stick) regains `weapons.gunRechargePerCycle`, up to its `charges`
 * (owner, 2026-12-04). Broken guns don't recharge. Mutates a state the caller already cloned.
 */
export function rechargeGuns(state: GameState): void {
  const { types, gunRechargePerCycle } = state.config.weapons;
  for (const item of state.items) {
    const stats = types[item.type];
    const max = stats?.gun || stats?.rechargePerCycle ? stats.charges : undefined;
    if (max === undefined || item.broken) continue;
    item.charges = Math.min(max, (item.charges ?? 0) + gunRechargePerCycle);
  }
}
