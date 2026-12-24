// Each person in a room has a cell of their own (#799): who stands where when several want one cell, and which free
// cell someone goes to instead of one that is taken. Pure, like placement.ts. The server settles who holds a cell people
// walked to (`cellTaken` in shared); the rest (doors, standing places, people who never moved) is only drawn, so it is
// settled here, from what your view shows.

import { offFloorStep } from "./placement.ts";

type Cell = { x: number; y: number };

export const cellKey = (c: Cell) => `${c.x},${c.y}`;
export const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const adjacent = (a: Cell, b: Cell) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

/** The strength of someone's claim to a cell, strongest first. */
export const CLAIM = {
  /** A chair at a terminal, given by the server. */
  chair: 0,
  /** A cell they walked to, as the server has it. */
  cell: 1,
  /** A standing place at a terminal. */
  stand: 2,
  /** A walk of yours the server hasn't confirmed, or that only you see. */
  mine: 3,
  /** In front of the door they came in by. */
  door: 4,
  /** Never moved: put anywhere. */
  none: 5,
} as const;

export interface Claim {
  id: string;
  want: Cell;
  rank: (typeof CLAIM)[keyof typeof CLAIM];
  /** This is you: at a door, those who were there before you go first. */
  you?: boolean;
  /** Who they walk behind (party.ts): they stand next to them. */
  follows?: string | undefined;
  /** Someone walks behind them: at a door they came in by together, they go on past it and the follower stops there. */
  leads?: boolean;
}

/** The cells (as keys) of everyone in `standing` but `ids`. */
export const heldByOthers = (standing: ReadonlyMap<string, Cell>, ...ids: (string | undefined)[]) => new Set([...standing].filter(([id]) => !ids.includes(id)).map(([, c]) => cellKey(c)));

/** What someone wanted and got at the last placement. */
export interface Kept {
  want: Cell;
  cell: Cell;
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

/**
 * A cell for each claim, no two the same while there is a free one: the strongest claim to a cell gets it, and the
 * others go to the nearest free cells. Someone moved aside earlier (`kept`) stays where they were put while it is free,
 * even once the cell they wanted is free again, so nobody shuffles when a neighbour leaves; but not off a cell the server
 * says they hold. With no free cell, people share.
 */
export function ownCells(claims: readonly Claim[], cells: readonly Cell[], chairs: ReadonlySet<string>, kept: ReadonlyMap<string, Kept> = new Map()): Map<string, Cell> {
  const before = (c: Claim) => {
    const k = c.rank > CLAIM.cell ? kept.get(c.id) : undefined;
    return k && sameCell(k.want, c.want) ? k.cell : undefined;
  };
  // Equal claims: whoever had the cell already, then (at a door) the others before you and a follower before who they follow, then by id, the same on every screen.
  const late = (c: Claim) => (before(c) ? 0 : c.rank !== CLAIM.door ? 1 : c.leads ? 3 : c.you ? 2 : 1);
  const ordered = [...claims].sort((a, b) => a.rank - b.rank || late(a) - late(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const got = new Map<string, Cell>();
  const held = new Set<string>();
  const give = (id: string, cell: Cell) => {
    got.set(id, { x: cell.x, y: cell.y });
    held.add(cellKey(cell));
  };
  const aside: Claim[] = [];
  for (const c of ordered) {
    const was = before(c);
    if (held.has(cellKey(c.want)) || (was && !sameCell(was, c.want))) aside.push(c);
    else give(c.id, c.want);
  }
  for (const c of aside) {
    const was = before(c);
    give(c.id, was && !held.has(cellKey(was)) ? was : (nearestFree(cells, c.want, held, chairs) ?? c.want));
  }
  // A follower stands next to who they follow, wherever that one was put.
  for (const c of ordered) {
    const leader = c.follows === undefined ? undefined : got.get(c.follows);
    if (!leader || adjacent(got.get(c.id)!, leader)) continue;
    const beside = nearestFree(cells, leader, held, chairs);
    if (beside) give(c.id, beside);
  }
  return got;
}
