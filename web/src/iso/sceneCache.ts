// Prepared scenes kept across room changes (#783): each room's sorted tiles and the overlaps between
// each pair of rooms, in ship coordinates, so a room change only prepares what came into view.

import type { RoomLayout, ShipLayout } from "@mush2/shared";
import { chairCells, openFloor, walkableCells } from "@mush2/shared/src/floorGeometry.ts";
import { FRONT_DOORS, gridToPx, type PlacedSprite, WALL_RUNS, wallRuns } from "./grid.ts";
import { baseOrder, compare, leftOrder, link, PASS, type PreparedScene, prepareScene, type SceneRooms, type Sortable, tileSortables } from "./paintOrder.ts";

/** Counters for verifying that room changes reuse already-prepared rooms and room pairs. */
export interface SceneCacheStats {
  roomsBuilt: number;
  pairsLinked: number;
  setReused: number;
}

/**
 * Caches prepared tile sortables and overlap edges in ship coordinates across room changes (#783).
 * Rooms stay prepared while their layout and visible front doors are unchanged; room pairs keep
 * their cross-room edges; and moving within the same set of rooms (whole-ship fog) only shifts
 * coordinates and updates the few same-cell tie-breakers.
 */
export interface SceneCache {
  readonly layout: ShipLayout;
  readonly stats: SceneCacheStats;
  prepare(rooms: SceneRooms): PreparedScene;
  walkableCells(room: RoomLayout): readonly { x: number; y: number; walkway?: true }[];
  /** `walkableCells` without the chairs, for placing people nobody can say where they are (#800). */
  openCells(room: RoomLayout): readonly { x: number; y: number }[];
}

interface WallInfo {
  idx: number;
  kind: "wall" | "door";
  slice: string;
  x: number;
  y: number;
  runs: readonly { axis: "x" | "y"; x: number; y: number }[];
}

interface PairEntry {
  aBeforeB: number[];
  bBeforeA: number[];
  /** [ia, ib] pairs (index in room a, then in room b) whose order is decided by their scenes: the higher scene draws first. */
  tieEdges: number[];
}

interface RoomEntry {
  room: RoomLayout;
  id: string;
  statics: (PlacedSprite & Sortable)[];
  byLeft: number[];
  intraEdges: number[];
  /** Intra-room edges with this room's T marks, by `teeKey`, for rooms with a wall teeing into their own wall. */
  intraByTee: Map<string, number[]>;
  walls: WallInfo[];
  minLeft: number;
  maxRight: number;
  minTop: number;
  maxBottom: number;
  maxWidth: number;
  pairs: WeakMap<RoomEntry, Map<string, PairEntry>>;
}

interface CanonicalRoom {
  entry: RoomEntry;
  tees: ReadonlyMap<number, string>;
  teeKey: string;
  hasSelfTee: boolean;
}

interface SetEntry {
  items: readonly CanonicalRoom[];
  staticsShip: (PlacedSprite & Sortable)[];
  tieGroups: readonly { start: number; len: number }[];
  fixedEdges: Int32Array;
  tieEdges: readonly [number, number][];
  byLeftShip: Int32Array;
  maxWidth: number;
}

/** Sort key fields before `scene` in `baseOrder`: only sprites tying on all five can change order with `scene`. */
const preSceneOrder = (a: Sortable, b: Sortable) =>
  a.pass - b.pass ||
  a.depth - b.depth ||
  b.prio - a.prio ||
  a.screenX - b.screenX ||
  a.stage - b.stage;

/** Bottom-up 2-way merge of already-sorted lists, stable across equal elements. */
function mergeSorted<T>(lists: readonly (readonly T[])[], cmp: (a: T, b: T) => number): T[] {
  if (lists.length === 0) return [];
  let cur: (readonly T[])[] = lists.slice();
  while (cur.length > 1) {
    const next: T[][] = [];
    for (let i = 0; i < cur.length; i += 2) {
      const a = cur[i]!, b = cur[i + 1];
      if (!b) {
        next.push(a.slice());
        continue;
      }
      const out: T[] = new Array(a.length + b.length);
      let pa = 0, pb = 0, k = 0;
      while (pa < a.length && pb < b.length) {
        out[k++] = cmp(a[pa]!, b[pb]!) <= 0 ? a[pa++]! : b[pb++]!;
      }
      while (pa < a.length) out[k++] = a[pa++]!;
      while (pb < b.length) out[k++] = b[pb++]!;
      next.push(out);
    }
    cur = next;
  }
  return cur[0]!.slice();
}

const frontDoorsCache = new WeakMap<RoomLayout, readonly string[]>();

function omittedFrontDoorsKey(room: RoomLayout, drawn: ReadonlySet<string>): string {
  let targets = frontDoorsCache.get(room);
  if (!targets) {
    const found: string[] = [];
    for (const t of room.tiles) {
      if (FRONT_DOORS.has(t.slice) && t.door) found.push(t.door.target);
    }
    targets = found;
    frontDoorsCache.set(room, targets);
  }
  let key = "";
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i]!;
    if (drawn.has(target)) key = key ? `${key},${target}` : target;
  }
  return key;
}

/** `statics` with copies of the sprites a set's T junctions mark (`under`); the cached sprites are left as they are. */
function withTees(statics: readonly (PlacedSprite & Sortable)[], tees: ReadonlyMap<number, string>): readonly (PlacedSprite & Sortable)[] {
  if (!tees.size) return statics;
  const out = statics.slice();
  for (const [idx, over] of tees) out[idx] = { ...out[idx]!, under: over };
  return out;
}

function sweepIntraEdges(statics: readonly (PlacedSprite & Sortable)[], byLeft: readonly number[]): number[] {
  const edges: number[] = [];
  for (let p = 0; p < byLeft.length; p++) {
    const i = byLeft[p]!;
    for (let q = p + 1; q < byLeft.length; q++) {
      const j = byLeft[q]!;
      if (statics[j]!.left >= statics[i]!.left + statics[i]!.width) break;
      link(statics, i, j, edges);
    }
  }
  return edges;
}

export function createSceneCache(layout: ShipLayout): SceneCache {
  const stats: SceneCacheStats = { roomsBuilt: 0, pairsLinked: 0, setReused: 0 };
  const roomCache = new WeakMap<RoomLayout, Map<string, RoomEntry>>();
  const openCache = new WeakMap<RoomLayout, readonly { x: number; y: number }[]>();
  const walkableCache = new WeakMap<RoomLayout, readonly { x: number; y: number; walkway?: true }[]>();
  const recentSets: SetEntry[] = [];
  const MAX_RECENT_SETS = 2;

  const getRoomEntry = (room: RoomLayout, drawn: ReadonlySet<string>): RoomEntry => {
    const omitKey = omittedFrontDoorsKey(room, drawn);
    let byOmit = roomCache.get(room);
    if (!byOmit) roomCache.set(room, (byOmit = new Map()));
    let entry = byOmit.get(omitKey);
    if (entry) return entry;

    stats.roomsBuilt++;
    const at = room.at!;
    const statics = tileSortables(layout, { room, dx: at.x, dy: at.y }, 0, drawn).sort(baseOrder);
    const byLeft = leftOrder(statics);
    const intraEdges = sweepIntraEdges(statics, byLeft);
    const walls: WallInfo[] = [];
    let minLeft = Infinity, maxRight = -Infinity, minTop = Infinity, maxBottom = -Infinity, maxWidth = 0;
    for (let idx = 0; idx < statics.length; idx++) {
      const s = statics[idx]!;
      if (s.left < minLeft) minLeft = s.left;
      if (s.left + s.width > maxRight) maxRight = s.left + s.width;
      if (s.top < minTop) minTop = s.top;
      if (s.top + s.height > maxBottom) maxBottom = s.top + s.height;
      if (s.width > maxWidth) maxWidth = s.width;
      if (s.kind === "wall" || s.kind === "door") {
        walls.push({
          idx,
          kind: s.kind,
          slice: s.slice,
          x: s.cell.x,
          y: s.cell.y,
          runs: wallRuns(layout, { kind: s.kind, slice: s.slice, x: s.cell.x, y: s.cell.y }),
        });
      }
    }
    entry = {
      room,
      id: room.id,
      statics,
      byLeft,
      intraEdges,
      intraByTee: new Map(),
      walls,
      minLeft,
      maxRight,
      minTop,
      maxBottom,
      maxWidth,
      pairs: new WeakMap(),
    };
    byOmit.set(omitKey, entry);
    return entry;
  };

  // Within one room, `compare`'s T rule (`a.under === b.room && !b.under`) can only fire for a wall teeing into its own
  // room; but once one does, every other tee in the room matters too (`!b.under`), so all of them are marked.
  const getIntraEdges = (item: CanonicalRoom): number[] => {
    if (!item.hasSelfTee) return item.entry.intraEdges;
    let cached = item.entry.intraByTee.get(item.teeKey);
    if (cached) return cached;
    cached = sweepIntraEdges(withTees(item.entry.statics, item.tees), item.entry.byLeft);
    item.entry.intraByTee.set(item.teeKey, cached);
    return cached;
  };

  const getPairEntry = (a: CanonicalRoom, b: CanonicalRoom): PairEntry => {
    const pairKey = `${a.teeKey}|${b.teeKey}`;
    let byTee = a.entry.pairs.get(b.entry);
    if (!byTee) a.entry.pairs.set(b.entry, (byTee = new Map()));
    let pair = byTee.get(pairKey);
    if (pair) return pair;

    stats.pairsLinked++;
    // Copies, so the cached sprites never carry one set's T marks (`under`) or a scene index into another set.
    // Room a stands in as scene 0 and b as scene 1; which is really drawn first at a tie is left to `materialize`.
    const sa = a.entry.statics.map((s, i) => ({ ...s, scene: 0, under: a.tees.get(i) }));
    const sb = b.entry.statics.map((s, i) => ({ ...s, scene: 1, under: b.tees.get(i) }));

    const aBeforeB: number[] = [];
    const bBeforeA: number[] = [];
    const tieEdges: number[] = [];
    let qStart = 0;
    const byLeftA = a.entry.byLeft, byLeftB = b.entry.byLeft;
    const maxWidthB = b.entry.maxWidth;
    for (let p = 0; p < byLeftA.length; p++) {
      const ia = byLeftA[p]!;
      const spriteA = sa[ia]!;
      const minBLeft = spriteA.left - maxWidthB;
      while (qStart < byLeftB.length && sb[byLeftB[qStart]!]!.left <= minBLeft) qStart++;
      const maxBLeft = spriteA.left + spriteA.width;
      for (let q = qStart; q < byLeftB.length; q++) {
        const ib = byLeftB[q]!;
        const spriteB = sb[ib]!;
        if (spriteB.left >= maxBLeft) break;
        if (spriteA.left >= spriteB.left + spriteB.width || spriteA.top >= spriteB.top + spriteB.height || spriteB.top >= spriteA.top + spriteA.height) continue;
        // Always a against b, where `link` takes the further-left sprite first: this relies on `compare` being
        // antisymmetric (compare(a, b) === -compare(b, a)). The equality test against `prepareScene` checks it on the map.
        const c01 = compare(spriteA, spriteB);
        if (c01 === 0) continue;
        if (preSceneOrder(spriteA, spriteB) === 0) {
          // Tied on everything before `scene` in `baseOrder`: if swapping the two scenes flips the answer, `scene`
          // decided it (across rooms `compare` reads `scene` only through `baseOrder`), so the order depends on
          // which room is listed first in the scene, and `materialize` settles it per call.
          spriteA.scene = 1;
          spriteB.scene = 0;
          const c10 = compare(spriteA, spriteB);
          spriteA.scene = 0;
          spriteB.scene = 1;
          if (c01 === -c10) {
            tieEdges.push(ia, ib);
            continue;
          }
        }
        if (c01 < 0) aBeforeB.push(ia, ib);
        else bBeforeA.push(ib, ia);
      }
    }

    pair = { aBeforeB, bBeforeA, tieEdges };
    byTee.set(pairKey, pair);
    return pair;
  };

  const buildSetEntry = (items: readonly CanonicalRoom[]): SetEntry => {
    // Merge each room's already-sorted statics into ship order, tracking each room's local -> global index.
    const perRoom = items.map((item, roomIdx) =>
      item.entry.statics.map((s, localIdx) => {
        const under = item.tees.get(localIdx);
        return { sprite: under ? { ...s, under } : s, roomIdx, localIdx };
      }),
    );
    const merged = mergeSorted(perRoom, (x, y) => preSceneOrder(x.sprite, y.sprite));
    const staticsShip = new Array<PlacedSprite & Sortable>(merged.length);
    const globalIdx = items.map((item) => new Int32Array(item.entry.statics.length));
    for (let k = 0; k < merged.length; k++) {
      const m = merged[k]!;
      staticsShip[k] = m.sprite;
      globalIdx[m.roomIdx]![m.localIdx] = k;
    }

    // Contiguous runs sharing `(pass, depth, prio, screenX, stage)` across 2+ rooms are the only places `scene` can reorder `statics`.
    const tieGroups: { start: number; len: number }[] = [];
    for (let i = 0; i < staticsShip.length; ) {
      let j = i + 1;
      let multiRoom = false;
      const first = staticsShip[i]!;
      while (j < staticsShip.length && preSceneOrder(first, staticsShip[j]!) === 0) {
        if (staticsShip[j]!.room !== first.room) multiRoom = true;
        j++;
      }
      if (multiRoom) tieGroups.push({ start: i, len: j - i });
      i = j;
    }

    const fixedList: number[] = [];
    const tieEdges: [number, number][] = [];
    for (let c = 0; c < items.length; c++) {
      const g = globalIdx[c]!;
      const intra = getIntraEdges(items[c]!);
      for (let k = 0; k < intra.length; k++) fixedList.push(g[intra[k]!]!);
    }
    for (let c1 = 0; c1 < items.length; c1++) {
      const a = items[c1]!;
      const g1 = globalIdx[c1]!;
      for (let c2 = c1 + 1; c2 < items.length; c2++) {
        const b = items[c2]!;
        if (
          a.entry.maxRight <= b.entry.minLeft ||
          b.entry.maxRight <= a.entry.minLeft ||
          a.entry.maxBottom <= b.entry.minTop ||
          b.entry.maxBottom <= a.entry.minTop
        ) continue;
        const pair = getPairEntry(a, b);
        const g2 = globalIdx[c2]!;
        for (let k = 0; k < pair.aBeforeB.length; k += 2) {
          fixedList.push(g1[pair.aBeforeB[k]!]!, g2[pair.aBeforeB[k + 1]!]!);
        }
        for (let k = 0; k < pair.bBeforeA.length; k += 2) {
          fixedList.push(g2[pair.bBeforeA[k]!]!, g1[pair.bBeforeA[k + 1]!]!);
        }
        for (let k = 0; k < pair.tieEdges.length; k += 2) {
          tieEdges.push([g1[pair.tieEdges[k]!]!, g2[pair.tieEdges[k + 1]!]!]);
        }
      }
    }

    const byLeftLists = items.map((item, c) => {
      const g = globalIdx[c]!;
      return item.entry.byLeft.map((local) => g[local]!);
    });
    const byLeftMerged = mergeSorted(byLeftLists, (i, j) => staticsShip[i]!.left - staticsShip[j]!.left || i - j);
    const maxWidth = items.reduce((m, item) => Math.max(m, item.entry.maxWidth), 0);

    return {
      items,
      staticsShip,
      tieGroups,
      fixedEdges: Int32Array.from(fixedList),
      tieEdges,
      byLeftShip: Int32Array.from(byLeftMerged),
      maxWidth,
    };
  };

  const materialize = (set: SetEntry, rooms: SceneRooms): PreparedScene => {
    const origin = rooms[0]!.room.at!;
    const ox = origin.x, oy = origin.y, od = ox + oy;
    const pxOff = gridToPx(ox, oy);
    const sceneOf = new Map(rooms.map((r, i) => [r.room.id, i]));
    const currentRoomId = rooms[0]!.room.id;

    const n = set.staticsShip.length;
    let oldToNew: Int32Array | undefined;
    let newToOld: Int32Array | undefined;
    for (const { start, len } of set.tieGroups) {
      const idxs = new Array<number>(len);
      for (let k = 0; k < len; k++) idxs[k] = start + k;
      idxs.sort((ia, ib) => {
        const a = set.staticsShip[ia]!, b = set.staticsShip[ib]!;
        return (
          sceneOf.get(b.room)! - sceneOf.get(a.room)! ||
          (a.pass === PASS.entity ? a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0 : 0) ||
          ia - ib
        );
      });
      for (let k = 0; k < len; k++) {
        const oldIdx = idxs[k]!;
        const newIdx = start + k;
        if (oldIdx !== newIdx) {
          if (!oldToNew) {
            oldToNew = new Int32Array(n);
            newToOld = new Int32Array(n);
            for (let i = 0; i < n; i++) oldToNew[i] = newToOld[i] = i;
          }
          oldToNew[oldIdx] = newIdx;
          newToOld![newIdx] = oldIdx;
        }
      }
    }

    const statics = new Array<PlacedSprite & Sortable>(n);
    for (let k = 0; k < n; k++) {
      const srcIdx = newToOld ? newToOld[k]! : k;
      const s = set.staticsShip[srcIdx]!;
      const scene = sceneOf.get(s.room)!;
      const key = s.room === currentRoomId ? s.key : `${s.room}/${s.key}`;
      // Everything but the position fields carries over as it is (a new field on `PlacedSprite` or `Sortable` too).
      statics[k] = {
        ...s,
        key,
        cell: { x: s.cell.x - ox, y: s.cell.y - oy },
        left: s.left - pxOff.x,
        top: s.top - pxOff.y,
        depth: s.depth - od,
        screenX: s.screenX - pxOff.x,
        scene,
        box: { x0: s.box.x0 - ox, x1: s.box.x1 - ox, y0: s.box.y0 - oy, y1: s.box.y1 - oy },
      };
    }

    const fixedLen = set.fixedEdges.length;
    const edges = new Int32Array(fixedLen + set.tieEdges.length * 2);
    if (oldToNew) {
      const src = set.fixedEdges;
      for (let k = 0; k < fixedLen; k++) edges[k] = oldToNew[src[k]!]!;
    } else {
      edges.set(set.fixedEdges);
    }
    let ePos = fixedLen;
    for (let k = 0; k < set.tieEdges.length; k++) {
      const [i, j] = set.tieEdges[k]!;
      const ni = oldToNew ? oldToNew[i]! : i;
      const nj = oldToNew ? oldToNew[j]! : j;
      if (statics[ni]!.scene > statics[nj]!.scene) {
        edges[ePos++] = ni;
        edges[ePos++] = nj;
      } else {
        edges[ePos++] = nj;
        edges[ePos++] = ni;
      }
    }

    const byLeft = new Int32Array(set.byLeftShip.length);
    if (oldToNew) {
      const src = set.byLeftShip;
      for (let k = 0; k < src.length; k++) byLeft[k] = oldToNew[src[k]!]!;
    } else {
      byLeft.set(set.byLeftShip);
    }

    return { layout, rooms, statics, edges, byLeft, maxWidth: set.maxWidth };
  };

  const sameRooms = (a: SetEntry, sortedEntries: readonly RoomEntry[]) =>
    a.items.length === sortedEntries.length && a.items.every((item, i) => item.entry === sortedEntries[i]);

  return {
    layout,
    stats,
    walkableCells(room: RoomLayout) {
      let cached = walkableCache.get(room);
      if (!cached) {
        cached = walkableCells(layout, room);
        walkableCache.set(room, cached);
      }
      return cached;
    },
    openCells(room: RoomLayout) {
      let cached = openCache.get(room);
      if (!cached) openCache.set(room, (cached = openFloor(this.walkableCells(room), chairCells(layout, room))));
      return cached;
    },
    prepare(rooms: SceneRooms): PreparedScene {
      const origin = rooms[0]?.room.at;
      if (!origin || rooms.some((r) => !r.room.at || r.dx !== r.room.at.x - origin.x || r.dy !== r.room.at.y - origin.y)) {
        return prepareScene(layout, rooms);
      }
      const drawn = new Set(rooms.map((r) => r.room.id));
      const entries = rooms.map((r) => getRoomEntry(r.room, drawn));
      const sortedEntries = entries.slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

      const hitIdx = recentSets.findIndex((s) => sameRooms(s, sortedEntries));
      if (hitIdx >= 0) {
        stats.setReused++;
        const setEntry = recentSets[hitIdx]!;
        if (hitIdx > 0) {
          recentSets.splice(hitIdx, 1);
          recentSets.unshift(setEntry);
        }
        return materialize(setEntry, rooms);
      }

      const runs = new Map<string, string>();
      for (let r = entries.length - 1; r >= 0; r--) {
        const entry = entries[r]!;
        for (const w of entry.walls) {
          for (const run of w.runs) runs.set(`${run.axis}${run.x},${run.y}`, entry.id);
        }
      }

      const canonical: CanonicalRoom[] = sortedEntries.map((entry) => {
        const tees = new Map<number, string>();
        let teeKey = "";
        let hasSelfTee = false;
        for (const w of entry.walls) {
          if (w.kind !== "wall") continue;
          const run = WALL_RUNS[w.slice];
          if (run !== "x" && run !== "y") continue;
          const other = run === "x" ? "y" : "x";
          const over = runs.get(`${other}${w.x},${w.y}`);
          if (!over) continue;
          const carriesOn = (axis: "x" | "y") => runs.has(axis === "x" ? `x${w.x + 1},${w.y}` : `y${w.x},${w.y + 1}`);
          if (!carriesOn(run) && carriesOn(other)) {
            tees.set(w.idx, over);
            const part = `${w.idx}=${over}`;
            teeKey = teeKey ? `${teeKey},${part}` : part;
            if (over === entry.id) hasSelfTee = true;
          }
        }
        return { entry, tees, teeKey, hasSelfTee };
      });

      const setEntry = buildSetEntry(canonical);
      recentSets.unshift(setEntry);
      if (recentSets.length > MAX_RECENT_SETS) recentSets.pop();
      return materialize(setEntry, rooms);
    },
  };
}

