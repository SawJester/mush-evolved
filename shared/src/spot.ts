// Where you stand in your room (issues #17 and #21, decided 2026-10-20): a floor cell, or a chair on one, set by the
// free `walk` input, or the door you came in by until you walk off. Mostly cosmetic, but real state: roommates see
// it (`OtherPlayerView.spot`), so it can give away what you walk up to. The client decides which walks to share: floor
// and chair clicks, and walking up to the target of a public action (owner, 2026-10-20). The rules know the
// map's floor (floor.ts) but only check a walk's cell for size; the client stands someone on a cell it can't walk to in the usual spot.
// Pushing a wheelchair (owner, 2026-10-24), your walks steer it: the cell is where the person you push goes, and you
// stand at `behind`, the cell the client puts you in behind them (it draws you following their trail there).
// Opening a terminal's window (`access`) sits you on a free chair at it, or stands you there (#192, owner 2026-11-08):
// an `occupancy` spot, set here so "free" is the server's to say. Closing the window gets you up: the client sends a
// walk, as it does for any walk, and moving rooms does too. Roommates see it as the Focused status.
// Each person has their own cell (#799, owner 2026-12-22): the server refuses a walk to a cell a roommate holds
// (`cellTaken`), and the client then picks another. `walk` itself never refuses one, so older records still replay.
// Bodies, support drones and hostile NPCs have cells too (#800, owner 2026-12-25), kept as their `spot` (`settleSpots`),
// and nobody and nothing is put on a chair's cell but to sit, unless only chairs are free. A body lies on two cells, off
// chairs, furniture and other bodies, but holds neither: anyone may stand on it (owner, 2026-12-31).

import { leaveAccommodation } from "./accommodation.ts";
import type { ActionDef } from "./actions.ts";
import { getUp } from "./bed.ts";
import { freeCellNear, liesOnFloor, lyingCellNear, openCell, roomFloor, standingPlaces, terminalChairs, terminalStand } from "./floor.ts";
import { cellKey, headCell, sameCell, walkPath, type Cell } from "./floorGeometry.ts";
import type { HostileState } from "./hostiles/hostile.ts";
import { CORPSE_ITEM, SUPPORT_DRONE_ITEM } from "./itemIds.ts";
import { isComatose, removeStatus } from "./statuses.ts";
import { closeSessions } from "./projectRelay.ts";
import { independentMeet } from "./modifiers/skills/unconcerned.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import type { Action, FloorSpot, GameState, ItemState, PlayerId, PlayerState, RoomId, Spot, SpotFacing } from "./types.ts";
import { recordMushEntry } from "./mushLedger.ts";

/** How far from the room's origin a cell may be, either way. Rooms are a few dozen cells across. */
export const MAX_SPOT_CELL = 500;

/** A whole cell no further from the origin than `MAX_SPOT_CELL`. */
export const isSpotCell = (x: unknown, y: unknown): boolean => [x, y].every((n) => Number.isInteger(n) && Math.abs(n as number) <= MAX_SPOT_CELL);

export const SPOT_FACINGS: readonly SpotFacing[] = ["+x", "-x", "+y", "-y"];

/** One of `SPOT_FACINGS`. */
export const isSpotFacing = (f: unknown): f is SpotFacing => SPOT_FACINGS.includes(f as SpotFacing);

/** Whether `p` can walk around their room at all: not dead, comatose, in bed or pushed in a wheelchair. */
const canWalk = (state: GameState, p: PlayerState): boolean =>
  // In bed or pushed in a wheelchair, you can't wander off (as the client already stops you).
  p.alive && !isComatose(p) && state.phase === "playing" && p.lyingIn === undefined && p.pushedBy === undefined;

/** The cell someone's spot puts them on, as far as the rules can say: none for a door, nor for a chair or place the map lacks. */
function cellOf(state: Readonly<GameState>, room: RoomId, spot: Spot | undefined): Cell | undefined {
  if (spot?.kind === "cell") return { x: spot.x, y: spot.y };
  if (spot?.kind !== "occupancy") return undefined;
  return spot.chair !== undefined ? terminalChairs(room, spot.equipment)[spot.chair] : terminalStand(state, room, spot.equipment, spot.stand ?? 0);
}

/** The room whose floor an item lies on with a cell of its own: a body's or a support drone's, unless someone hid it. */
const floorRoom = (item: Readonly<ItemState>): RoomId | undefined =>
  item.at.kind === "room" && item.hiddenBy === undefined && (item.type === CORPSE_ITEM || item.type === SUPPORT_DRONE_ITEM) ? item.at.id : undefined;

/** The cell a body, drone or hostile NPC has in `room`; none if its `spot` is from another room. */
function thingCell(thing: { spot?: FloorSpot }, room: RoomId): (Cell & Pick<FloorSpot, "head">) | undefined {
  if (thing.spot?.room !== room) return undefined;
  const { x, y, head } = thing.spot;
  return { x, y, ...(head && { head }) };
}

/** The cell to show for an item on a floor (`ItemView.cell`), if it has one of its own. */
export function itemCell(item: Readonly<ItemState>): ReturnType<typeof thingCell> {
  const room = floorRoom(item);
  return room === undefined ? undefined : thingCell(item, room);
}

/** The cell to show for a hostile NPC (`HostileView.cell`). */
export const hostileCell = (h: Readonly<HostileState>): Cell | undefined => thingCell(h, h.room);

/**
 * The cells held in `room` by the living, drones and hostile NPCs, leaving out the people `but`. Only cells
 * everyone in the room can see held count: never those of someone standing at the door they came in by, which only a
 * Tracker may know (`Sight.doorSpots`), nor of anything hidden, so nothing worked out from these gives either away.
 */
function heldCells(state: Readonly<GameState>, room: RoomId, but: (p: Readonly<PlayerState>) => boolean = () => false): Cell[] {
  return [
    ...state.players.filter((o) => o.alive && o.room === room && o.lyingIn === undefined && !but(o)).map((o) => cellOf(state, room, o.spot)),
    ...state.items.filter((i) => i.type !== CORPSE_ITEM && floorRoom(i) === room).map(itemCell),
    ...state.hostiles.filter((h) => h.room === room).map(hostileCell),
  ].filter((c) => c !== undefined);
}

/** The cells the bodies on `room`'s floor lie on, two each. */
function bodyCells(state: Readonly<GameState>, room: RoomId): Cell[] {
  const bodies = state.items.filter((i) => i.type === CORPSE_ITEM && floorRoom(i) === room);
  return bodies.flatMap((body) => {
    const feet = itemCell(body);
    if (!feet) return [];
    return feet.head ? [feet, headCell(feet, feet.head)] : [feet];
  });
}

/**
 * Whether someone or something in the room holds the cell `playerId` asks to walk to (#799, #800), or, pushing a
 * wheelchair, the one they'd stand in behind it. The server asks this before applying a `walk`, so the first to have a
 * cell keeps it; it is not part of `walk`, since games recorded before it hold walks it would refuse. Always false for
 * someone who can't walk, so the dead can't probe for people.
 */
export function cellTaken(state: GameState, playerId: PlayerId, to: { x: number; y: number; behind?: { x: number; y: number } }): boolean {
  const p = findPlayer(state, playerId);
  if (!p || !canWalk(state, p)) return false;
  const held = heldCells(state, p.room, (o) => o.id === p.id || o.pushedBy === p.id);
  return (to.behind ? [to, to.behind] : [to]).some((c) => held.some((h) => sameCell(c, h)));
}

/**
 * Where the body of someone dying now lies: with its feet on the cell they had, or the nearest place it fits to that, their chair or the floor beside their bed.
 * Undefined when their roommates couldn't tell where they stood (at a door, or never moved): `settleSpots` then puts it
 * in the open.
 * Call it once they no longer count as alive.
 */
export function bodySpot(state: Readonly<GameState>, p: Readonly<PlayerState>): FloorSpot | undefined {
  const at = shownCell(state, p);
  const lies = at && lyingCellNear(state, p.room, at, bodyCells(state, p.room));
  return lies && { room: p.room, ...lies };
}

/** The cell the room sees `p` on, or the floor beside the bed they are in. Undefined at a door, which only a Tracker sees, or if they never moved. */
const shownCell = (state: Readonly<GameState>, p: Readonly<PlayerState>): Cell | undefined =>
  p.lyingIn !== undefined ? standingPlaces(state, p.room, p.lyingIn)[0] : cellOf(state, p.room, p.spot);

/**
 * Lays `item`, which `p` just dropped in their room, next to where the room sees them, if it is a body (owner,
 * 2026-12-31). Where the room can't tell (`shownCell`), `settleSpots` puts it in the open, so it doesn't give away the
 * door they came in by. Mutates a cloned state.
 */
export function layDropped(state: Readonly<GameState>, p: Readonly<PlayerState>, item: ItemState): void {
  if (item.type !== CORPSE_ITEM) return;
  // Dropping gets them up from a chair (`standUp`), so it goes beside where they step to.
  const at = offChair(state, p) ?? shownCell(state, p);
  const lies = at && lyingCellNear(state, p.room, at, [at, ...bodyCells(state, p.room)]);
  if (lies) item.spot = { room: p.room, ...lies };
}

/**
 * Gives every body, drone and hostile NPC on a floor a cell of its own (#800), and forgets the cell of any that left
 * its room. Runs after every input (replay.ts), so nothing that moves or drops one has to think of it; one that has a
 * cell keeps it, or gets the nearest free one if something was built on it. A body gets two (`lyingCellNear`). No randomness, and nothing else reads these cells, so games recorded before this replay as they did.
 * A new one goes in the open part of the room, wherever it came in from.
 */
export function settleSpots(state: GameState): GameState {
  const settled = (thing: FloorThing, room: RoomId | undefined): boolean => {
    const floor = room === undefined ? undefined : roomFloor(state, room);
    if (!floor) return thing.spot === undefined;
    const cell = thingCell(thing, room!);
    if (!cell) return false;
    if (!isBody(thing)) return floor.has(cell);
    return cell.head !== undefined && liesOnFloor(floor, { ...cell, head: cell.head });
  };
  if (state.items.every((i) => settled(i, floorRoom(i))) && state.hostiles.every((h) => settled(h, h.room))) return state;
  const next: GameState = { ...state, items: [...state.items], hostiles: [...state.hostiles] };
  const settle = <T extends FloorThing>(list: T[], roomOf: (t: T) => RoomId | undefined) => {
    for (const [i, thing] of list.entries()) {
      const room = roomOf(thing);
      if (settled(thing, room)) continue;
      const { spot: _, ...rest } = thing;
      list[i] = rest as T;
      const cell = room === undefined ? undefined : newCell(next, room, thing);
      if (cell) list[i] = { ...(rest as T), spot: { room: room!, ...cell } };
    }
  };
  settle(next.items, floorRoom);
  settle(next.hostiles, (h) => h.room);
  return next;
}

/** A body, drone or hostile NPC (or any other item, which gets no cell). */
type FloorThing = { type?: string; spot?: FloorSpot };
const isBody = (thing: FloorThing): boolean => thing.type === CORPSE_ITEM;

/** A cell in `room` for `thing`, which `state` has without one: near the one it had there, or else in the open. */
function newCell(state: GameState, room: RoomId, thing: FloorThing): Omit<FloorSpot, "room"> | undefined {
  const had = thingCell(thing, room);
  const held = heldCells(state, room);
  const people = state.players.filter((p) => p.alive && p.room === room).length;
  if (!isBody(thing)) return (had && freeCellNear(state, room, had, held)) ?? openCell(state, room, held, people);
  const bodies = bodyCells(state, room);
  const near = had ?? openCell(state, room, [...held, ...bodies], people);
  return near && lyingCellNear(state, room, near, bodies);
}

/**
 * Walk to a cell of your room, sitting down there if `sitting` (a chair), ending turned `facing` (the client's last step
 * of the walk; cosmetic, kept so a reload draws you turned the same way). Free, and not an action: nothing queues or
 * waits. While you push someone's wheelchair, they go to the cell instead, and you to `behind` (if given), both turned
 * `facing`; nobody sits.
 */
export function walk(state: GameState, playerId: PlayerId, x: number, y: number, sitting: boolean, behind?: { x: number; y: number }, facing?: SpotFacing): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p) return fail("unknown_player");
  if (!canWalk(state, p)) return fail("cant_walk");
  if (!isSpotCell(x, y) || (behind && !isSpotCell(behind.x, behind.y)) || (facing !== undefined && !isSpotFacing(facing))) return fail("cant_walk");
  const next = cloneState(state);
  const me = findPlayer(next, playerId)!;
  const pushed = next.players.find((o) => o.pushedBy === me.id);
  if (pushed) {
    pushed.spot = { kind: "cell", x, y, ...(facing && { facing }) };
    if (behind) me.spot = { kind: "cell", x: behind.x, y: behind.y, ...(facing && { facing }) };
  } else me.spot = { kind: "cell", x, y, ...(sitting && { sitting: true }), ...(facing && { facing }) };
  return { ok: true, state: next };
}

/**
 * Sending a public action gets you up from a chair (owner, 2026-10-20). Other actions leave you seated as your roommates
 * see it, since standing up would tell them you just did something they can't otherwise see; your own screen stands
 * you up for any action. You step to the nearest free floor cell (owner, 2026-12-25, #800); with only chairs free, you
 * stand on yours. Mutates a cloned state.
 */
export function standUp(state: Readonly<GameState>, p: PlayerState, action: Pick<ActionDef<Action>, "visibility">): void {
  if (action.visibility !== "public" || p.spot?.kind !== "cell" || !p.spot.sitting) return;
  const to = offChair(state, p);
  delete p.spot.sitting;
  Object.assign(p.spot, to);
}

/** The free cell `p` steps to on getting up from the chair they sit on; undefined when they sit on none, or nothing is free. */
function offChair(state: Readonly<GameState>, p: Readonly<PlayerState>): Cell | undefined {
  if (p.spot?.kind !== "cell" || !p.spot.sitting) return undefined;
  if (!roomFloor(state, p.room)?.chairs.has(cellKey(p.spot))) return undefined;
  return freeCellNear(state, p.room, p.spot, heldCells(state, p.room, (o) => o.id === p.id));
}

/**
 * Moves `p` into `room` and clears room-local state (bed, accommodation offers, guarding, hacked terminals, boarded
 * Icarus), stamping `enteredRoomAt` from `state.now`, and ends the project relay sessions `p` was the last to hold. Both `arrive` (door moves) and `board` (non-door moves) go
 * through this.
 */
export function setRoom(state: GameState, p: PlayerState, room: RoomId): void {
  getUp(p);
  leaveAccommodation(state, p);
  // Independent: anyone who shared the room being left, or shares the one entered, has met someone this cycle.
  independentMeet(state, p.room);
  p.room = room;
  closeSessions(state); // the last holder leaving ends a project's relay session
  independentMeet(state, room);
  p.enteredRoomAt = state.now;
  removeStatus(p, "guardian"); // changing room ends guarding (guard.ts)
  delete p.hackedEquipment;
  delete p.boardedIcarus; // leaving the Icarus Bay gets you off the docked Icarus (#469)
  delete p.keepsCritical;
}

/** You came into `to` through the door from `from`: you stand in front of it until you walk off. Mutates a cloned state. */
export function arrive(state: GameState, p: PlayerState, to: RoomId, from: RoomId): void {
  setRoom(state, p, to);
  if (p.role === "mush") recordMushEntry(state, to);
  p.spot = { kind: "door", door: from } satisfies Spot;
  p.enteredFrom = from;
}

/**
 * Sit at the terminal `equipment` in your room (its window opened): on the first of its chairs nobody and nothing else
 * in the room is on, or standing at it if they're all taken or it has none: at the first of its standing places that is
 * free, so several people at one terminal (NERON's core) each get their own. With none free, they share.
 * Staying where you are if you're already at it. Not while you can't walk (in bed, in or pushing a wheelchair). Mutates a cloned state.
 */
export function occupy(state: GameState, p: PlayerState, equipment: string): void {
  if (!p.alive || p.lyingIn !== undefined || p.pushedBy !== undefined) return;
  if (state.players.some((o) => o.pushedBy === p.id)) return;
  if (p.spot?.kind === "occupancy" && p.spot.equipment === equipment) return;
  const held = heldCells(state, p.room, (o) => o.id === p.id);
  const free = (cell: Cell) => !held.some((h) => sameCell(cell, h));
  const chair = terminalChairs(p.room, equipment).findIndex(free);
  if (chair >= 0) {
    p.spot = { kind: "occupancy", equipment, chair };
    return;
  }
  // Standing: the first free place at it (the client draws place n on the terminal's nth standing cell).
  let stand = standingPlaces(state, p.room, equipment).findIndex(free);
  if (stand < 0) {
    // All taken: the first number nobody else at it has, which shares a place in turn.
    const others = state.players.filter((o) => o.id !== p.id && o.alive && o.room === p.room);
    const standing = new Set(others.flatMap(({ spot }) => (spot?.kind === "occupancy" && spot.equipment === equipment && spot.chair === undefined ? [spot.stand ?? 0] : [])));
    stand = 0;
    while (standing.has(stand)) stand++;
  }
  p.spot = { kind: "occupancy", equipment, ...(stand > 0 && { stand }) };
}

/**
 * Something other than closing its window takes you away from a terminal (preoccupation.ts, or losing its use): you end
 * up as if you had closed it, which is a `walk` the client sends (IsoRoom.tsx). From a chair, on the terminal's first
 * free standing place, or the free floor nearest it, turned the way you'd have come; standing, where you are, with no
 * facing (the rules don't know it, so the client leaves it out too). Roommates see the spot, and one that looked
 * different would tell them the server moved you, as when you start watching a camera. No spot if the map can't say where that is. The client closes the window. Mutates a cloned state.
 */
export function leaveTerminal(state: Readonly<GameState>, p: PlayerState): void {
  if (p.spot?.kind !== "occupancy") return;
  const { equipment, chair } = p.spot;
  const at = cellOf(state, p.room, p.spot);
  delete p.spot;
  const floor = roomFloor(state, p.room);
  if (!at || !floor) return;
  const held = heldCells(state, p.room, (o) => o.id === p.id);
  const places = chair === undefined ? [at] : standingPlaces(state, p.room, equipment);
  const cell = places.find((c) => !held.some((h) => sameCell(c, h))) ?? freeCellNear(state, p.room, places[0] ?? at, held);
  if (!cell) return;
  if (chair === undefined) {
    p.spot = { kind: "cell", x: cell.x, y: cell.y };
    return;
  }
  const [from, to] = walkPath(floor.cells, at, cell)?.slice(-2) ?? [];
  const facing: SpotFacing = !from || !to ? "+x" : to.x > from.x ? "+x" : to.x < from.x ? "-x" : to.y > from.y ? "+y" : "-y";
  p.spot = { kind: "cell", x: cell.x, y: cell.y, facing };
}

/** Lying down gives up the cell or terminal you had (#800): someone else can take it, so you don't get it back by getting up. Mutates a cloned state. */
export function leaveCell(p: PlayerState): void {
  if (p.spot?.kind !== "door") delete p.spot;
}
