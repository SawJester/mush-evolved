// The wiki's equipment pictures (#903): a room that has the equipment, with it picked out.

import { DEFAULT_CONFIG, EQUIPMENT_TYPES, WIKI_ROOMS, wikiEquipmentRooms, wikiEquipmentTypes } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import type { Image } from "../../src/shipLayout/png.ts";
import { readShip } from "../../src/shipLayout/shipMap.ts";
import { highlight, highlightMargin } from "../../../wiki/src/highlight.ts";
import { equipmentFrame, equipmentPicture, equipmentSpot, roomSprites } from "../../../wiki/src/roomPicture.ts";

/** Equipment with no picture, and why. */
const NO_PICTURE: Readonly<Record<string, string>> = {
  PATROL_COMMAND: "a patrol ship's cockpit: no room of the Daedalus has it",
  PASIPHAE_COMMAND: "the Pasiphae's cockpit: no room of the Daedalus has it",
};

/** Drawn by a tile the map doesn't bind to them (`equipmentByTileKey`). */
const UNBOUND: Readonly<Record<string, RegExp>> = { CAMERA: /^camera2?$/, SUPER_CALC: /^server_active$/, SURGERY_POD: /^surgery$/ };

/** Reading the sprite sheets takes several seconds, more on a busy machine. */
const SHEETS_MS = 90_000;

const ship = readShip();
const spots = new Map(wikiEquipmentTypes().map((type) => [type, equipmentSpot(type)]));
const shown = [...spots].flatMap(([type, spot]) => (spot ? [{ type, spot }] : []));

describe("the wiki's equipment pictures", () => {
  it("exist for every equipment page, or there is a reason not to", () => {
    expect([...spots].filter(([, spot]) => !spot).map(([type]) => type).sort()).toEqual(Object.keys(NO_PICTURE).sort());
  });

  it("pick out the tile the map gives that equipment, in a room that has it", () => {
    for (const { type, spot } of shown) {
      const bound = ship.rooms.find((r) => r.id === spot.room)!.equipment.filter((b) => b.id === type).map((b) => b.tile);
      if (UNBOUND[type]) expect(spot.piece.slice, type).toMatch(UNBOUND[type]);
      else expect(bound, type).toContain(spot.piece.slice);
      const starts = wikiEquipmentRooms(DEFAULT_CONFIG, type);
      if (starts.length > 0) expect(starts.map((r) => r.room), type).toContain(spot.room);
    }
    // The room with the most of it: a dormitory, not the Medlab.
    expect(spots.get("BED")!.room).toBe("BEDROOM_A");
  });

  it("show built equipment where the rules build it, and call only the sofa's and the camera's room an example", () => {
    const { jukebox, dynarcade, nerox } = DEFAULT_CONFIG.project;
    const built = { BEAT_BOX: jukebox.room, DYNARCADE: dynarcade.room, NEROX_MACHINE: nerox.room, DRUG_DISP: "SICK_BAY", SUPER_CALC: "NEXUS_ROOM", MYCOSCAN: "LABORATORY" };
    for (const [type, room] of Object.entries(built)) expect(spots.get(type)!.room, type).toBe(room);
    const inOne = [...Object.keys(built), "SOFA"].sort();
    expect(wikiEquipmentTypes().filter((t) => EQUIPMENT_TYPES[t]!.builtOnly).sort()).toEqual(inOne);
    expect(shown.filter((s) => s.spot.example).map((s) => s.type).sort()).toEqual(["CAMERA", "SOFA"]);
  });

  it("add nothing else to the room", () => {
    const start = new Map(WIKI_ROOMS.map((id) => [id, roomSprites(id).map((s) => s.slice)]));
    for (const { type, spot } of shown) {
      const extra = spot.sprites.map((s) => s.slice);
      for (const slice of start.get(spot.room)!) if (extra.includes(slice)) extra.splice(extra.indexOf(slice), 1);
      expect(extra, type).toEqual(wikiEquipmentRooms(DEFAULT_CONFIG, type).length > 0 ? [] : [spot.piece.slice]);
    }
  });

  it("outline the piece and leave it at full brightness, even the smallest and the most covered", () => {
    for (const type of ["BEAT_BOX", "CAMERA", "FUEL_TANK", "PLASMA_SHIELD"]) {
      const spot = spots.get(type)!;
      const { width, height, rgba } = equipmentPicture(spot);
      expect({ width, height }, type).toEqual({ width: equipmentFrame(spot).width, height: equipmentFrame(spot).height });
      let white = 0;
      for (let i = 0; i < rgba.length; i += 4) if (rgba[i] === 255 && rgba[i + 1] === 255 && rgba[i + 2] === 255) white++;
      expect(white, type).toBeGreaterThan(50);
    }
  }, SHEETS_MS);
});

describe("highlight", () => {
  const image = (rows: string[], colour: number[]): Image => ({ width: rows[0]!.length, height: rows.length, rgba: Uint8Array.from(rows.flatMap((r) => [...r].flatMap((c) => (c === "#" ? colour : [0, 0, 0, 0])))) });
  const at = (img: Image, x: number, y: number) => [...img.rgba.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];

  it("darkens the rest and draws a light line, then a dark one, around what shows of the thing", () => {
    const size = Array.from({ length: 11 }, () => "#".repeat(15));
    const own = size.map((_, y) => (y === 5 ? "...##.........." : "..............."));
    const front = size.map((_, y) => (y === 5 ? "....#.........." : "..............."));
    const out = highlight(image(size, [200, 100, 0, 255]), image(own, [200, 100, 0, 255]), image(front, [9, 9, 9, 255]), 15);
    expect(highlightMargin(15)).toBe(3);
    expect(at(out, 3, 5)).toEqual([200, 100, 0, 255]);
    expect(at(out, 4, 5)).toEqual([255, 255, 255, 255]); // covered, so not part of it
    expect(at(out, 5, 5)).toEqual([255, 255, 255, 255]);
    expect(at(out, 6, 5)).toEqual([16, 16, 32, 255]);
    expect(at(out, 12, 5)).toEqual([66, 44, 22, 255]);
  });

  it("leaves out a speck cut off from the thing", () => {
    const rows = ["....................", ...Array.from({ length: 5 }, () => "...####............."), "....................", "................#...", "...................."];
    const full = rows.map((r) => "#".repeat(r.length));
    const out = highlight(image(full, [200, 100, 0, 255]), image(rows, [200, 100, 0, 255]), image(rows.map((r) => ".".repeat(r.length)), [0, 0, 0, 0]), 20);
    expect(at(out, 4, 3)).toEqual([200, 100, 0, 255]);
    expect(at(out, 16, 7)).toEqual([66, 44, 22, 255]);
    expect(at(out, 15, 7)).toEqual([66, 44, 22, 255]);
  });
});
