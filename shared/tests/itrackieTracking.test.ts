import { describe, expect, it } from "vitest";
import { breakEquipment } from "../src/breakage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { noITrackieNeeded } from "../src/comms.ts";
import { breakDoor, doorId } from "../src/doors.ts";
import { startFire } from "../src/fire.ts";
import { ITRACKIE_ITEM, REBEL_BLASTER_ITEM } from "../src/itemIds.ts";
import { produceItem } from "../src/items.ts";
import { PROJECT_COMPLETE } from "../src/projects.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, RoomId } from "../src/types.ts";
import { iTrackieOf, makeSeats, player, rebelCallAt, testConfig } from "./support.ts";

// Tracking the ship beyond your own room needs your own iTrackie, carried or on your room's floor (owner, 2026-12-08,
// 2026-12-28): other people's places,
// fires, broken equipment and broken doors. The Rebel Blaster and Luyten-Ceti's brain probes don't stand in for it.

const HERE = "REFECTORY";
const HERE_DOOR = doorId(HERE, DEFAULT_CONFIG.rooms[HERE]![0]!);
const ELSEWHERE = "LABORATORY";
const ELSEWHERE_DOOR = doorId(ELSEWHERE, DEFAULT_CONFIG.rooms[ELSEWHERE]!.find((r) => r !== HERE)!);

/** Everyone with an iTrackie, p0 and p1 in the refectory, p2 in the lab; fires, breakdowns and broken doors in both, all detected; ACTOPI on. */
function ship(): GameState {
  const s = createGame(makeSeats(3), testConfig(), 3);
  for (const p of s.players) p.room = p.id === "p2" ? ELSEWHERE : HERE;
  s.bios.actopi = true;
  for (const p of s.players) produceItem(s, p, ITRACKIE_ITEM);
  for (const room of [HERE, ELSEWHERE]) {
    startFire(s, room);
    breakEquipment(s, s.equipment[room]!.find((e) => DEFAULT_CONFIG.repair.chance[e.type] !== undefined)!);
  }
  breakDoor(s, HERE_DOOR);
  breakDoor(s, ELSEWHERE_DOOR);
  for (const id of ["FIRE_SENSOR", "EQUIPMENT_SENSOR", "DOOR_SENSOR"]) s.projects[id] = PROJECT_COMPLETE;
  return s;
}

/** Puts p0's iTrackie on the floor of `room`: another room than theirs, unless told. */
function withoutITrackie(s: GameState, room: RoomId = ELSEWHERE): GameState {
  iTrackieOf(s, "p0")!.at = { kind: "room", id: room };
  return s;
}

const roomOf = (s: GameState, id: string) => viewFor(s, "p0").players.find((p) => p.id === id)?.room;

describe("tracking with an iTrackie", () => {
  it("shows other rooms' people, fires, broken equipment and doors to a carrier", () => {
    const s = ship();
    const v = viewFor(s, "p0");
    expect(roomOf(s, "p2")).toBe(ELSEWHERE);
    expect(v.burningRooms.sort()).toEqual([HERE, ELSEWHERE].sort());
    expect(v.brokenDoors).toEqual(expect.arrayContaining([HERE_DOOR, ELSEWHERE_DOOR]));
    expect(v.alerts.reports.some((r) => r.kind !== "door" && r.room === ELSEWHERE)).toBe(true);
    expect(v.alerts.fires).toBe(2);
  });

  it("works from the floor of your room, but not from a roommate's hands (owner, 2026-12-28)", () => {
    const s = withoutITrackie(ship(), HERE);
    expect(roomOf(s, "p2")).toBe(ELSEWHERE);
    expect(viewFor(s, "p0").burningRooms.sort()).toEqual([HERE, ELSEWHERE].sort());
    iTrackieOf(s, "p0")!.at = { kind: "player", id: "p1" };
    expect(roomOf(s, "p2")).toBeUndefined();
    expect(viewFor(s, "p0").burningRooms).toEqual([HERE]);
  });

  it("doesn't track with a broken one, carried or on the floor (owner, 2026-12-28)", () => {
    for (const s of [ship(), withoutITrackie(ship(), HERE)]) {
      iTrackieOf(s, "p0")!.broken = true;
      const v = viewFor(s, "p0");
      expect(roomOf(s, "p2")).toBeUndefined();
      expect(v.burningRooms).toEqual([HERE]);
      expect(v.brokenDoors).toEqual([HERE_DOOR]);
      expect(v.alerts.fires).toBe(1);
      // Others still see p0's marker through it (#802).
      player(s, "p1").room = ELSEWHERE;
      expect(viewFor(s, "p1").players.find((p) => p.id === "p0")?.room).toBe(HERE);
    }
  });

  it("without one, only your own room's: no one elsewhere placed, not even as an unidentified dot", () => {
    const s = withoutITrackie(ship());
    const v = viewFor(s, "p0");
    expect(roomOf(s, "p1")).toBe(HERE);
    expect(roomOf(s, "p2")).toBeUndefined();
    expect(v.unidentified).toEqual([]);
    expect(v.burningRooms).toEqual([HERE]);
    expect(v.brokenDoors).toEqual([HERE_DOOR]);
    expect(v.alerts.reports.every((r) => (r.kind === "door" ? r.door === HERE_DOOR : r.room === HERE))).toBe(true);
    expect(v.alerts.reports.length).toBe(3);
    expect([v.alerts.fires, v.alerts.broken, v.alerts.doors]).toEqual([1, 1, 1]);
    // p1 still carries theirs.
    expect(viewFor(s, "p1").burningRooms.sort()).toEqual([HERE, ELSEWHERE].sort());
  });

  it("without one and ACTOPI off, no unidentified dots elsewhere either", () => {
    const s = withoutITrackie(ship());
    s.bios.actopi = false;
    expect(viewFor(s, "p0").unidentified).toEqual([]);
    // p2, and p0's marker, which stays with the iTrackie they left there (#802).
    expect(viewFor(s, "p1").unidentified).toEqual([ELSEWHERE, ELSEWHERE]);
  });

  it("a Rebel Blaster or Luyten-Ceti's brain probes don't stand in for it", () => {
    const s = withoutITrackie(ship());
    produceItem(s, player(s, "p0"), REBEL_BLASTER_ITEM);
    rebelCallAt(s, "LUYTEN_CETI", 100);
    expect(noITrackieNeeded(s)).toBe(true);
    const v = viewFor(s, "p0");
    expect(roomOf(s, "p2")).toBeUndefined();
    expect(v.burningRooms).toEqual([HERE]);
  });
});
