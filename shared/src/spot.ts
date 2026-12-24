// Where you stand in your room (issues #17 and #21, decided 2026-10-20): a floor cell, or a chair on one, set by the
// free `walk` input, or the door you came in by until you walk off. Mostly cosmetic, but real state: roommates see
// it (`OtherPlayerView.spot`), so it can give away what you walk up to. The client decides which walks to share: floor
// and chair clicks, and walking up to the target of a public action (owner, 2026-10-20). The rules know rooms, not
// cells, so a cell is only checked for size; the client stands someone on a cell it can't walk to in the usual spot.
// Pushing a wheelchair (owner, 2026-10-24), your walks steer it: the cell is where the person you push goes, and you
// stand at `behind`, the cell the client puts you in behind them (it draws you following their trail there).
// Opening a terminal's window (`access`) sits you on a free chair at it, or stands you there (#192, owner 2026-11-08):
// an `occupancy` spot, set here so "free" is the server's to say. Closing the window gets you up: the client sends a
// walk, as it does for any walk, and moving rooms does too. Roommates see it as the Focused status.
// Each person has their own cell (#799, owner 2026-12-22): the server refuses a walk to a cell a roommate holds
// (`cellTaken`), and the client then picks another. `walk` itself never refuses one, so older records still replay.

import { leaveAccommodation } from "./accommodation.ts";
import type { ActionDef } from "./actions.ts";
import { getUp } from "./bed.ts";
import { SHIP_ROOMS } from "./config.ts";
import { isComatose, removeStatus } from "./statuses.ts";
import { closeSessions } from "./projectRelay.ts";
import { independentMeet } from "./modifiers/skills/unconcerned.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import type { Action, GameState, PlayerId, PlayerState, RoomId, Spot, SpotFacing } from "./types.ts";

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
  state.config.sharedSpots && p.alive && !isComatose(p) && state.phase === "playing" && p.lyingIn === undefined && p.pushedBy === undefined;

/**
 * Whether a roommate holds the cell `playerId` asks to walk to (#799), or, pushing a wheelchair, the one they'd stand
 * in behind it. The server asks this before applying a `walk`, so the first to pick a cell keeps it; it is not part of
 * `walk`, since games recorded before it hold walks it would refuse.
 *
 * Only cells the walker can see held count: a cell walked to, or a chair at a terminal. Never someone standing at the
 * door they came in by, which only a Tracker may know (`Sight.doorSpots`), and always false for someone who can't walk,
 * so the dead can't probe for people.
 */
export function cellTaken(state: GameState, playerId: PlayerId, to: { x: number; y: number; behind?: { x: number; y: number } }): boolean {
  const p = findPlayer(state, playerId);
  if (!p || !canWalk(state, p)) return false;
  const wanted = to.behind ? [to, to.behind] : [to];
  return state.players.some((o) => {
    if (o.id === p.id || o.pushedBy === p.id || !o.alive || o.room !== p.room || o.lyingIn !== undefined) return false;
    const held = o.spot?.kind === "cell" ? o.spot : o.spot?.kind === "occupancy" && o.spot.chair !== undefined ? terminalChairs(o.room, o.spot.equipment)[o.spot.chair] : undefined;
    return !!held && wanted.some((c) => c.x === held.x && c.y === held.y);
  });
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
 * you up for any action. Mutates a cloned state.
 */
export function standUp(p: PlayerState, action: Pick<ActionDef<Action>, "visibility">): void {
  if (action.visibility === "public" && p.spot?.kind === "cell") delete p.spot.sitting;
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
  p.spot = { kind: "door", door: from } satisfies Spot;
  p.enteredFrom = from;
}

/** The cells of the chairs at a terminal, from the map (`ShipRoom` equipment's `chairs`); none for most equipment. */
export function terminalChairs(room: RoomId, equipment: string): readonly { x: number; y: number }[] {
  return SHIP_ROOMS.find((r) => r.id === room)?.equipment.find((e) => e.id === equipment)?.chairs ?? [];
}

/**
 * Sit at the terminal `equipment` in your room (its window opened): on the first of its chairs nobody else in the room
 * has, by a terminal or by sitting down on it, or standing at it if they're all taken or it has none: at the first of
 * its standing places nobody else at it has, so several people at one terminal (NERON's core) each get their own.
 * Staying where you are if you're already at it. Not while you can't walk (in bed, in or pushing a wheelchair). Mutates a cloned state.
 */
export function occupy(state: GameState, p: PlayerState, equipment: string): void {
  if (!state.config.sharedSpots || !p.alive || p.lyingIn !== undefined || p.pushedBy !== undefined) return;
  if (state.players.some((o) => o.pushedBy === p.id)) return;
  if (p.spot?.kind === "occupancy" && p.spot.equipment === equipment) return;
  const others = state.players.filter((o) => o.id !== p.id && o.alive && o.room === p.room);
  const taken = (cell: { x: number; y: number }, chair: number) =>
    others.some(({ spot }) =>
      spot?.kind === "occupancy"
        ? spot.equipment === equipment && spot.chair === chair
        : spot?.kind === "cell" && spot.sitting === true && spot.x === cell.x && spot.y === cell.y,
    );
  const chair = terminalChairs(p.room, equipment).findIndex((cell, i) => !taken(cell, i));
  if (chair >= 0) {
    p.spot = { kind: "occupancy", equipment, chair };
    return;
  }
  // Standing: the first place at it nobody else stands at (the client draws place n on the terminal's nth standing cell).
  const standing = new Set(others.flatMap(({ spot }) => (spot?.kind === "occupancy" && spot.equipment === equipment && spot.chair === undefined ? [spot.stand ?? 0] : [])));
  let stand = 0;
  while (standing.has(stand)) stand++;
  p.spot = { kind: "occupancy", equipment, ...(stand > 0 && { stand }) };
}

/** Lying down or a wheelchair push takes you away from a terminal (its window can't stay open): no spot, as before you walked. Mutates a cloned state. */
export function leaveTerminal(p: PlayerState): void {
  if (p.spot?.kind === "occupancy") delete p.spot;
}
