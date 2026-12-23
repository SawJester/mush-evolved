// Mush/src/common/data/Map.hx -> ship-plan.json, the top-down deck plan for
// the minimap. The original built it from a color-coded image (shipMap_s1.png)
// that isn't in the archive, but Map.hx keeps the result as a serialized
// string (`s1Cache`), so we read that instead. Equipment locations on the plan
// are projected from ship-map.json the same way the original's Minimap.hx did
// (`extractAndRematchPc`).

import { placedEquipment, type CellRun, type ShipArt, type ShipMap, type ShipPlan, type TilePlacement } from "../../../shared/src/shipLayout.ts";
import { unserialize, type HaxeCustom, type HaxeEnum } from "./haxe.ts";

interface V2I {
  x: number;
  y: number;
}

interface Cached {
  graphic: {
    roomPosList: HaxeCustom;
    wallList: V2I[];
    doorList: Record<number, { posList: V2I[]; roomList: HaxeEnum[] }>;
  };
}

/**
 * Corridors are 2 cells wide in the original, too narrow for a full-size person icon (3.2 cells, `ICON` in
 * web/src/scene/ShipPlanMap.tsx), so we widen them to this many cells.
 */
export const CORRIDOR_WIDTH = 4;
const ORIGINAL_CORRIDOR_WIDTH = 2;

/**
 * The plan column or row repeated to widen each corridor: corridors A, B and C, then A's crossing arm. Repeating the
 * whole line stretches everything it passes through, so rooms, doors and walls stay aligned.
 */
const WIDEN = { x: [15, 40, 61], y: [21] };

/** Where the cells at `at` end up on one axis once the `lines` are repeated: several places if it is on such a line. */
function widened(at: number, lines: readonly number[]): number[] {
  const extra = CORRIDOR_WIDTH - ORIGINAL_CORRIDOR_WIDTH;
  const start = at + extra * lines.filter((line) => line < at).length;
  return Array.from({ length: lines.includes(at) ? extra + 1 : 1 }, (_, i) => start + i);
}

/** The serialized plan in Map.hx: the `#if neko` branch of `s1Cache`. */
export function cachedPlan(mapHx: string): string {
  const m = /s1Cache\s*=\s*#if neko\s*"([^"]*)"/.exec(mapHx) ?? fail("Map.hx: no s1Cache string");
  return m[1]!;
}

/**
 * @param roomIds the RoomId enum in order, so enum indices map to ids.
 * @param map ship-map.json rooms, used to project equipment footprints onto the plan.
 * @param art ship-art.json slices, for equipment footprints.
 */
export function convertShipPlan(serialized: string, roomIds: readonly string[], map?: ShipMap, art?: ShipArt): ShipPlan {
  const data = unserialize(serialized) as Cached;
  const { roomPosList, wallList, doorList } = data.graphic;
  // EnumHash.hxSerialize writes the enum's name, then an IntHash keyed by enum index.
  const [enumName, byIndex] = roomPosList.parts as [string, Record<number, { posList: V2I[] }>];
  if (enumName !== "_RoomId") fail(`roomPosList is keyed by ${enumName}`);
  const roomId = (index: number) => roomIds[index] ?? fail(`unknown room index ${index}`);

  const all = [...wallList, ...Object.values(byIndex).flatMap((r) => r.posList)];
  const minX = Math.min(...all.map((c) => c.x));
  const minY = Math.min(...all.map((c) => c.y));
  const shift = (cells: V2I[]) =>
    cells.flatMap((c) => widened(c.y - minY, WIDEN.y).flatMap((y) => widened(c.x - minX, WIDEN.x).map((x) => ({ x, y }))));
  const shifted = shift(all);

  const rooms = Object.entries(byIndex).map(([index, r]) => ({ id: roomId(Number(index)), runs: runs(shift(r.posList)) }));
  const doors = Object.values(doorList).map((d) => {
    if (d.roomList.length !== 2) fail(`door joins ${d.roomList.length} rooms`);
    const [a, b] = d.roomList.map((e) => roomId(e.index)) as [string, string];
    return {
      rooms: (a < b ? [a, b] : [b, a]) as [string, string],
      cells: shift(d.posList).map((c) => [c.x, c.y] as [number, number]),
    };
  });
  doors.sort((d, e) => d.rooms.join().localeCompare(e.rooms.join()) || d.cells[0]![1] - e.cells[0]![1] || d.cells[0]![0] - e.cells[0]![0]);
  const equipment = map && art ? projectEquipment(rooms, map, art) : [];
  return {
    width: Math.max(...shifted.map((c) => c.x)) + 1,
    height: Math.max(...shifted.map((c) => c.y)) + 1,
    rooms,
    doors,
    walls: runs(shift(wallList)),
    equipment,
  };
}

const CAMERA_SLICES = new Set(["camera", "camera2"]);
const SERVER_SLICES = new Set(["server", "server_active"]);

/**
 * Projects each piece of equipment from `ship-map.json` onto its room's floor cells in `ship-plan.json`,
 * matching the original Flash client's `Minimap.hx` (`extractAndRematchPc`): linear bounding-box mapping
 * snapped to the nearest room cell, expanded to a 3x3 patch clipped to the room's floor cells.
 */
function projectEquipment(
  planRooms: readonly { id: string; runs: CellRun[] }[],
  map: ShipMap,
  art: ShipArt,
): ShipPlan["equipment"] {
  const byRoom = new Map(map.rooms.map((r) => [r.id, r]));
  const result: ShipPlan["equipment"] = [];

  for (const planRoom of planRooms) {
    const mapRoom = byRoom.get(planRoom.id);
    if (!mapRoom || mapRoom.tiles.length === 0) continue;

    const roomCells: V2I[] = [];
    const cellSet = new Set<string>();
    for (const [rx, ry, n] of planRoom.runs) {
      for (let i = 0; i < n; i++) {
        roomCells.push({ x: rx + i, y: ry });
        cellSet.add(`${rx + i},${ry}`);
      }
    }
    if (roomCells.length === 0) continue;

    const tgtMinX = Math.min(...roomCells.map((c) => c.x));
    const tgtMaxX = Math.max(...roomCells.map((c) => c.x));
    const tgtMinY = Math.min(...roomCells.map((c) => c.y));
    const tgtMaxY = Math.max(...roomCells.map((c) => c.y));

    const srcMinX = Math.min(...mapRoom.tiles.map((t) => t.x));
    const srcMaxX = Math.max(...mapRoom.tiles.map((t) => t.x));
    const srcMinY = Math.min(...mapRoom.tiles.map((t) => t.y));
    const srcMaxY = Math.max(...mapRoom.tiles.map((t) => t.y));

    const projectCell = (x: number, y: number): V2I => {
      const px = srcMaxX > srcMinX ? (x - srcMinX) / (srcMaxX - srcMinX) : 0.5;
      const py = srcMaxY > srcMinY ? (y - srcMinY) / (srcMaxY - srcMinY) : 0.5;
      const estX = Math.round(px * (tgtMaxX - tgtMinX) + tgtMinX);
      const estY = Math.round(py * (tgtMaxY - tgtMinY) + tgtMinY);
      let best = roomCells[0]!;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const c of roomCells) {
        const d = (c.x - estX) ** 2 + (c.y - estY) ** 2;
        if (d < bestDist) {
          bestDist = d;
          best = c;
        }
      }
      return best;
    };

    const entries: { id: string; tiles: TilePlacement[] }[] = placedEquipment(mapRoom).map((p) => {
      const tiles = [mapRoom.tiles[p.tile]!];
      if (p.type === "SURGERY_POD") {
        const pod = mapRoom.tiles.find((t) => t.slice === "surgery");
        if (pod) tiles.push(pod);
      }
      return { id: p.id, tiles };
    });
    const cameraTile = mapRoom.tiles.find((t) => CAMERA_SLICES.has(t.slice));
    if (cameraTile) entries.push({ id: `${mapRoom.id}:CAMERA`, tiles: [cameraTile] });
    const serverTile = mapRoom.tiles.find((t) => SERVER_SLICES.has(t.slice));
    if (serverTile) entries.push({ id: `${mapRoom.id}:SUPER_CALC`, tiles: [serverTile] });

    for (const entry of entries) {
      const patch: V2I[] = [];
      for (const tile of entry.tiles) {
        const [fw, fh] = art.slices[tile.slice]?.footprint ?? [1, 1];
        for (let dx = 0; dx < fw; dx++) {
          for (let dy = 0; dy < fh; dy++) {
            const center = projectCell(tile.x - dx, tile.y - dy);
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                const cx = center.x + ox;
                const cy = center.y + oy;
                if (cellSet.has(`${cx},${cy}`)) patch.push({ x: cx, y: cy });
              }
            }
          }
        }
      }
      if (patch.length > 0) result.push({ id: entry.id, room: mapRoom.id, runs: runs(patch) });
    }
  }

  result.sort((a, b) => a.room.localeCompare(b.room) || a.id.localeCompare(b.id));
  return result;
}

/** Packs cells into horizontal runs, top to bottom, left to right. */
export function runs(cells: V2I[]): CellRun[] {
  const sorted = [...new Map(cells.map((c) => [`${c.x},${c.y}`, c])).values()].sort((a, b) => a.y - b.y || a.x - b.x);
  const out: CellRun[] = [];
  for (const c of sorted) {
    const last = out.at(-1);
    if (last && last[1] === c.y && last[0] + last[2] === c.x) last[2]++;
    else out.push([c.x, c.y, 1]);
  }
  return out;
}

/** One room, door, equipment, or wall row per line. */
export function formatShipPlan(plan: ShipPlan): string {
  const list = (items: unknown[]) => `[\n${items.map((i) => `    ${JSON.stringify(i)}`).join(",\n")}\n  ]`;
  return `{\n  "width": ${plan.width},\n  "height": ${plan.height},\n  "rooms": ${list(plan.rooms)},\n  "doors": ${list(plan.doors)},\n  "walls": ${JSON.stringify(plan.walls)},\n  "equipment": ${list(plan.equipment)}\n}\n`;
}

function fail(message: string): never {
  throw new Error(`ship-plan: ${message}`);
}
