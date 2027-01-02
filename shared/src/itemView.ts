import { isBotanistRole, plantView } from "./botany.ts";
import { TABULATOR_ITEM } from "./itemIds.ts";
import { iTrackieOwner, visibleItemsIn } from "./items.ts";
import { copyDocument } from "./lostAnalysis.ts";
import { hasSkill } from "./skills.ts";
import { seesSpoil } from "./spoilage.ts";
import { itemCell } from "./spot.ts";
import { shownListSize } from "./theList.ts";
import type { DroneState, GameState, ItemState, ItemView, PlayerId, PlayerState } from "./types.ts";

/** Shielding (actions/reinforce.ts) is seen by living Engineers and Mush only. */
export const seesShield = (viewer: Readonly<PlayerState>): boolean =>
  viewer.alive && (viewer.role === "mush" || hasSkill(viewer, "engineer"));

/** A drone's public part (#411): name, serial and upgrades; its failure counts never leave the server. */
const droneView = ({ name, serial, upgrades }: Readonly<DroneState>): NonNullable<ItemView["drone"]> => ({
  name,
  serial,
  upgrades: [...upgrades],
});

export interface ItemSight {
  spoil: boolean;
  mush: boolean;
  shield: boolean;
  plantSick: boolean;
  hidden: (hiddenBy: PlayerId | undefined) => boolean;
  seen: (watchedBy: readonly PlayerId[] | undefined) => boolean;
}

export const ALL_ITEM_SIGHT: ItemSight = {
  spoil: true,
  mush: true,
  shield: true,
  plantSick: true,
  hidden: (hiddenBy) => hiddenBy !== undefined,
  seen: () => false,
};

export const PUBLIC_ITEM_SIGHT: ItemSight = {
  spoil: false,
  mush: false,
  shield: false,
  plantSick: false,
  hidden: () => false,
  seen: () => false,
};

export function itemSightFor(viewer: Readonly<PlayerState>): ItemSight {
  const livingMush = viewer.role === "mush" && viewer.alive;
  return {
    spoil: seesSpoil(viewer),
    mush: livingMush,
    shield: seesShield(viewer),
    plantSick: isBotanistRole(viewer),
    hidden: (hiddenBy) => hiddenBy === viewer.id,
    seen: (watchedBy) => Boolean(watchedBy?.includes(viewer.id)),
  };
}

/** The tabulator's public THE List size (`shownListSize`), when a print is possible. */
function listSizeField(state: Readonly<GameState>): { listSize?: number } {
  const listSize = shownListSize(state);
  return listSize === null ? {} : { listSize };
}

export function projectItem(state: Readonly<GameState>, item: Readonly<ItemState>, sight: ItemSight): ItemView {
  const { id, type, of, builds, charges, teaches, holds, plant, spores, hiddenBy, broken, jelly, shield, drone, document, spoil, owner, customName, mush, watchedBy, installed } = item;
  const cell = itemCell(item);
  const ownerCharacter = iTrackieOwner(state, item);
  return {
    id,
    type,
    ...(cell && { cell }),
    ...(broken && { broken }),
    ...(installed && { installed }),
    ...(spoil !== undefined && sight.spoil && { spoil }),
    ...(jelly !== undefined && sight.mush && { jelly }),
    ...(shield !== undefined && sight.shield && { shield }),
    ...(sight.hidden(hiddenBy) && { hidden: true as const }),
    ...(spores && sight.mush && { spores }),
    ...(mush && sight.mush && { mush }),
    ...(of !== undefined && { of }),
    ...(builds !== undefined && { builds }),
    ...(charges !== undefined && { charges }),
    ...(teaches !== undefined && { teaches }),
    ...(holds !== undefined && { holds }),
    ...(plant && { plant: plantView(state, { ...item, plant }, sight.plantSick) }),
    ...(drone && { drone: droneView(drone) }),
    ...(document && { document: copyDocument(document) }),
    ...(owner !== undefined && { owner }),
    ...(ownerCharacter && { ownerCharacter }),
    ...(customName !== undefined && { customName }),
    ...(sight.seen(watchedBy) && { seen: true as const }),
    ...(type === TABULATOR_ITEM && listSizeField(state)),
  };
}

/** An item as `viewer` sees it; a plant's sickness only for the Botanist role (`plantView`). */
export function itemView(state: Readonly<GameState>, item: Readonly<ItemState>, viewer: Readonly<PlayerState>): ItemView {
  return projectItem(state, item, itemSightFor(viewer));
}

/** An item as an all-seeing replay view sees it: exposes hidden items and all role-gated marks. Replay only. */
export function allSeeingItemView(state: Readonly<GameState>, item: Readonly<ItemState>): ItemView {
  return projectItem(state, item, ALL_ITEM_SIGHT);
}

/** An item's public view (no role-gated marks, no hidden flag, no personal seen mark), for room-public replay views (#652). */
export function publicItemView(state: Readonly<GameState>, item: Readonly<ItemState>): ItemView {
  return projectItem(state, item, PUBLIC_ITEM_SIGHT);
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) out[k] = canonical(v);
    }
    return out;
  }
  return value;
}

/**
 * Key identifying an item by everything the viewer can see on it, ignoring `id` and where it lies.
 * Two items with the same key are indistinguishable to this viewer and stack into one UI slot.
 */
export function itemViewKey(item: Readonly<ItemView>): string {
  const { id: _id, cell: _cell, ...visible } = item;
  return JSON.stringify(canonical(visible));
}

export interface ItemStack {
  key: string;
  items: ItemView[];
}

/** Groups items that look identical to the viewer (`itemViewKey`) into stacks, preserving first-seen order. */
export function stackItemViews(items: readonly ItemView[]): ItemStack[] {
  const byKey = new Map<string, ItemStack>();
  for (const item of items) {
    const key = itemViewKey(item);
    const existing = byKey.get(key);
    if (existing) existing.items.push(item);
    else byKey.set(key, { key, items: [item] });
  }
  return [...byKey.values()];
}

/**
 * When a player takes or consumes a room item from a stack of items that look identical to them,
 * prefer the one with the highest spore count (owner, 2026-11-21).
 * Because `itemViewKey` includes `spores` for living Mush, a Mush choosing an unspiked stack
 * never gets swapped onto a spiked item, while a human (who cannot see `spores`) always gets the
 * most spiked item from that stack.
 */
export function preferSpikedInRoom(state: Readonly<GameState>, player: Readonly<PlayerState>, item: ItemState): ItemState {
  if (item.at.kind !== "room") return item;
  const key = itemViewKey(itemView(state, item, player));
  let best = item;
  let bestSpores = item.spores ?? 0;
  for (const candidate of visibleItemsIn(state, item.at, player)) {
    const spores = candidate.spores ?? 0;
    if (spores > bestSpores && itemViewKey(itemView(state, candidate, player)) === key) {
      best = candidate;
      bestSpores = spores;
    }
  }
  return best;
}
