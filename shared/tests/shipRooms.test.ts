// Every room and equipment id the config and the rules name must exist on the real Daedalus (#193), so renaming or
// removing a room on the map can't silently turn an action off. Doors and connectivity are covered by
// tools/tests/shipLayout/, and reachability from `startRoom` by rules.test.ts.
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, SHIP_ROOMS } from "../src/config.ts";
import { XYLOPH_DROP_ROOM } from "../src/comms.ts";
import { AUXILIARY_TERMINAL_IDS } from "../src/equipment.ts";
import { HOSTILE_SPAWN_ROOM } from "../src/kube.ts";
import { TRAVEL_REACTOR, TURN_REACTORS } from "../src/navigation.ts";
import { PATROL_SHIPS } from "../src/patrol.ts";
import type { GameConfig } from "../src/types.ts";

const ROOM_IDS = new Set(SHIP_ROOMS.map((r) => r.id));

/**
 * Every config field that holds a ship room or a list of them, by its path in `DEFAULT_CONFIG`.
 * Adding a room field to the config? Add it here too: the "lists every room field" test below fails until you do.
 */
const ROOM_FIELDS: Record<string, (c: GameConfig) => string | readonly string[]> = {
  startRoom: (c) => c.startRoom,
  "heal.rooms": (c) => c.heal.rooms,
  "cook.rooms": (c) => c.cook.rooms,
  "jettison.rooms": (c) => c.jettison.rooms,
  "snoop.rooms": (c) => c.snoop.rooms,
  "schrodinger.room": (c) => c.schrodinger.room,
  "expedition.room": (c) => c.expedition.room,
  "merchants.storageRooms": (c) => c.merchants.storageRooms,
  "merchants.deliveryRoom": (c) => c.merchants.deliveryRoom,
  "comms.rebel.radioExpertRoom": (c) => c.comms.rebel.radioExpertRoom,
  "hunters.types.pirate_ship.boarding.rooms": (c) => c.hunters.types.pirate_ship!.boarding!.rooms,
  "botany.gardenRoom": (c) => c.botany.gardenRoom,
  "liquidMap.room": (c) => c.liquidMap.room,
  "circuitJelly.room": (c) => c.circuitJelly.room,
  "project.foodRetailer.room": (c) => c.project.foodRetailer.room,
  "project.jukebox.room": (c) => c.project.jukebox.room,
  "project.nerox.room": (c) => c.project.nerox.room,
  "project.dynarcade.room": (c) => c.project.dynarcade.room,
  "project.extraHydropots.room": (c) => c.project.extraHydropots.room,
  "project.extraDrone.room": (c) => c.project.extraDrone.room,
  "project.dismantling.room": (c) => c.project.dismantling.room,
  "project.trashLoad.rooms": (c) => c.project.trashLoad.rooms,
};

/** Paths of every key in `DEFAULT_CONFIG` named like a room field (`room`, `rooms`, `…Room`, `…Rooms`). */
function roomKeyPaths(value: unknown, path: string[] = []): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
  return Object.entries(value).flatMap(([key, child]) => {
    const here = [...path, key];
    const named = /^rooms?$|Rooms?$/.test(key) && (typeof child === "string" || Array.isArray(child));
    return [...(named ? [here.join(".")] : []), ...roomKeyPaths(child, here)];
  });
}

describe("ship rooms named by the config", () => {
  it("lists every room field of the config in ROOM_FIELDS", () => {
    // The top-level `rooms` is the door map itself, built from SHIP_ROOMS.
    const found = roomKeyPaths(DEFAULT_CONFIG).filter((p) => p !== "rooms");
    expect(found.filter((p) => !(p in ROOM_FIELDS)), "add these to ROOM_FIELDS in shipRooms.test.ts").toEqual([]);
  });

  it.each(Object.entries(ROOM_FIELDS))("%s names rooms on the ship", (_path, get) => {
    const value = get(DEFAULT_CONFIG);
    const rooms = typeof value === "string" ? [value] : value;
    expect(rooms.length).toBeGreaterThan(0);
    expect(rooms.filter((r) => !ROOM_IDS.has(r))).toEqual([]);
  });

  it("puts every room-bound start item in a room on the ship", () => {
    const rooms = DEFAULT_CONFIG.startItems.flatMap((item) => ("room" in item && item.room !== undefined ? [item.room] : []));
    expect(rooms.length).toBeGreaterThan(0);
    expect(rooms.filter((r) => !ROOM_IDS.has(r))).toEqual([]);
  });

  it("starts broken only equipment types the ship has", () => {
    const types = new Set(SHIP_ROOMS.flatMap((r) => r.equipment.map((e) => e.type)));
    expect(DEFAULT_CONFIG.startBrokenEquipment.filter((t) => !types.has(t))).toEqual([]);
  });
});

describe("ship rooms and equipment named by rule code", () => {
  // Ids the rules hardcode. Exported constants are imported; the rest are copied from the file named beside them.
  const rooms: Record<string, string> = {
    XYLOPH_DROP_ROOM, // comms.ts
    HOSTILE_SPAWN_ROOM, // kube.ts
    "medlab stock (drugs.ts) and the drug dispenser (actions/research.ts)": "SICK_BAY",
    "super calculator (actions/research.ts)": "NEXUS_ROOM",
    "Superkube's room order (kube.ts)": "LABORATORY",
    "tips (tips.ts)": "SICK_BAY",
    ...Object.fromEntries(PATROL_SHIPS.map((s) => [`${s.id}'s bay (patrol.ts)`, s.bay])),
  };

  it.each(Object.entries(rooms))("%s is a room on the ship", (_name, room) => {
    expect(ROOM_IDS.has(room)).toBe(true);
  });

  // Equipment ids are `ROOM:equipment`; the rules look them up in the room before the colon.
  const equipment: Record<string, string> = {
    "left reactor (navigation.ts)": TURN_REACTORS.left,
    "right reactor (navigation.ts)": TURN_REACTORS.right,
    "travel reactor (navigation.ts)": TRAVEL_REACTOR,
    "stellar antenna (modifiers.ts)": "MOTOR_ROOM:STELLAR_ANTENNA",
    "planet scanner (modifiers.ts, actions/scan_planet.ts)": "MOTOR_ROOM:PLANET_SCANNER",
    ...Object.fromEntries([...AUXILIARY_TERMINAL_IDS].map((id) => [`auxiliary terminal ${id} (equipment.ts)`, id])),
  };

  it.each(Object.entries(equipment))("%s is equipment in its room", (_name, id) => {
    const room = id.split(":")[0]!;
    expect(DEFAULT_CONFIG.equipment[room]?.map((e) => e.id) ?? []).toContain(id);
  });
});
