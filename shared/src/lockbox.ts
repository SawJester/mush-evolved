// Lockboxes (owner, 2027-01-01, #989): capsules that don't come from a tank or the combustion chamber arrive in these.
// Each holds one kind of capsule (`ItemState.holds`), at most `config.lockbox.capacity`; the number left is its charges.
// Opening one is actions/open_lockbox.ts.

import { FUEL_CAPSULE_ITEM, type ItemTypeId, LOCKBOX_ITEM, OXYGEN_CAPSULE_ITEM } from "./itemIds.ts";
import { produceItem, spawnInRoom } from "./items.ts";
import type { GameState, ItemState, PlayerState, RoomId } from "./types.ts";

/** What a lockbox can hold. */
export type CapsuleItem = typeof FUEL_CAPSULE_ITEM | typeof OXYGEN_CAPSULE_ITEM;

export const isCapsule = (type: ItemTypeId): type is CapsuleItem => type === FUEL_CAPSULE_ITEM || type === OXYGEN_CAPSULE_ITEM;

/** How many capsules go in each lockbox of a delivery: full ones, then the rest (10 is 4, 4 and 2). */
export function lockboxLoads(amount: number, capacity: number): number[] {
  const loads: number[] = [];
  for (let left = amount; left > 0; left -= capacity) loads.push(Math.min(left, capacity));
  return loads;
}

/** `spawnInRoom` for goods from outside: capsules come in as many lockboxes as they need, anything else loose. Mutates a state the caller already cloned. */
export function deliverToRoom(state: GameState, room: RoomId, type: ItemTypeId, count: number): void {
  if (!isCapsule(type)) {
    spawnInRoom(state, room, type, count);
    return;
  }
  for (const charges of lockboxLoads(count, state.config.lockbox.capacity)) {
    spawnInRoom(state, room, LOCKBOX_ITEM, 1, { holds: type, charges });
  }
}

/** `produceItem` for something found: a capsule comes in a lockbox of its own. Mutates a state the caller already cloned. */
export function produceFound(state: GameState, player: Readonly<PlayerState>, type: ItemTypeId): { item: ItemState; inInventory: boolean } {
  if (!isCapsule(type)) return produceItem(state, player, type);
  const produced = produceItem(state, player, LOCKBOX_ITEM);
  fillWithOne(produced.item, type);
  return produced;
}

/** Turns an item into `type` where it is: a capsule becomes a lockbox holding it. Mutates a state the caller already cloned. */
export function turnInto(item: ItemState, type: ItemTypeId): void {
  if (!isCapsule(type)) {
    item.type = type;
    return;
  }
  item.type = LOCKBOX_ITEM;
  fillWithOne(item, type);
}

function fillWithOne(box: ItemState, type: CapsuleItem): void {
  box.holds = type;
  box.charges = 1;
}
