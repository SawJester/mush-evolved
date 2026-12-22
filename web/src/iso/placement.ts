// Pure placement math for the isometric room view: no DOM, no React, so it
// can be unit tested and run headless. Reproduces the original Flash client
// (clients/iso/src: V2DIso.grid2px, Data.setup). This module holds walking and
// standing geometry: spots, seats, paths, doors, neighbours, bounds and hit-testing.

import type { RoomLayout, ShipLayout } from "@mush2/shared";
// By module, not the package's index: the index imports ship-rooms.json, which plain Node (`npm run
// ship-render`) can't load without an import attribute.
import { placedEquipment } from "@mush2/shared/src/shipLayout.ts";
import { gridToPx, type PlacedSprite, R, walkableCells } from "./grid.ts";
import type { PreparedScene } from "./paintOrder.ts";

// Paint order, the scene cache and the shared grid basics live in their own modules (#788); callers
// keep importing them from here.
export { ACTOR_OFFSET, type Actor, frameRect, gridToPx, isWalkway, type PlacedSprite, WALL_RUNS, walkableCells, wallRuns } from "./grid.ts";
export {
  type CellSlot,
  placeActors,
  placeRoom,
  placeScene,
  placeWithSlots,
  type PreparedScene,
  prepareScene,
  type SceneRoom,
  type SceneRooms,
  type SlotCell,
} from "./paintOrder.ts";
export { createSceneCache, type SceneCache, type SceneCacheStats } from "./sceneCache.ts";

const spreadOn = new WeakMap<readonly { x: number; y: number }[], Map<number, { x: number; y: number }[]>>();

/**
 * `spreadActors`, kept per cell list and count: a neighbour's people are spread again only when how many there are
 * changes, not on every walker step in the room you're in (#782). Callers mustn't change what it returns.
 */
export function spreadActorsKept(cells: readonly { x: number; y: number }[], count: number): readonly { x: number; y: number }[] {
  let byCount = spreadOn.get(cells);
  if (!byCount) spreadOn.set(cells, (byCount = new Map()));
  let spots = byCount.get(count);
  if (!spots) byCount.set(count, (spots = spreadActors(cells, count)));
  return spots;
}

/**
 * Deterministic standing spots, one per actor in the order given: prefer open
 * floor (cells far from anything blocking), then the middle of that floor.
 * Display only; where people stand isn't game state.
 */
export function spreadActors(cells: readonly { x: number; y: number }[], count: number): { x: number; y: number }[] {
  if (cells.length === 0) return [];
  const walkable = new Set(cells.map((c) => `${c.x},${c.y}`));
  const clearance = (c: { x: number; y: number }) => {
    for (let r = 1; r <= MAX_CLEARANCE; r++) {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) if (!walkable.has(`${c.x + dx},${c.y + dy}`)) return r - 1;
    }
    return MAX_CLEARANCE;
  };
  const cx = cells.reduce((s, c) => s + c.x, 0) / cells.length;
  const cy = cells.reduce((s, c) => s + c.y, 0) / cells.length;
  const ranked = cells
    .map((c) => ({ x: c.x, y: c.y, clear: clearance(c), dist: Math.hypot(c.x - cx, c.y - cy) }))
    .sort((a, b) => b.clear - a.clear || a.dist - b.dist || a.x - b.x || a.y - b.y);

  // Greedy: best-ranked cell not next to anyone already placed. If the room
  // is too crowded for that, fall back to any free cell, then to sharing.
  const picked: { x: number; y: number }[] = [];
  const near = (c: { x: number; y: number }, gap: number) =>
    picked.some((p) => Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y)) <= gap);
  for (let i = 0; i < count; i++) {
    const spot = ranked.find((c) => !near(c, 1)) ?? ranked.find((c) => !near(c, 0)) ?? ranked[i % ranked.length]!;
    picked.push({ x: spot.x, y: spot.y });
  }
  return picked;
}

/**
 * The walkable cell whose floor diamond contains the room-pixel point (x, y),
 * or undefined if the point is off the floor. Floor diamonds are centred a
 * little below the cell anchor (the ground slices' y offset).
 */
export function cellAtPoint(
  cells: readonly { x: number; y: number }[],
  x: number,
  y: number,
): { x: number; y: number } | undefined {
  return cells.find((c) => {
    const a = gridToPx(c.x, c.y);
    return Math.abs(x - a.x) / R + Math.abs(y - (a.y + FLOOR_CENTER_Y)) / (R / 2) <= 1;
  });
}

const FLOOR_CENTER_Y = 6;

/** The centre of a cell's floor diamond, in room pixels (the point `cellAtPoint` is surest of). */
export const floorCenter = (c: { x: number; y: number }) => {
  const a = gridToPx(c.x, c.y);
  return { x: a.x, y: a.y + FLOOR_CENTER_Y };
};

/**
 * The cells to stand on to use the thing drawn by `room.tiles[tile]`, best first: the middle of
 * its wider edge (the x-run if at least as wide as deep, else the y-run),
 * camera-facing side first, then outward along that edge, then the far
 * side of the same edge, then the narrow edges; only walkable ones. With none, the nearest walkable cell alone.
 * Footprints extend from the anchor toward -x/-y (see walkableCells). People standing at a terminal take one each
 * (the `stand` of an `occupancy` spot). Display only; empty for a room with no floor.
 */
export function standSpots(
  layout: ShipLayout,
  room: RoomLayout,
  tile: number,
  cells: readonly { x: number; y: number }[],
): { x: number; y: number }[] {
  const t = room.tiles[tile];
  if (!t || cells.length === 0) return [];
  const [w, h] = layout.slices[t.slice]!.footprint ?? [1, 1];
  const x0 = t.x - w + 1, y0 = t.y - h + 1;
  /** Cells of one edge, middle first (for an even edge, the lower-index middle cell first). */
  const edge = (len: number, at: (i: number) => { x: number; y: number }) =>
    Array.from({ length: len }, (_, i) => i)
      .sort((a, b) => Math.abs(a - (len - 1) / 2) - Math.abs(b - (len - 1) / 2) || a - b)
      .map(at);
  const frontY = edge(w, (i) => ({ x: x0 + i, y: t.y + 1 }));
  const frontX = edge(h, (j) => ({ x: t.x + 1, y: y0 + j }));
  const backY = edge(w, (i) => ({ x: x0 + i, y: y0 - 1 }));
  const backX = edge(h, (j) => ({ x: x0 - 1, y: y0 + j }));
  const order = w >= h ? [...frontY, ...backY, ...frontX, ...backX] : [...frontX, ...backX, ...frontY, ...backY];
  const walkable = new Set(cells.map((c) => `${c.x},${c.y}`));
  const found = order.filter((c) => walkable.has(`${c.x},${c.y}`));
  if (found.length > 0) return found;
  const cx = (x0 + t.x) / 2, cy = (y0 + t.y) / 2;
  return [[...cells].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]!];
}

/**
 * Where to stand to use the thing drawn by `room.tiles[tile]`: the first of its standing cells (`standSpots`).
 * Display only; where people stand isn't game state.
 */
export function standSpot(
  layout: ShipLayout,
  room: RoomLayout,
  tile: number,
  cells: readonly { x: number; y: number }[],
): { x: number; y: number } | undefined {
  return standSpots(layout, room, tile, cells)[0];
}

/**
 * Where someone at the terminal `equipment` (an `occupancy` spot, #192) is drawn: on its chair number `chair` if
 * the map has that chair (`chairs` on its binding), with the chair's direction ("" for a stool), or else on its
 * standing cell number `stand` (`standSpots`). A chair's cell may be off the floor, under the console or turret it belongs to (`offFloorStep`
 * gets you onto it). Undefined if the room doesn't draw that equipment. Display only.
 */
export function terminalSpot(
  layout: ShipLayout,
  room: RoomLayout,
  equipment: string,
  chair: number | undefined,
  cells: readonly { x: number; y: number }[],
  stand = 0,
): { cell: { x: number; y: number }; chair?: string } | undefined {
  const placed = placedEquipment(room).find((e) => e.id === equipment);
  if (!placed) return undefined;
  const seat = chair === undefined ? undefined : placed.chairs?.[chair];
  const t = seat && room.tiles.find((t) => t.kind === "entity" && t.x === seat.x && t.y === seat.y && layout.slices[t.slice]?.flags.includes("chair"));
  if (seat && t && cells.length > 0) return { cell: { x: seat.x, y: seat.y }, chair: layout.slices[t.slice]?.dir ?? "" };
  // More people than standing cells share them, in turn.
  const spots = standSpots(layout, room, placed.tile, cells);
  const cell = spots[stand % Math.max(spots.length, 1)];
  return cell && { cell };
}

/**
 * The top edge of each sunken turret's front rim, in the slice's own unmirrored pixels: runs of columns
 * `[x0, x1, y]` where the rim starts at row `y`, one below the cavity's floor grating (colours 6b8aad and 8aacc5).
 * Measured from the art by script, not traced by hand. Someone seated in the turret is drawn only above it, so the
 * rim covers their legs (the original masked them with an ellipse instead, HumanNPC.onTurret). `turret_alpha`, which
 * you sit on top of, has none; `turret_beta` is measured on frame 2, the one the map uses.
 */
export const TURRET_RIMS: Readonly<Record<string, readonly (readonly [x0: number, x1: number, y: number])[]>> = {
  turret_beta: [[51, 52, 24], [53, 55, 25], [56, 59, 26], [60, 65, 27], [66, 82, 28], [83, 88, 27], [89, 92, 26], [93, 95, 25], [96, 97, 24]],
  turret_alcove_b_0: [[52, 53, 30], [54, 56, 31], [57, 60, 32], [61, 66, 33], [67, 83, 34], [84, 89, 33], [90, 93, 32], [94, 96, 31], [97, 98, 30]],
  turret_alcove_b_1: [[51, 52, 24], [53, 55, 25], [56, 59, 26], [60, 65, 27], [66, 82, 28], [83, 88, 27], [89, 92, 26], [93, 95, 25], [96, 97, 24]],
  turret_alcove_a_2: [[24, 25, 24], [26, 28, 25], [29, 32, 26], [33, 38, 27], [39, 55, 28], [56, 61, 27], [62, 65, 26], [66, 68, 25], [69, 70, 24]],
};

/** The equipment id of the turret whose chair is on `cell`, if any. */
export const turretOfChair = (room: RoomLayout, cell: { x: number; y: number }): string | undefined =>
  placedEquipment(room).find((e) => e.type === "TURRET_COMMAND" && e.chairs?.some((c) => c.x === cell.x && c.y === cell.y))?.id;

/** The chair cells ("x,y") of a room's sunken turrets (`TURRET_RIMS`), each with the index of its turret's tile. */
export function sunkenSeats(room: RoomLayout): Map<string, number> {
  const seats = new Map<string, number>();
  for (const e of placedEquipment(room)) {
    const slice = room.tiles[e.tile]?.slice;
    if (e.type !== "TURRET_COMMAND" || !slice || !TURRET_RIMS[slice]) continue;
    for (const c of e.chairs ?? []) seats.set(`${c.x},${c.y}`, e.tile);
  }
  return seats;
}

/**
 * The part of the picture at (`x`, `y`) that shows over `turret`'s front rim, as a polygon in the picture's own
 * pixels: everything but the columns over the rim, from its top edge down. Undefined for a slice with no rim.
 */
export function aboveRim(turret: Pick<PlacedSprite, "slice" | "left" | "top" | "width" | "flipX">, x: number, y: number): [number, number][] | undefined {
  const rim = TURRET_RIMS[turret.slice];
  if (!rim?.length) return undefined;
  const runs = turret.flipX ? rim.map(([x0, x1, ry]) => [turret.width - 1 - x1, turret.width - 1 - x0, ry] as const).reverse() : rim;
  const dx = turret.left - x, dy = turret.top - y;
  const FAR = 10_000;
  const edge = runs.flatMap(([x0, x1, ry]): [number, number][] => [[x0 + dx, ry + dy], [x1 + 1 + dx, ry + dy]]);
  return [[-FAR, -FAR], [-FAR, FAR], [edge[0]![0], FAR], ...edge, [edge.at(-1)![0], FAR], [FAR, FAR], [FAR, -FAR]];
}

/**
 * Screen pixels a sleeper on a bed with no binding data (every built sofa) is moved from the middle of its footprint,
 * as for a `sofa` (1x3). A mirrored one (`sofaReverse`, 3x1) takes x the other way, so one tweak suits both.
 */
export const SOFA_SHIFT = { x: -1, y: 8 } as const;

/**
 * Where someone lying in the bed drawn by tile `tile` goes, as the original did (HumanNPC.layDown): on the bed tile's
 * cell, shifted by its binding's `ofsx`/`ofsy` pixels, mirrored when the binding says `flipped`. A bed with no such data
 * (a built sofa) has them in the middle of its footprint, mirrored to run along it, then moved by `SOFA_SHIFT`. Display only.
 */
export function lyingPose(layout: ShipLayout, room: RoomLayout, tile: number): { cell: { x: number; y: number }; shift?: { x: number; y: number }; flip: boolean } | undefined {
  const t = room.tiles[tile];
  if (!t) return undefined;
  const placed = placedEquipment(room).find((e) => e.tile === tile);
  const data = placed && room.equipment.find((b) => `${room.id}:${b.key ?? b.id}` === placed.id)?.data;
  if (data) {
    const parts = data.split(";");
    const num = (name: string) => Number(parts.find((p) => p.startsWith(`${name}_`))?.split("_")[1] ?? 0) || 0;
    return { cell: { x: t.x, y: t.y }, shift: { x: num("ofsx"), y: num("ofsy") }, flip: parts.includes("flipped") };
  }
  const [w, h] = layout.slices[t.slice]?.footprint ?? [1, 1];
  const flip = w > h;
  const shift: { x: number; y: number } = { x: flip ? -SOFA_SHIFT.x : SOFA_SHIFT.x, y: SOFA_SHIFT.y };
  return { cell: { x: t.x - Math.floor((w - 1) / 2), y: t.y - Math.floor((h - 1) / 2) }, ...((shift.x !== 0 || shift.y !== 0) && { shift }), flip };
}

/**
 * Getting to a cell off the floor (a seat inside a turret, under its footprint, #192): the floor cell nearest it, to
 * walk to, from which you climb in (`stepsOnto`). Undefined for a cell on the floor, or a room with none.
 */
export function offFloorStep(cells: readonly { x: number; y: number }[], cell: { x: number; y: number }): { x: number; y: number } | undefined {
  if (cells.some((c) => c.x === cell.x && c.y === cell.y)) return undefined;
  const dist = (c: { x: number; y: number }) => Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y);
  return [...cells].sort((a, b) => dist(a) - dist(b) || a.x - b.x || a.y - b.y)[0];
}

/** The cells from `from` (left out) to `to`, a step at a time along x and then y: a way across what isn't floor. */
export function stepsOnto(from: { x: number; y: number }, to: { x: number; y: number }): { x: number; y: number }[] {
  const steps: { x: number; y: number }[] = [];
  let { x, y } = from;
  while (x !== to.x) steps.push({ x: (x += Math.sign(to.x - x)), y });
  while (y !== to.y) steps.push({ x, y: (y += Math.sign(to.y - y)) });
  return steps;
}

/**
 * The shortest walk from `from` to `to` over walkable cells, both ends included, stepping along the
 * grid axes only: a stylistic choice, like the original's staircase walks (`diagonal` allows
 * diagonal steps too). Of the equally short walks, it takes one over the most walkway cells
 * (`walkway`, from `walkableCells`). Undefined when either end is off the floor or there is no way
 * through. Display only, like walking itself.
 */
export function walkPath(
  cells: readonly { x: number; y: number; walkway?: boolean }[],
  from: { x: number; y: number },
  to: { x: number; y: number },
  diagonal = false,
): { x: number; y: number }[] | undefined {
  const key = (c: { x: number; y: number }) => `${c.x},${c.y}`;
  const walkable = new Set(cells.map(key));
  if (!walkable.has(key(from)) || !walkable.has(key(to))) return undefined;
  const walkway = new Set(cells.filter((c) => c.walkway).map(key));
  const cameFrom = new Map<string, { x: number; y: number } | null>([[key(from), null]]);
  // Breadth first, so every cell at one distance is done before the next: a cell's distance and
  // its walkway count are settled before it is taken from the queue, and a later cell the same
  // distance away that would reach a neighbour over more walkway takes it over.
  const dist = new Map<string, number>([[key(from), 0]]);
  const score = new Map<string, number>([[key(from), walkway.has(key(from)) ? 1 : 0]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    if (c.x === to.x && c.y === to.y) {
      const path = [];
      for (let p: { x: number; y: number } | null | undefined = c; p; p = cameFrom.get(key(p))) path.push({ x: p.x, y: p.y });
      return path.reverse();
    }
    const steps = [{ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y }, { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 }];
    if (diagonal) steps.push({ x: c.x + 1, y: c.y + 1 }, { x: c.x + 1, y: c.y - 1 }, { x: c.x - 1, y: c.y + 1 }, { x: c.x - 1, y: c.y - 1 });
    const d = dist.get(key(c))! + 1, sc = score.get(key(c))!;
    for (const n of steps) {
      const k = key(n);
      if (!walkable.has(k)) continue;
      const through = sc + (walkway.has(k) ? 1 : 0);
      if (!cameFrom.has(k)) {
        cameFrom.set(k, c);
        dist.set(k, d);
        score.set(k, through);
        queue.push(n);
      } else if (dist.get(k) === d && through > score.get(k)!) {
        cameFrom.set(k, c);
        score.set(k, through);
      }
    }
  }
  return undefined;
}

/**
 * The walkable cell nearest the door from `room` to `target`, where someone coming in through it
 * first stands. Undefined if the room has no such door. Display only.
 */
export function doorSpot(
  layout: ShipLayout,
  room: RoomLayout,
  target: string,
  cells: readonly { x: number; y: number }[],
): { x: number; y: number } | undefined {
  const door = room.tiles.find((t) => t.door?.target === target);
  if (!door || cells.length === 0) return undefined;
  // The middle of its footprint, which extends from the anchor toward -x/-y.
  const [w, h] = layout.slices[door.slice]?.footprint ?? [1, 1];
  const cx = door.x - (w - 1) / 2, cy = door.y - (h - 1) / 2;
  const dist = (c: { x: number; y: number }) => Math.hypot(c.x - cx, c.y - cy);
  return [...cells].sort((a, b) => dist(a) - dist(b) || a.x - b.x || a.y - b.y)[0];
}

/** A step of a walk through a door: `door` marks the doorway's cells, with the key of the door sprite drawn there. */
export type DoorStep = { x: number; y: number; door?: string };

/**
 * The way through the door between the scene's first room and `to`, in scene cells: from the cell
 * in front of the door on `to`'s side (its `doorSpot`), through the doorway, to the one on this
 * side. The doorway is the drawn door's two cells, whichever room's wall holds it (one that opens,
 * if there is one); its steps carry that door's key. It is the same walk seen from either room, so
 * someone crossing over steps into the next room's view where they left the last. Undefined when
 * `to` isn't in the scene or there is no way across. Display only, like walking.
 */
export function doorPassage(prepared: PreparedScene, cells: readonly { x: number; y: number }[], to: string): DoorStep[] | undefined {
  const { layout, rooms, statics } = prepared;
  const here = rooms[0]?.room, there = rooms.find((r) => r.room.id === to), farRoom = layout.rooms.find((r) => r.id === to);
  if (!here || !there || !farRoom) return undefined;
  const shift = <C extends { x: number; y: number }>(c: C): C => ({ ...c, x: c.x + there.dx, y: c.y + there.dy });
  const farCells = walkableCells(layout, farRoom);
  const near = doorSpot(layout, here, to, cells);
  const farSpot = doorSpot(layout, farRoom, here.id, farCells);
  if (!near || !farSpot) return undefined;
  const far = shift(farSpot);
  // The drawn door between the two rooms (a front door is left out once the room behind it is drawn).
  const between = (s: PlacedSprite) => (s.room === here.id && s.door?.target === to) || (s.room === to && s.door?.target === here.id);
  const sprite = statics.find((s) => between(s) && (layout.slices[s.slice]?.anims.length ?? 0) >= 2) ?? statics.find(between);
  if (!sprite) return undefined;
  const footprint = (slice: string, x: number, y: number) => {
    const [w, h] = layout.slices[slice]?.footprint ?? [1, 1];
    return Array.from({ length: w * h }, (_, k) => ({ x: x - (k % w), y: y - Math.floor(k / w) }));
  };
  const doorCells = footprint(sprite.slice, sprite.cell.x, sprite.cell.y);
  const doorway = new Set(doorCells.map((c) => `${c.x},${c.y}`));
  const floor = [...cells, ...walkableCells(layout, here), ...farCells.map(shift), ...walkableCells(layout, there.room).map(shift), ...doorCells];
  // A front door under the drawn one isn't drawn but still blocks the floor; it can sit a cell off the drawn door.
  const frontDoors = [
    ...here.tiles.filter((t) => t.door?.target === to).flatMap((t) => footprint(t.slice, t.x, t.y)),
    ...farRoom.tiles.filter((t) => t.door?.target === here.id).flatMap((t) => footprint(t.slice, t.x, t.y).map(shift)),
  ];
  // Through the drawn doorway if possible: along the grid, then with a diagonal step (where a floor
  // only meets the doorway at a corner), then over the front doors' cells too. Searched from the
  // same end whichever room it is seen from, so both views agree on the doorway cell.
  for (const [ground, diagonal] of [[floor, false], [floor, true], [[...floor, ...frontDoors], true]] as const) {
    const path = here.id < to ? walkPath(ground, near, far, diagonal)?.reverse() : walkPath(ground, far, near, diagonal);
    if (path?.some((c) => doorway.has(`${c.x},${c.y}`))) return path.map((c) => (doorway.has(`${c.x},${c.y}`) ? { ...c, door: sprite.key } : c));
  }
  return undefined;
}

/**
 * Rooms behind `room`'s doors, each with the grid shift from `room`'s cells to
 * its own, from where the ship plan puts both (`RoomLayout.at`, from
 * tools/src/shipLayout/roomPositions.ts). The plan is one grid for the whole
 * ship, so a room is in the same place whichever room you stand in; `npm run
 * ship-check` keeps it free of overlaps. Rooms without a matching door, or off
 * the plan, are left out.
 *
 * With a larger `depth` the rooms behind those rooms' doors follow (`ring` 2, 3, ...);
 * "all" keeps going until the whole ship is reached.
 */
export function neighborRooms(
  layout: ShipLayout,
  room: RoomLayout,
  depth: 1 | 2 | "all" = 1,
): { room: RoomLayout; dx: number; dy: number; ring: number }[] {
  const result: { room: RoomLayout; dx: number; dy: number; ring: number }[] = [];
  const origin = room.at;
  if (!origin) return result;
  const doorsOf = (from: RoomLayout, ring: number) => {
    for (const t of from.tiles) {
      const target = t.door?.target;
      if (!target || target === room.id || result.some((n) => n.room.id === target)) continue;
      const other = layout.rooms.find((r) => r.id === target);
      if (!other?.at || !other.tiles.some((b) => b.door?.target === from.id)) continue;
      result.push({ room: other, dx: other.at.x - origin.x, dy: other.at.y - origin.y, ring });
    }
  };
  doorsOf(room, 1);
  const last = depth === "all" ? Infinity : depth;
  for (let ring = 2, frontier = result.slice(); ring <= last && frontier.length; ring++) {
    const before = result.length;
    for (const n of frontier) doorsOf(n.room, ring);
    frontier = result.slice(before);
  }
  return result;
}

/** Clearance beyond this many cells doesn't make a spot any better. */
const MAX_CLEARANCE = 3;

/** Bounding box of placed sprites, for sizing the view. */
export function bounds(sprites: readonly PlacedSprite[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of sprites) {
    minX = Math.min(minX, s.left);
    minY = Math.min(minY, s.top);
    maxX = Math.max(maxX, s.left + s.width);
    maxY = Math.max(maxY, s.top + s.height);
  }
  return sprites.length ? { minX, minY, width: maxX - minX, height: maxY - minY } : { minX: 0, minY: 0, width: 0, height: 0 };
}

/**
 * The topmost sprite with an opaque pixel at (x, y), in the same room-pixel
 * space as `left`/`top`. `sprites` must be in paint order (as `placeRoom`
 * returns them), so anything drawn in front, interactive or not, wins.
 * `opaque` gets the pixel in the sprite's source frame, with flips undone.
 */
export function hitTest<S extends Pick<PlacedSprite, "left" | "top" | "width" | "height" | "flipX" | "flipY">>(
  sprites: readonly S[],
  x: number,
  y: number,
  opaque: (sprite: S, px: number, py: number) => boolean,
): S | undefined {
  for (let i = sprites.length - 1; i >= 0; i--) {
    const s = sprites[i]!;
    const lx = Math.floor(x - s.left);
    const ly = Math.floor(y - s.top);
    if (lx < 0 || ly < 0 || lx >= s.width || ly >= s.height) continue;
    if (opaque(s, s.flipX ? s.width - 1 - lx : lx, s.flipY ? s.height - 1 - ly : ly)) return s;
  }
  return undefined;
}
