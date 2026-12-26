// Where everyone in the room should be standing or walking: each person's claim to a cell (settled in ownCells.ts), then
// their goal for useWalkers, with the ways in and out through doors. Pure; IsoRoom gives it the view's people and spots,
// your clicks and who just came or went. People who go about together (party.ts) go through doors a cell apart.

import type { RoomId, Spot } from "@mush2/shared";
import type { DoorMove } from "./doorMoves.ts";
import { CLAIM, cellKey, heldByOthers, sameCell, type Claim } from "./ownCells.ts";
import { followerOf, leaderOf } from "./party.ts";
import { offFloorStep, stepsOnto, type DoorStep } from "./placement.ts";
import type { Occupant } from "./scene.ts";
import type { Facing, Goal } from "./useWalkers.ts";

type Cell = { x: number; y: number };
type Person = Pick<Occupant, "id" | "you" | "spot" | "follows">;

/** Someone who just went out of your room: by the door to `to`, or with no door to show, fading out at `cell`. */
export interface Leaver {
  visit: number;
  person: Occupant;
  to?: RoomId;
  cell?: Cell;
}

/** You going through a door: the room on the other side, and who goes with you, if anyone. */
export interface DoorTrip {
  room: RoomId;
  with?: string | undefined;
}

/** The index of the last step in a doorway. */
const lastInDoorway = (steps: readonly DoorStep[]) => steps.reduce((last, s, i) => (s.door ? i : last), -1);

export type DoorWays = ReturnType<typeof doorWays>;

/**
 * The ways through this room's doors, by the room behind them. `passage` is the walk in from there (`doorPassage`), `spot`
 * the cell in front of the door, and `neighbors` the rooms around with their floor.
 */
export function doorWays(
  passage: (room: string) => readonly DoorStep[] | undefined,
  spot: (room: string) => Cell | undefined,
  neighbors: readonly { room: { id: string }; dx: number; dy: number; cells: readonly Cell[] }[],
) {
  /** The way out to `to`, from the cell in front of the door: to the far side, or (`you`) into the doorway, where the view changes rooms. */
  const out = (to: string, you: boolean) => {
    const way = passage(to)?.slice().reverse();
    return way && way.slice(1, you ? lastInDoorway(way) + 1 : undefined);
  };
  /** The way in from `from`, to the cell in front of the door: from the far side, or (`you`) from the doorway you left the last room by, `ahead` steps further on. */
  const into = (from: string, you: boolean, ahead = 0) => {
    const way = passage(from);
    return way && (you ? way.slice(Math.max(0, lastInDoorway(way) + ahead)) : way);
  };
  /** `into` from the far side for someone following another in: from a cell further back, on `from`'s floor. */
  const intoBehind = (from: string) => {
    const way = into(from, false);
    const [a, b] = way ?? [];
    const far = neighbors.find((n) => n.room.id === from);
    if (!way || !a || !b || !far) return way;
    const floor = new Set(far.cells.map((c) => cellKey({ x: c.x + far.dx, y: c.y + far.dy })));
    const back = [{ x: 2 * a.x - b.x, y: 2 * a.y - b.y }, { x: a.x + 1, y: a.y }, { x: a.x - 1, y: a.y }, { x: a.x, y: a.y + 1 }, { x: a.x, y: a.y - 1 }].find((c) => floor.has(cellKey(c)) && !sameCell(c, b));
    return back ? [back, ...way] : way;
  };
  return { spot, out, into, intoBehind };
}

/** Going to `cell`: a seat off the floor (inside a turret, #192) is climbed into from the floor cell nearest it. */
function onto(cells: readonly Cell[], cell: Cell): Goal {
  const step = offFloorStep(cells, cell);
  return step ? { cell: step, then: stepsOnto(step, cell) } : { cell };
}

/** Everyone's claim to a cell of their own (#799): all but those in bed and, on your way out, you. */
export function standingClaims<P extends Person>({ people, inBed, leaving, came, walk, chairs, doors, spotClaim, spread }: {
  people: readonly P[];
  inBed: (id: string) => boolean;
  leaving: DoorTrip | null;
  /** How you came into the room, if you did since the page loaded. */
  came: DoorTrip | null;
  /** Where you clicked, and where you sent whoever you follow (`steer`). */
  walk: { cell: Cell; steer?: Cell; seat?: unknown } | undefined;
  /** The room's chairs' cells, as keys. */
  chairs: ReadonlySet<string>;
  doors: DoorWays;
  /** Where the view's spot puts someone, and how strong that is. */
  spotClaim: (spot: Spot | undefined) => { cell: Cell; rank: Claim["rank"]; sits?: boolean } | undefined;
  /** Where the `i`th person stands with nothing known. */
  spread: (i: number) => Cell | undefined;
}): Claim[] {
  const me = people.find((p) => p.you)?.id;
  const myLeader = leaderOf(people, me)?.id;
  const entry = came ? doors.spot(came.room) : undefined;
  const exits = !!leaving && !!doors.spot(leaving.room);
  return people.flatMap((p, i): Claim[] => {
    if (inBed(p.id) || (p.you && exits)) return [];
    const spot = spotClaim(p.spot);
    const leads = !!followerOf(people, p.id);
    // Where you clicked, and where you sent whoever you follow, count at once, but give way to what the server says
    // others hold. Followed by someone, you go where they send you (your spot), not where you came in.
    // Up from the chair you clicked, you go where the server says you stepped, once it does.
    const steppedOff = !!walk && !walk.seat && chairs.has(cellKey(walk.cell)) && p.spot?.kind === "cell" && !p.spot.sitting;
    const walked = p.you ? ((leads || steppedOff ? spot?.cell : undefined) ?? walk?.cell) : p.id === myLeader ? walk?.steer : undefined;
    // On your own screen any action gets you up, even one that leaves you seated for the others.
    const sits = p.you && walk ? !!walk.seat : !!spot?.sits;
    const claim = (want: Cell, rank: Claim["rank"]): Claim[] => [{ id: p.id, want, rank, sits, you: p.you, follows: p.follows, leads }];
    if (walked && !(spot && sameCell(walked, spot.cell))) return claim(walked, CLAIM.mine);
    if (!walked && p.you && entry) return claim(entry, CLAIM.door);
    if (spot) return claim(spot.cell, spot.rank);
    // Without Tracker the view leaves out others' door spots, but you came in with this one.
    if (entry && p.id === came?.with) return claim(entry, CLAIM.door);
    return claim(spread(i) ?? { x: 0, y: 0 }, CLAIM.none);
  });
}

/** Everyone's goal, by id: those in the room, and those still walking (or fading) out of it. */
export function walkGoals<P extends Person>({ people, cells, beds, standing, leaving, came, seen, doorMoves, walkingOut, doors, facingAt }: {
  people: readonly P[];
  /** The room's floor. */
  cells: readonly Cell[];
  /** Where those in bed lie. */
  beds: ReadonlyMap<string, { cell: Cell }>;
  /** Whose cell is whose (`ownCells`). */
  standing: ReadonlyMap<string, Cell>;
  leaving: DoorTrip | null;
  came: DoorTrip | null;
  /** Who was already in the room with you; undefined as you come in. */
  seen: ReadonlySet<string> | undefined;
  doorMoves: ReadonlyMap<string, DoorMove>;
  walkingOut: readonly Leaver[];
  doors: DoorWays;
  facingAt: (spot: Spot | undefined) => Facing | undefined;
}): Map<string, Goal> {
  const exitCell = leaving ? doors.spot(leaving.room) : undefined;
  const myExit = leaving ? doors.out(leaving.room, true) : undefined;
  const goals = new Map<string, Goal>();
  for (const p of people) {
    const bed = beds.get(p.id)?.cell;
    if (bed) {
      goals.set(p.id, { cell: bed });
      continue;
    }
    // Following someone, they walk behind them rather than to a cell of their own (except out through a door).
    const leader = leaderOf(people, p.id)?.id;
    const behind = leader !== undefined && { behind: leader, ...(!leaving && { taken: heldByOthers(standing, p.id, leader) }) };
    const own = standing.get(p.id) ?? { x: 0, y: 0 };
    const facing = facingAt(p.spot);
    if (p.you) {
      const cell = exitCell ?? own;
      const from = came ? doors.into(came.room, true) : undefined;
      const follows = (!leaving || myExit) && behind;
      goals.set(p.id, { ...(myExit ? { cell, then: myExit } : follows ? { cell } : onto(cells, cell)), ...(from && { from }), ...follows, ...(facing && { facing }) });
      continue;
    }
    // Whoever you follow goes out ahead of you, all the way through, so that you reach the doorway a cell behind them.
    // Whoever follows you just follows you there.
    const out = leaving && p.id === leaving.with && !behind && exitCell ? doors.out(leaving.room, false) : undefined;
    if (out && exitCell) {
      goals.set(p.id, { cell: exitCell, then: out });
      continue;
    }
    // Someone who just came in walks in through the door they came by, behind who they follow; whoever came with you
    // comes in a step ahead of you or behind.
    const door = seen && !seen.has(p.id) ? doorMoves.get(p.id)?.from : undefined;
    const from =
      !seen && came && p.id === came.with
        ? doors.into(came.room, true, behind ? -1 : 1)
        : door && (behind && !seen?.has(behind.behind) ? doors.intoBehind(door) : doors.into(door, false));
    goals.set(p.id, { ...(behind ? { cell: own } : onto(cells, own)), ...(from && { from }), ...behind, ...(facing && { facing }) });
  }
  for (const l of walkingOut) {
    if (!l.to) {
      if (l.cell) goals.set(l.person.id, { cell: l.cell });
      continue;
    }
    const then = doors.out(l.to, false);
    const cell = doors.spot(l.to);
    const leader = walkingOut.find((o) => o.person.id === l.person.follows && o.to === l.to)?.person.id;
    if (then && cell) goals.set(l.person.id, { cell, then, ...(leader !== undefined && { behind: leader }) });
  }
  return goals;
}
