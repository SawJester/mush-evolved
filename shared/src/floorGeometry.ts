// Which cells of a room are floor and where to stand on them: pure grid math over the map, shared by the client (which
// draws people), the rules (which place bodies, drones and hostile NPCs, spot.ts) and `npm run ship-layout` (which writes
// each room's floor into ship-rooms.json for the rules, floor.ts). Imports nothing that loads the generated data.

import { placedEquipment, type CellRun, type RoomLayout, type ShipLayout } from "./shipLayout.ts";

export type Cell = { x: number; y: number };

export const cellKey = (c: Cell) => `${c.x},${c.y}`;
export const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

/** The cell under a body's head, from the one under its feet: the next one back along the axis it lies on, as the art is drawn. */
export const headCell = (feet: Cell, head: "x" | "y"): Cell => (head === "x" ? { x: feet.x - 1, y: feet.y } : { x: feet.x, y: feet.y - 1 });

/**
 * Cells someone can stand on (Grid.isWalkable): floor not covered by a door or
 * by any entity footprint except decals and chairs, and with no wall on it (the
 * original's cells held floor or wall, never both; the map has floor under some
 * walls where rooms meet). Footprints extend from the anchor toward -x/-y
 * (Ship.buildRoomBmp mkDep/mkDoor).
 */
export function walkableCells(layout: ShipLayout, room: RoomLayout): { x: number; y: number; walkway?: true }[] {
  const blocked = new Set<string>();
  for (const t of room.tiles) {
    const slice = layout.slices[t.slice]!;
    if (t.kind === "wall") blocked.add(`${t.x},${t.y}`);
    if (t.kind !== "entity" && t.kind !== "door") continue;
    if (slice.flags.some((f) => f === "decal" || f === "chair")) continue;
    const [w, h] = slice.footprint ?? [1, 1];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) blocked.add(`${t.x - i},${t.y - j}`);
  }
  const walkways = new Set(room.tiles.filter((t) => t.kind === "ground" && isWalkway(t.slice, t.frame)).map((t) => `${t.x},${t.y}`));
  return room.tiles
    .filter((t) => t.kind === "ground" && !blocked.has(`${t.x},${t.y}`))
    .map((t) => (walkways.has(`${t.x},${t.y}`) ? { x: t.x, y: t.y, walkway: true as const } : { x: t.x, y: t.y }));
}

/**
 * Floor art that is a walkway: the plain floor's milky blue strip (`GROUND` frame 1, with its few
 * marked pieces, 2-5) and the deck floor's dark paths with cyan dashes (`GROUND_DECK` from frame 8;
 * 0-7 are its grey plates). `walkPath` prefers them when routes tie.
 */
export function isWalkway(slice: string, frame: number): boolean {
  return (slice === "GROUND" && frame >= 1 && frame <= 5) || (slice === "GROUND_DECK" && frame >= 8);
}

/** Clearance beyond this many cells doesn't make a spot any better. */
const MAX_CLEARANCE = 3;

/**
 * Deterministic standing spots, one per actor in the order given: prefer open
 * floor (cells far from anything blocking), then the middle of that floor.
 * They keep clear of the cells already `taken`, if the room allows.
 */
export function spreadActors(cells: readonly Cell[], count: number, taken: readonly Cell[] = []): Cell[] {
  if (cells.length === 0) return [];
  const walkable = new Set(cells.map((c) => `${c.x},${c.y}`));
  const clearance = (c: Cell) => {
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
  const picked: Cell[] = [];
  const near = (c: Cell, gap: number) =>
    [...taken, ...picked].some((p) => Math.max(Math.abs(p.x - c.x), Math.abs(p.y - c.y)) <= gap);
  for (let i = 0; i < count; i++) {
    const spot = ranked.find((c) => !near(c, 1)) ?? ranked.find((c) => !near(c, 0)) ?? ranked[i % ranked.length]!;
    picked.push({ x: spot.x, y: spot.y });
  }
  return picked;
}

/**
 * The cells to stand on to use the thing drawn by `room.tiles[tile]`, best first: the middle of
 * its wider edge (the x-run if at least as wide as deep, else the y-run),
 * camera-facing side first, then outward along that edge, then the far
 * side of the same edge, then the narrow edges; only walkable ones, never a chair's (#800). With none, the nearest walkable cell alone.
 * Footprints extend from the anchor toward -x/-y (see walkableCells). People standing at a terminal take one each
 * (the `stand` of an `occupancy` spot). Empty for a room with no floor.
 */
export function standSpots(
  layout: ShipLayout,
  room: RoomLayout,
  tile: number,
  cells: readonly Cell[],
): Cell[] {
  const t = room.tiles[tile];
  if (!t || cells.length === 0) return [];
  const open = openFloor(cells, chairCells(layout, room));
  const [w, h] = layout.slices[t.slice]!.footprint ?? [1, 1];
  const x0 = t.x - w + 1, y0 = t.y - h + 1;
  /** Cells of one edge, middle first (for an even edge, the lower-index middle cell first). */
  const edge = (len: number, at: (i: number) => Cell) =>
    Array.from({ length: len }, (_, i) => i)
      .sort((a, b) => Math.abs(a - (len - 1) / 2) - Math.abs(b - (len - 1) / 2) || a - b)
      .map(at);
  const frontY = edge(w, (i) => ({ x: x0 + i, y: t.y + 1 }));
  const frontX = edge(h, (j) => ({ x: t.x + 1, y: y0 + j }));
  const backY = edge(w, (i) => ({ x: x0 + i, y: y0 - 1 }));
  const backX = edge(h, (j) => ({ x: x0 - 1, y: y0 + j }));
  const order = w >= h ? [...frontY, ...backY, ...frontX, ...backX] : [...frontX, ...backX, ...frontY, ...backY];
  const walkable = new Set(open.map((c) => `${c.x},${c.y}`));
  const found = order.filter((c) => walkable.has(`${c.x},${c.y}`));
  if (found.length > 0) return found;
  const cx = (x0 + t.x) / 2, cy = (y0 + t.y) / 2;
  return [[...open].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]!];
}

/**
 * Getting to a cell off the floor (a seat inside a turret, under its footprint, #192): the floor cell nearest it, to
 * walk to, from which you climb in (`stepsOnto`). Undefined for a cell on the floor, or a room with none.
 */
export function offFloorStep(cells: readonly Cell[], cell: Cell): Cell | undefined {
  if (cells.some((c) => c.x === cell.x && c.y === cell.y)) return undefined;
  const dist = (c: Cell) => Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y);
  return [...cells].sort((a, b) => dist(a) - dist(b) || a.x - b.x || a.y - b.y)[0];
}

/**
 * The free cell nearest `to`, in steps over the floor (`to` itself if it's free); chairs only when nothing else is
 * free. Cells in `held` are taken; `fits` can rule out others. For a seat off the floor, counted from the floor beside
 * it. Undefined when every cell that can be walked to from there is taken.
 */
export function nearestFree(cells: readonly Cell[], to: Cell, held: ReadonlySet<string>, chairs: ReadonlySet<string>, fits: (c: Cell) => boolean = () => true): Cell | undefined {
  const floor = new Set(cells.map(cellKey));
  const start = floor.has(cellKey(to)) ? to : offFloorStep(cells, to);
  if (!start) return undefined;
  const far = (c: Cell) => Math.hypot(c.x - to.x, c.y - to.y);
  const seen = new Set([cellKey(start)]);
  let ring: Cell[] = [{ x: start.x, y: start.y }];
  let chair: Cell | undefined;
  while (ring.length) {
    const free = ring.filter((c) => !held.has(cellKey(c)) && fits(c)).sort((a, b) => far(a) - far(b) || a.x - b.x || a.y - b.y);
    const best = free.find((c) => !chairs.has(cellKey(c)));
    if (best) return best;
    chair ??= free[0];
    const next: Cell[] = [];
    for (const c of ring) {
      for (const n of [{ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y }, { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 }]) {
        const k = cellKey(n);
        if (!floor.has(k) || seen.has(k)) continue;
        seen.add(k);
        next.push(n);
      }
    }
    ring = next;
  }
  return chair;
}

/** The cells (as keys) of a room's chairs, on the floor or under a console or turret. */
export function chairCells(layout: ShipLayout, room: RoomLayout): Set<string> {
  return new Set(room.tiles.filter((t) => t.kind === "entity" && layout.slices[t.slice]?.flags.includes("chair")).map(cellKey));
}

/** The floor people and things may be put on: all but the chairs, unless there is nothing else (#800). */
export function openFloor<C extends Cell>(cells: readonly C[], chairs: ReadonlySet<string>): readonly C[] {
  const open = cells.filter((c) => !chairs.has(cellKey(c)));
  return open.length > 0 ? open : cells;
}

/** `cells` as horizontal strips, top to bottom: the short form ship-rooms.json keeps them in. */
export function toRuns(cells: readonly Cell[]): CellRun[] {
  const runs: CellRun[] = [];
  for (const { x, y } of [...cells].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const last = runs.at(-1);
    if (last && last[1] === y && last[0] + last[2] === x) last[2]++;
    else runs.push([x, y, 1]);
  }
  return runs;
}

/** The cells of `toRuns`. */
export const fromRuns = (runs: readonly CellRun[]): Cell[] => runs.flatMap(([x, y, n]) => Array.from({ length: n }, (_, i) => ({ x: x + i, y })));

/**
 * What the rules know of a room's floor (`ShipRoom.floor`, `chairs`, `built`): its cells and chairs before anything is
 * built, what each built-only piece the map places there takes up once it is (the client's `roomAsBuilt`), and where to
 * stand at each piece of equipment `stands` picks.
 */
export function floorData(layout: ShipLayout, room: RoomLayout, is: { stands: (type: string) => boolean; builtOnly: (type: string) => boolean }) {
  const placed = placedEquipment(room);
  const later = placed.filter((e) => is.builtOnly(e.type));
  const drop = new Set(later.map((e) => e.tile));
  const bare: RoomLayout = { ...room, tiles: room.tiles.filter((_, i) => !drop.has(i)), equipment: room.equipment.filter((b) => !is.builtOnly(b.id)) };
  const cells = walkableCells(layout, bare);
  const spots = (r: RoomLayout, tile: number, floor: readonly Cell[]) => standSpots(layout, r, tile, floor).map(({ x, y }): [number, number] => [x, y]);
  return {
    floor: toRuns(cells),
    chairs: toRuns([...chairCells(layout, bare)].map((k) => ({ x: Number(k.split(",")[0]), y: Number(k.split(",")[1]) }))),
    stands: new Map(placedEquipment(bare).filter((e) => is.stands(e.type)).map((e) => [e.id, spots(bare, e.tile, cells)])),
    built: later.map(({ type, tile }) => {
      const withIt: RoomLayout = { ...bare, tiles: [...bare.tiles, room.tiles[tile]!] };
      const left = walkableCells(layout, withIt);
      const keys = new Set(left.map(cellKey));
      return { type, blocks: toRuns(cells.filter((c) => !keys.has(cellKey(c)))), ...(is.stands(type) && { stands: spots(withIt, bare.tiles.length, left) }) };
    }),
  };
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
