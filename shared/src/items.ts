// Items and where they are. Every item sits in exactly one container: a
// player's inventory (a few private slots) or a room (unlimited, visible to
// whoever is in it). Rules about who may put what where go through the
// functions here, so a change like 4 slots, a backpack modifier, or access
// controls on lockers touches one place.

import { startCharges } from "./charges.ts";
import type { CharacterId } from "./characters.ts";
import { ITRACKIE_ITEM, type ItemTypeId } from "./itemIds.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { inventorySlots } from "./modifiers.ts";
import type { Container, GameState, ItemState, LogParams, PlayerState, RoomId } from "./types.ts";

/** Whether the player carries at least one heavy item. */
export function carriesHeavy(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  return itemsIn(state, { kind: "player", id: player.id }).some((i) => ITEM_TYPES[i.type]?.heavy);
}


/** How many items a container holds at most. Rooms are unlimited. */
export function capacity(state: Readonly<GameState>, container: Container): number {
  if (container.kind === "room") return Infinity;
  const p = state.players.find((pl) => pl.id === container.id);
  return p ? inventorySlots(state, p) : 0;
}

/** Items in a container, in a stable order. */
/** Whether the item works: broken items can't be used (breakage.ts). */
export const isWorking = (item: Readonly<ItemState>): boolean => !item.broken;

export function itemsIn(state: Readonly<GameState>, container: Container): ItemState[] {
  return state.items.filter((i) => sameContainer(i.at, container));
}

/** Whether `item` is `player`'s own iTrackie. */
export const isOwnITrackie = (item: Readonly<ItemState>, player: Readonly<Pick<PlayerState, "id">>): boolean =>
  item.type === ITRACKIE_ITEM && item.owner === player.id;

/**
 * Whether a player can use their own iTrackie: it works, and they carry it or it lies in their room (owner, 2026-12-28).
 * Chat, minigames, announcements and tracking the ship beyond their own room (`viewFor`) need it.
 *
 * Someone else's gives nothing (owner, 2026-12-27, #916). Chat also accepts stand-ins, such as the Rebel Blaster
 * (`chatChannels`); this doesn't.
 */
export function hasITrackie(state: Readonly<GameState>, player: Readonly<Pick<PlayerState, "id" | "room">>): boolean {
  const carried = itemsIn(state, { kind: "player", id: player.id });
  const onFloor = itemsIn(state, { kind: "room", id: player.room });
  const withinReach = [...carried, ...onFloor];
  return withinReach.some((item) => isOwnITrackie(item, player) && isWorking(item));
}

/**
 * Where a player's own iTrackie (`owner`) is, for the minimap (owner, 2026-12-22, #802): the room it lies in, or that of
 * whoever carries it, a hostile included (#916). Undefined when it no longer exists. Broken ones count: they still transmit. A carried one wins over a dropped one.
 */
export function iTrackieRoom(state: Readonly<GameState>, player: Readonly<Pick<PlayerState, "id">>): RoomId | undefined {
  const own = state.items.filter((i) => isOwnITrackie(i, player));
  const at = (own.find((i) => i.at.kind === "player") ?? own[0])?.at;
  if (!at) return undefined;
  if (at.kind === "room") return at.id;
  return at.kind === "player" ? state.players.find((p) => p.id === at.id)?.room : state.hostiles.find((h) => h.id === at.id)?.room;
}

/** The character an iTrackie is named after (its `owner`, public: "Chun's iTrackie", #916). Undefined for anything else. */
export const iTrackieOwner = (state: Readonly<GameState>, item: Readonly<Pick<ItemState, "type" | "owner">>): CharacterId | undefined =>
  item.type === ITRACKIE_ITEM ? state.players.find((p) => p.id === item.owner)?.character : undefined;

/**
 * The log params naming an item (#965): its type, and what the client needs to write "Bob the Banana Plant" when it has a
 * name: `itemName` (the custom one, else a drone's own, which comes with its `itemSerial`), and a named plant's `itemSpecies`.
 * A lockbox's `holds` names it for its capsules.
 */
export interface NamedItemParams {
  item: ItemTypeId;
  itemName?: string;
  itemSerial?: number;
  itemSpecies?: ItemTypeId;
  holds?: ItemTypeId;
}

export function namedItemParams(item: Readonly<ItemState>): NamedItemParams & LogParams {
  const { type, customName, drone, plant, holds } = item;
  if (customName) return { item: type, itemName: customName, ...(plant && { itemSpecies: plant.species }) };
  if (drone) return { item: type, itemName: drone.name, itemSerial: drone.serial };
  return { item: type, ...(holds !== undefined && { holds }) };
}

/** The log params of a line about the plant in a pot, named by its species (`item`), for lines written once the plant may be gone from it. */
export function plantParams(species: ItemTypeId, customName: string | undefined): NamedItemParams & LogParams {
  return { item: species, ...(customName && { itemName: customName, itemSpecies: species }) };
}

/** `namedItemParams`, and whose it is for an iTrackie ("Chun's iTrackie"). */
export function itemParams(state: Readonly<GameState>, item: Readonly<ItemState>): NamedItemParams & LogParams {
  const owner = iTrackieOwner(state, item);
  return { ...namedItemParams(item), ...(owner && { owner }) };
}

export function hasSpace(state: Readonly<GameState>, container: Container): boolean {
  return itemsIn(state, container).length < capacity(state, container);
}

/**
 * Whether a player can take from or put into a container right now: their own
 * inventory, or the room they are in. Access controls (locked storage, other
 * players' inventories) would go here.
 */
export function canReach(state: Readonly<GameState>, player: Readonly<PlayerState>, container: Container): boolean {
  return container.kind === "player" ? container.id === player.id : container.id === player.room;
}

/** Whether this item exists for a player at all: not hidden by someone else (actions/hide.ts). */
export const seesItem = (item: Readonly<ItemState>, viewer: Readonly<PlayerState>): boolean =>
  item.hiddenBy === undefined || item.hiddenBy === viewer.id;

/** Whether a player can see and use this item: its container is within reach, and it isn't hidden from them. */
export function canReachItem(state: Readonly<GameState>, player: Readonly<PlayerState>, item: Readonly<ItemState>): boolean {
  return canReach(state, player, item.at) && seesItem(item, player);
}

/** The items in a container that this player can see: a room's storage minus what others hid. */
export function visibleItemsIn(state: Readonly<GameState>, container: Container, viewer: Readonly<PlayerState>): ItemState[] {
  return itemsIn(state, container).filter((i) => seesItem(i, viewer));
}

/** Whether a player may move an item to a container. Doesn't check whose turn it is. */
export function canTransfer(
  state: Readonly<GameState>,
  player: Readonly<PlayerState>,
  item: Readonly<ItemState>,
  to: Container,
): boolean {
  return !sameContainer(item.at, to) && canReachItem(state, player, item) && canReach(state, player, to) && hasSpace(state, to);
}

export function sameContainer(a: Container, b: Container): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/**
 * Creates an item for a player. It goes to their inventory if there is room;
 * otherwise they "knock it over" and it lands in the room (confirmed
 * 2026-10-13). Every action that hands an item to a player goes through here;
 * actions that leave items in the room (dismantle's scraps) place them directly.
 * Mutates a state the caller already cloned.
 */
/** A fresh item id. */
export const newItemId = (state: GameState): string => `item-${state.nextItemId++}`;

/** Takes an item out of the game (used up, eaten, installed, thrown out) and returns it. The caller has checked it exists. */
export function removeItem(state: GameState, id: string): ItemState {
  const index = state.items.findIndex((i) => i.id === id);
  // splice(-1) would take the last item instead.
  if (index < 0) throw new Error(`no item ${id}`);
  return state.items.splice(index, 1)[0]!;
}

/** Takes an item out of the game if it is still present, returning it (or undefined if already removed). */
export function removeItemIfPresent(state: GameState, id: string): ItemState | undefined {
  const index = state.items.findIndex((i) => i.id === id);
  if (index < 0) return undefined;
  return state.items.splice(index, 1)[0]!;
}

/**
 * Moves a carried item from `{ kind: "player", id: player.id }` to `{ kind: "room", id: player.room }`.
 * Respects `ITEM_TYPES[item.type]?.canDrop !== false` unless `bypassCanDrop` is true (e.g. combat fumbles).
 * Returns `true` if the item was moved, `false` if it was not carried by `player` or cannot be dropped.
 */
export function dropWeapon(
  state: GameState,
  player: Readonly<PlayerState>,
  item: ItemState,
  options?: { bypassCanDrop?: boolean },
): boolean {
  if (item.at.kind !== "player" || item.at.id !== player.id) return false;
  if (!options?.bypassCanDrop && ITEM_TYPES[item.type]?.canDrop === false) return false;
  const index = state.items.findIndex((i) => i.id === item.id);
  if (index < 0) return false;
  const [moved] = state.items.splice(index, 1) as [ItemState];
  delete moved.hiddenBy;
  moved.at = { kind: "room", id: player.room };
  state.items.push(moved);
  return true;
}

export function produceItem(next: GameState, player: Readonly<PlayerState>, type: ItemTypeId): { item: ItemState; inInventory: boolean } {
  const mine: Container = { kind: "player", id: player.id };
  const inInventory = hasSpace(next, mine);
  const charges = startCharges(next.config, type);
  const item: ItemState = { id: newItemId(next), type, at: inInventory ? mine : { kind: "room", id: player.room }, ...(type === ITRACKIE_ITEM && { owner: player.id }), ...(charges !== undefined && { charges }) };
  next.items.push(item);
  return { item, inInventory };
}

/**
 * Puts an item an action just changed (cooked, hyperfrozen, opened) in the player's inventory if it was on the floor and
 * they have a free slot (owner, 2027-01-01, #988). Otherwise it stays where it is, hidden or not. Part of the action, so
 * not a Take: no log line, injury roll or stat. Mutates a state the caller already cloned.
 */
export function handOver(state: GameState, player: Readonly<PlayerState>, item: ItemState): void {
  const mine: Container = { kind: "player", id: player.id };
  if (item.at.kind !== "room" || !hasSpace(state, mine)) return;
  removeItem(state, item.id);
  delete item.hiddenBy;
  item.at = mine;
  // Last in the list, so it takes the next free slot, as a taken item does.
  state.items.push(item);
}

/**
 * Spawns `count` (default 1) items of `type` on the floor of `room`, with any
 * default start charges and optional per-item `extra` fields. Mutates a state
 * the caller already cloned.
 */
export function spawnInRoom(
  state: GameState,
  room: RoomId,
  type: ItemTypeId,
  count = 1,
  extra?: Partial<Omit<ItemState, "id" | "type" | "at">> | (() => Partial<Omit<ItemState, "id" | "type" | "at">>),
): void {
  const charges = startCharges(state.config, type);
  for (let i = 0; i < count; i++) {
    const fields = typeof extra === "function" ? extra() : extra;
    state.items.push({ id: newItemId(state), type, at: { kind: "room", id: room }, ...(charges !== undefined && { charges }), ...fields });
  }
}
