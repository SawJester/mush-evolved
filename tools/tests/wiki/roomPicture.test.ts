// The wiki's room pictures (#902): each room as every game starts, drawn from the ship map and art.

import { DEFAULT_CONFIG, EQUIPMENT_TYPES, WIKI_ROOMS, placedEquipment } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { readShip } from "../../src/shipLayout/shipMap.ts";
import { HIDDEN, LOOKS } from "../../../web/src/iso/roomAppearance.ts";
import { CAMERA_SLICES } from "../../../web/src/iso/equipmentTiles.ts";
import { roomPicture, roomSprites } from "../../../wiki/src/roomPicture.ts";

/** Reading the sprite sheets takes several seconds, more on a busy machine. */
const SHEETS_MS = 90_000;

const ship = readShip();
const roomOf = (id: string) => ship.rooms.find((r) => r.id === id)!;
const sprites = new Map(WIKI_ROOMS.map((id) => [id, roomSprites(id)]));
const slicesIn = (id: string) => sprites.get(id)!.map((s) => s.slice);

describe("the wiki's room pictures", () => {
  it("draw something in every room, on a transparent background, the same each time", () => {
    for (const room of WIKI_ROOMS) {
      const { width, height, rgba } = roomPicture(room);
      let drawn = 0;
      for (let i = 3; i < rgba.length; i += 4) if (rgba[i] === 255) drawn++;
      expect(drawn, room).toBeGreaterThan((width * height) / 4);
      expect(rgba[3], `${room}: its corner`).toBe(0);
    }
    expect(roomPicture("SICK_BAY")).toEqual(roomPicture("SICK_BAY"));
  }, SHEETS_MS);

  it("show no camera, nothing a project adds or changes, and no other room", () => {
    const later = new Set([...CAMERA_SLICES, ...HIDDEN.flatMap((h) => ("until" in h ? h.slices : [])), ...LOOKS.map((l) => l.as)]);
    for (const room of WIKI_ROOMS) {
      expect(slicesIn(room).filter((s) => later.has(s)), room).toEqual([]);
      expect(new Set(sprites.get(room)!.map((s) => s.room)), room).toEqual(new Set([room]));
    }
    // What stands there until a machine replaces it does show.
    expect(slicesIn("SPACESHIP_BAY_AA")).toContain("spaceship_broken");
  });

  it("show exactly the equipment the room starts with", () => {
    for (const room of WIKI_ROOMS) {
      const placed = placedEquipment(roomOf(room)).map(({ type, tile }) => ({ type, slice: roomOf(room).tiles[tile]!.slice }));
      const starts = DEFAULT_CONFIG.equipment[room]!.map((e) => e.type).sort();
      expect(placed.map((p) => p.type).filter((t) => !EQUIPMENT_TYPES[t]!.builtOnly).sort(), room).toEqual(starts);
      const slices = slicesIn(room);
      for (const { type, slice } of placed) expect(slices.includes(slice), `${room}: ${type} (${slice})`).toBe(starts.includes(type));
    }
  });
});
