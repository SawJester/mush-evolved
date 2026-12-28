// What the wiki's room pages show (#850): one page per room of the Daedalus, with its doors and what it holds at the
// start of every game, read from the config. Pure: no state, no RNG. Anything placed or drawn at random (the storage
// and ship-wide items, the doors that start broken, which drugs the Medlab gets) is never tied to a room here.

import { SHIP_ROOMS } from "./config.ts";
import { START_DRUG_EXTRAS, START_DRUG_TYPES } from "./drugs.ts";
import type { ItemTypeId } from "./itemIds.ts";
import type { GameConfig, RoomId } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";

/** Every room with a page: the Daedalus' own, so no patrol ship, Icarus in flight or cheat room. */
export const WIKI_ROOMS: readonly RoomId[] = SHIP_ROOMS.map((r) => r.id);

export interface WikiRoomFacts {
  /** The rooms its doors lead to. */
  doors: readonly RoomId[];
  /** The equipment it starts with, each type once. */
  equipment: { type: string; count: number; startsBroken: boolean }[];
  /** The items that always start there, each type once; a planted hydropot counts apart, by its species. */
  items: { type: ItemTypeId; plant?: { species: ItemTypeId }; count: number }[];
  /** How many drugs it starts with (the Medlab). Which ones is drawn per game, so only the number is given. */
  drugs: number;
}

export function wikiRoomFacts(config: DeepReadonly<GameConfig>, room: RoomId): WikiRoomFacts {
  const equipment = new Map<string, WikiRoomFacts["equipment"][number]>();
  for (const { type } of config.equipment[room] ?? []) {
    const entry = equipment.get(type);
    if (entry) entry.count++;
    else equipment.set(type, { type, count: 1, startsBroken: config.startBrokenEquipment.includes(type) });
  }
  const items = new Map<string, WikiRoomFacts["items"][number]>();
  for (const item of config.startItems) {
    if (!("room" in item) || item.room !== room) continue;
    const key = `${item.type}:${item.plant?.species ?? ""}`;
    const entry = items.get(key);
    if (entry) entry.count++;
    else items.set(key, { type: item.type, ...(item.plant && { plant: { species: item.plant.species } }), count: 1 });
  }
  return {
    doors: config.rooms[room] ?? [],
    equipment: [...equipment.values()],
    items: [...items.values()],
    drugs: room === "SICK_BAY" ? START_DRUG_TYPES + START_DRUG_EXTRAS : 0,
  };
}

/** The rooms with a page that start with this equipment, and how many each has; none for equipment built or installed later. */
export function wikiEquipmentRooms(config: DeepReadonly<GameConfig>, type: string): { room: RoomId; count: number }[] {
  return WIKI_ROOMS.map((room) => ({ room, count: (config.equipment[room] ?? []).filter((e) => e.type === type).length })).filter((r) => r.count > 0);
}
