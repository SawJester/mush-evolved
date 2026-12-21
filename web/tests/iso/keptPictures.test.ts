import { describe, expect, it } from "vitest";
import type { RoomId, ShipLayout } from "@mush2/shared";
import { shipArt } from "./shipArt.ts";
import shipMapJson from "../../../Mush/derived/ship-map.json?raw";
import { withoutBuiltOnly } from "../../src/iso/equipmentTiles.ts";
import { bounds, neighborRooms, placeWithSlots, prepareScene, spreadActors, spreadActorsKept, walkableCells } from "../../src/iso/placement.ts";
import { describeScene, keptPictures, type DoorState, type KeptPictures, type Occupant, type SceneInput } from "../../src/iso/scene.ts";

// #782: fogged tiles' pictures are kept from one scene to the next. Keeping them must never change what's drawn, and on a
// walker step, hover or selection that leaves a fogged tile as it was, it must be the same object (the renderer skips it).

const ship = withoutBuiltOnly({ ...shipArt(), ...JSON.parse(shipMapJson) } as ShipLayout);
const person = (id: string): Occupant => ({ id, name: id, isBot: false, character: "kuanti", you: id === "me", statuses: [] });

/** One room's scene as IsoRoom builds it: you at `cell`, one person in each neighbour. */
function roomScene(roomId: string) {
  const room = ship.rooms.find((r) => r.id === roomId)!;
  const rooms = [{ room, dx: 0, dy: 0 }, ...neighborRooms(ship, room)];
  const prepared = prepareScene(ship, rooms);
  const cells = walkableCells(ship, room);
  const neighbours = rooms.slice(1).map((r) => r.room.id as RoomId);
  const people = new Map([["me", person("me")], ...neighbours.map((n) => [`${n}-p`, person(`${n}-p`)] as const)]);
  const place = (cell: { x: number; y: number }) => {
    const theirs = rooms.slice(1).map((r) => [{ id: `${r.room.id}-p`, cell: walkableCells(ship, r.room)[0]!, width: 32, height: 48 }]);
    const { sprites } = placeWithSlots(prepared, [[{ id: "me", cell, width: 32, height: 48 }], ...theirs], []);
    return sprites;
  };
  const describe = (placed: ReturnType<typeof place>, over: Partial<SceneInput> = {}) =>
    describeScene({
      layout: ship,
      room: room.id as RoomId,
      placed,
      box: bounds(placed.filter((s) => s.room === room.id)),
      people,
      walkers: new Map(),
      beds: new Map(),
      seats: new Map(),
      corpses: [],
      equipment: new Map(),
      reachable: new Set(neighbours),
      selected: null,
      selectedDoor: null,
      hoverKey: null,
      ownCells: new Set(),
      doors: new Map(),
      ...over,
    });
  return { cells, neighbours, place, describe, room: room.id };
}

/**
 * A scene as the renderer reads it. A tile's `image.frame` is its placed sprite (`imageOf`), so a kept picture's carries
 * the paint order from when it was made; the renderer reads only the frame's rectangle (`Frame`).
 */
const drawn = (s: ReturnType<typeof describeScene>) => ({
  ...s,
  sprites: s.sprites.map((p) => ({ ...p, image: { ...p.image, frame: { sx: p.image.frame.sx, sy: p.image.frame.sy, width: p.image.frame.width, height: p.image.frame.height } } })),
});
const fogged = (s: ReturnType<typeof describeScene>) => s.sprites.filter((p) => p.role === "tile" && p.effect);

describe("kept pictures (#782)", () => {
  it("draw the same scene as describing it afresh, across rooms, steps, hovers, selections, doors and looks", () => {
    const motorNeighbour = roomScene("MOTOR_ROOM").neighbours[0]!;
    for (const id of ["CORRIDOR_A", "COMMAND_CENTER", "HYDROPONIC_CENTER", "MOTOR_ROOM", motorNeighbour, "LASER_TURRET_A_0", "BEDROOM_A"]) {
      const r = roomScene(id);
      const kept: KeptPictures = keptPictures();
      const door = [...r.place(r.cells[0]!)].find((s) => s.room !== r.room && s.door)!;
      const steps: [{ x: number; y: number }, Partial<SceneInput>][] = [
        [r.cells[0]!, {}],
        [r.cells[1]!, {}],
        [r.cells[2]!, { hoverKey: `n:${r.neighbours[0]}` }],
        [r.cells[2]!, { selectedDoor: r.neighbours[1] ?? null }],
        [r.cells[3]!, { doors: new Map<string, DoorState>([[door.key, "opening"]]) }],
        [r.cells[3]!, { doors: new Map<string, DoorState>([[door.key, "open"]]) }],
        [r.cells[3]!, { looks: new Map([["core_pilgred", "core_pilgred_upgrade"]]) }],
        [r.cells.at(-1)!, {}],
        [r.cells[0]!, {}],
      ];
      for (const [cell, over] of steps) {
        const placed = r.place(cell);
        expect(drawn(r.describe(placed, { ...over, kept }))).toEqual(drawn(r.describe(placed, over)));
      }
    }
  });

  it("rebuilds a fogged tile when its look changes, keeping the others", () => {
    const r = roomScene(roomScene("MOTOR_ROOM").neighbours[0]!);
    const kept = keptPictures();
    const placed = r.place(r.cells[0]!);
    const before = new Map(fogged(r.describe(placed, { kept })).map((p) => [p.key, p]));
    const after = r.describe(placed, { kept, looks: new Map([["core_pilgred", "core_pilgred_upgrade"]]) });
    const tiles = after.sprites.filter((p) => p.role === "tile" && before.has(p.key));
    const upgraded = tiles.filter((p) => p.slice === "core_pilgred");
    expect(upgraded.length).toBeGreaterThan(0);
    for (const p of upgraded) expect(p).not.toBe(before.get(p.key));
    for (const p of tiles.filter((p) => p.slice !== "core_pilgred")) expect(p).toBe(before.get(p.key));
  });

  it("are the same objects after a walker step for every fogged tile that looks the same", () => {
    const r = roomScene("CORRIDOR_A");
    const kept = keptPictures();
    const before = r.describe(r.place(r.cells[0]!), { kept });
    const after = r.describe(r.place(r.cells[1]!), { kept });
    const was = new Map(fogged(before).map((p) => [p.key, p]));
    const same = fogged(after).filter((p) => was.get(p.key) === p);
    for (const p of fogged(after)) if (was.get(p.key) !== p) expect(drawn({ ...after, sprites: [p] })).not.toEqual(drawn({ ...after, sprites: [was.get(p.key)!] }));
    expect(same.length).toBeGreaterThan(fogged(after).length / 2);
  });

  it("are rebuilt for a room whose fog lifts on hover, and kept for the others", () => {
    const r = roomScene("CORRIDOR_A");
    const kept = keptPictures();
    const placed = r.place(r.cells[0]!);
    const before = new Map(fogged(r.describe(placed, { kept })).map((p) => [p.key, p]));
    const hovered = r.neighbours[0]!;
    const after = r.describe(placed, { kept, hoverKey: `n:${hovered}` });
    const tiles = after.sprites.filter((p) => p.role === "tile" && before.has(p.key));
    const lifted = tiles.filter((p) => p.effect === "foggedLifted");
    expect(lifted.length).toBeGreaterThan(0);
    for (const p of lifted) expect(p).not.toBe(before.get(p.key));
    for (const p of tiles.filter((p) => p.effect === "fogged")) expect(p).toBe(before.get(p.key));
  });
});

describe("placeWithSlots (#782)", () => {
  it("keeps a tile's placed sprite from one step to the next while its paint order is the same", () => {
    const r = roomScene("CORRIDOR_A");
    const a = r.place(r.cells[0]!);
    const b = r.place(r.cells[1]!);
    const was = new Map(a.map((s) => [s.key, s]));
    for (const s of b) {
      if (s.kind === "actor") continue;
      const last = was.get(s.key)!;
      if (last.order === s.order) expect(s).toBe(last);
      else expect(s).not.toBe(last);
    }
  });
});

describe("spreadActorsKept (#782)", () => {
  it("spreads as spreadActors does, once per cell list and count", () => {
    const cells = walkableCells(ship, ship.rooms.find((r) => r.id === "CORRIDOR_A")!);
    for (const n of [0, 1, 3, 6]) {
      expect(spreadActorsKept(cells, n)).toEqual(spreadActors(cells, n));
      expect(spreadActorsKept(cells, n)).toBe(spreadActorsKept(cells, n));
    }
    expect(spreadActorsKept([...cells], 3)).not.toBe(spreadActorsKept(cells, 3));
  });
});
