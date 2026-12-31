// Each person, drone and hostile NPC in a room has a cell of its own (#799, #800; bodies hold none, people may stand on them): who stands where when several want one cell, and which free
// cell someone goes to instead of one that is taken. Pure, like placement.ts. The server settles who holds a cell people
// walked to (`cellTaken` in shared); the rest (doors, standing places, people who never moved) is only drawn, so it is
// settled here, from what your view shows.

import { cellKey, nearestFree, sameCell, type Cell } from "@mush2/shared/src/floorGeometry.ts";

export { cellKey, nearestFree, sameCell };
const adjacent = (a: Cell, b: Cell) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

/** The strength of someone's claim to a cell, strongest first. */
export const CLAIM = {
  /** A chair at a terminal, given by the server. */
  chair: 0,
  /** A drone's or hostile NPC's cell, given by the server: people make way for what lies there already. */
  thing: 1,
  /** A cell they walked to, as the server has it. */
  cell: 2,
  /** A standing place at a terminal. */
  stand: 3,
  /** A walk of yours the server hasn't confirmed, or that only you see. */
  mine: 4,
  /** In front of the door they came in by. */
  door: 5,
  /** Never moved: put anywhere. */
  none: 6,
} as const;

export interface Claim {
  id: string;
  want: Cell;
  rank: (typeof CLAIM)[keyof typeof CLAIM];
  /** They sit on the chair at `want`. Nobody else is put on a chair's cell while there is another (#800). */
  sits?: boolean;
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
 * A cell for each claim, no two the same while there is a free one: the strongest claim to a cell gets it, and the
 * others go to the nearest free cells. Someone moved aside earlier (`kept`) stays where they were put while it is free,
 * even once the cell they wanted is free again, so nobody shuffles when a neighbour leaves; but not off a cell the server
 * says they hold. Someone who wants a chair's cell without sitting there is moved aside too. With no free cell, people share.
 */
export function ownCells(claims: readonly Claim[], cells: readonly Cell[], chairs: ReadonlySet<string>, kept: ReadonlyMap<string, Kept> = new Map()): Map<string, Cell> {
  const onChair = (c: Claim) => !c.sits && chairs.has(cellKey(c.want));
  const before = (c: Claim) => {
    const k = c.rank > CLAIM.cell || onChair(c) ? kept.get(c.id) : undefined;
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
    if (held.has(cellKey(c.want)) || onChair(c) || (was && !sameCell(was, c.want))) aside.push(c);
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

/** Where you asked to go: the cells that will do, best first. */
export interface Wish {
  cells: readonly Cell[];
  /** What the free cell should be nearest to, if none of them will; the first of them when left out. */
  around?: Cell;
  /** You'd sit on the first of them. */
  sits?: boolean;
}

/**
 * The cell to walk to for `wish`: the first that is free, or else the free one nearest it; a chair only to sit on, or
 * when no other cell is free (#800). `behind` says where you'd stand steering someone in a wheelchair to a cell: it has to be
 * free too, and off the chairs if it can be. Undefined when everything is taken.
 */
export function pickCell(wish: Wish, cells: readonly Cell[], held: ReadonlySet<string>, chairs: ReadonlySet<string>, behind: (to: Cell) => Cell | undefined = () => undefined): Cell | undefined {
  const [first] = wish.cells;
  if (!first) return undefined;
  const fits = (avoid: ReadonlySet<string>[]) => (c: Cell) => {
    const b = behind(c);
    return !b || !avoid.some((keys) => keys.has(cellKey(b)));
  };
  const clear = fits([held, chairs]);
  const direct = wish.cells.find((c) => !held.has(cellKey(c)) && clear(c) && (!chairs.has(cellKey(c)) || (wish.sits && sameCell(c, first))));
  const around = wish.around ?? first;
  return direct ?? nearestFree(cells, around, held, chairs, clear) ?? nearestFree(cells, around, held, chairs, fits([held]));
}
