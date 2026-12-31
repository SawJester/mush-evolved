// Each room's floor as the rules know it (#800), from ship-rooms.json (`npm run ship-layout`): its cells, its chairs, and
// where people stand at its terminals and beds. A room off the map (a patrol ship, the Icarus away, the cheat room) has none.

import { SHIP_ROOMS } from "./config.ts";
import { cellKey, fromRuns, headCell, nearestFree, openFloor, spreadActors, type Cell } from "./floorGeometry.ts";
import type { ShipRoom } from "./shipLayout.ts";
import type { GameState, RoomId } from "./types.ts";
import type { HeadAxis } from "./types/player.ts";

export interface RoomFloor {
  /** Every cell someone can stand or sit on. */
  cells: readonly Cell[];
  /** `cells` without the chairs. */
  open: readonly Cell[];
  /** The chairs' cells, as keys. */
  chairs: ReadonlySet<string>;
  has(c: Cell): boolean;
}

/** The part of the game the floor depends on: a built sofa or MycoScan takes some of it up. */
type Built = Readonly<Pick<GameState, "equipment">>;

const ROOMS: ReadonlyMap<string, ShipRoom> = new Map(SHIP_ROOMS.map((r) => [r.id, r]));

/** Each floor worked out so far, by room and the built-only pieces standing there. */
const floors = new Map<string, RoomFloor>();

/** `room`'s floor as it is now: without what the built-only equipment there takes up, as the client draws it (`roomAsBuilt`). */
export function roomFloor(state: Built, room: RoomId): RoomFloor | undefined {
  const map = ROOMS.get(room);
  if (!map?.floor.length) return undefined;
  const built = (map.built ?? []).filter((b) => state.equipment[room]?.some((e) => e.type === b.type));
  const key = [room, ...built.map((b) => b.type)].join();
  let floor = floors.get(key);
  if (!floor) {
    const blocked = new Set(built.flatMap((b) => fromRuns(b.blocks)).map(cellKey));
    const cells = fromRuns(map.floor).filter((c) => !blocked.has(cellKey(c)));
    const chairs = new Set(fromRuns(map.chairs).map(cellKey));
    const keys = new Set(cells.map(cellKey));
    floors.set(key, (floor = { cells, open: openFloor(cells, chairs), chairs, has: (c) => keys.has(cellKey(c)) }));
  }
  return floor;
}

const placed = (room: RoomId, equipment: string) => ROOMS.get(room)?.equipment.find((e) => e.id === equipment);

/** The cells of the chairs at a terminal, from the map (`ShipRoom` equipment's `chairs`); none for most equipment. */
export const terminalChairs = (room: RoomId, equipment: string): readonly Cell[] => placed(room, equipment)?.chairs ?? [];

/** The cells to stand on at a terminal or bed, best first, leaving out any a built piece took up. None if the map doesn't place it. */
export function standingPlaces(state: Built, room: RoomId, equipment: string): Cell[] {
  // A built piece (a sofa) isn't on the map by id: it stands where the map has one of its type.
  const type = state.equipment[room]?.find((e) => e.id === equipment)?.type;
  const stands = placed(room, equipment)?.stands ?? ROOMS.get(room)?.built?.find((b) => b.type === type)?.stands ?? [];
  const floor = roomFloor(state, room);
  return stands.map(([x, y]) => ({ x, y })).filter((c) => floor?.has(c));
}

/** The cell of a terminal's standing place number `stand`; more people than places share them, in turn. */
export function terminalStand(state: Built, room: RoomId, equipment: string, stand: number): Cell | undefined {
  const places = standingPlaces(state, room, equipment);
  return places[stand % Math.max(places.length, 1)];
}

/** The free floor cell of `room` nearest `to` (`nearestFree`): a chair only if nothing else is free, none if nothing is. */
export function freeCellNear(state: Built, room: RoomId, to: Cell, held: readonly Cell[]): Cell | undefined {
  const floor = roomFloor(state, room);
  return floor && nearestFree(floor.cells, to, new Set(held.map(cellKey)), floor.chairs);
}

/** Where a body lies: the cell under its feet, and the way its head points. */
export type LyingCell = Cell & { head: HeadAxis };

/** Whether a body lying at `at` has both its cells on `floor` and off the chairs. */
export const liesOnFloor = (floor: RoomFloor, at: LyingCell): boolean =>
  [at, headCell(at, at.head)].every((c) => floor.has(c) && !floor.chairs.has(cellKey(c)));

/**
 * The place nearest `to` in `room` where a body fits on two cells of floor, off the chairs and off the cells of the
 * `bodies` already there; on top of those only when it fits nowhere else. Where it fits both ways, the cell decides
 * which, so bodies don't all lie alike. None if the room has no two such cells together.
 */
export function lyingCellNear(state: Built, room: RoomId, to: Cell, bodies: readonly Cell[]): LyingCell | undefined {
  const floor = roomFloor(state, room);
  if (!floor) return undefined;
  const lieAt = (feet: Cell, taken: ReadonlySet<string>): LyingCell | undefined => {
    const axes: HeadAxis[] = (feet.x + feet.y) % 2 === 0 ? ["y", "x"] : ["x", "y"];
    const ways = axes.map((head) => ({ x: feet.x, y: feet.y, head }));
    return ways.find((way) => liesOnFloor(floor, way) && !taken.has(cellKey(way)) && !taken.has(cellKey(headCell(way, way.head))));
  };
  for (const taken of [new Set(bodies.map(cellKey)), new Set<string>()]) {
    const feet = nearestFree(floor.cells, to, taken, floor.chairs, (c) => lieAt(c, taken) !== undefined);
    if (feet) return lieAt(feet, taken);
  }
  return undefined;
}

/**
 * A free cell in the open part of `room`, for something nobody can say where it is. It keeps clear of the cells in
 * `held`, and, if there's room, of where the client draws the `people` here who have no known cell (the same
 * `spreadActors`). With no free floor, a free chair; with nothing free, a shared cell.
 */
export function openCell(state: Built, room: RoomId, held: readonly Cell[], people: number): Cell | undefined {
  const floor = roomFloor(state, room);
  if (!floor) return undefined;
  const taken = new Set(held.map(cellKey));
  const free = (c: Cell | undefined) => (c && !taken.has(cellKey(c)) ? c : undefined);
  return (
    free(spreadActors(floor.open, 1, [...held, ...spreadActors(floor.open, people)])[0]) ??
    floor.open.find((c) => free(c)) ??
    floor.cells.find((c) => free(c)) ??
    floor.open[0]
  );
}
