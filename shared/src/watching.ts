// Watchman (#713; owner, 2026-12-25): watching one room with a camera from another. A living player with the `watchman`
// skill, in a room with a working installed camera, watches one other room that has one (actions/watch.ts). They see and
// hear it as a Tracker standing there would, and post in its chat as "the camera" (`ChatMessage.viaCamera`), while their
// character stays put. In a room with a working camera they see that room as a Tracker too, watching or not
// (`tracksOwnRoom`). Nobody else can tell: no log line, status or sprite change, in any other seat's view.
//
// Always read who watches what with `watchedRoom`, which checks everything again, never `PlayerState.watching` alone:
// that field can be out of date until `settleWatching` runs, at the end of every input (replay.ts `applyInput`).

import { hasCamera } from "./equipment.ts";
import { hasSkill } from "./skills.ts";
import { isComatose } from "./statuses.ts";
import type { GameState, PlayerState, RoomId } from "./types.ts";

/**
 * The room `p` is watching through its camera now, if they still may: alive, conscious, a Watchman, still in the room
 * they started from, and both cameras installed and working.
 */
export function watchedRoom(state: Readonly<GameState>, p: Readonly<PlayerState>): RoomId | undefined {
  const { watching } = p;
  if (!watching || state.phase !== "playing" || !p.alive || isComatose(p) || !hasSkill(p, "watchman")) return undefined;
  if (p.room !== watching.from || watching.room === p.room) return undefined;
  return hasCamera(state, p.room) && hasCamera(state, watching.room) ? watching.room : undefined;
}

/**
 * Whether `p` sees the room they stand in as a Tracker does: with the Tracker skill (`hunt`), or as a Watchman where the
 * camera works (owner, 2026-12-26). The camera counts only for the living and conscious, so a dead Watchman can't tell
 * from their old log what became of it.
 */
export function tracksOwnRoom(state: Readonly<GameState>, p: Readonly<PlayerState>): boolean {
  return hasSkill(p, "hunt") || (p.alive && !isComatose(p) && hasSkill(p, "watchman") && hasCamera(state, p.room));
}

/** A room someone sees and hears now (`perceivedRooms`). */
export interface PerceivedRoom {
  room: RoomId;
  /** Seen as a Tracker sees it: the longer log window, move directions and who stands at which door. */
  tracker: boolean;
  /** Watched through its camera rather than stood in. */
  viaCamera: boolean;
}

/**
 * The rooms `p` sees and hears: the one their body is in, first, then the one they watch through a camera. Ask this,
 * not `p.room`, for anything about what reaches someone's eyes and ears (a room's contents, people, log and chat).
 * What they can touch, and what someone without an iTrackie knows of the ship, goes by `p.room`. Says nothing about
 * being dead or comatose: callers handle those.
 */
export function perceivedRooms(state: Readonly<GameState>, p: Readonly<PlayerState>): PerceivedRoom[] {
  const own: PerceivedRoom = { room: p.room, tracker: tracksOwnRoom(state, p), viaCamera: false };
  const watched = watchedRoom(state, p);
  return watched === undefined ? [own] : [own, { room: watched, tracker: true, viaCamera: true }];
}

/** Whether `p` sees and hears `room` now (`perceivedRooms`). */
export const perceives = (state: Readonly<GameState>, p: Readonly<PlayerState>, room: RoomId): boolean => p.room === room || watchedRoom(state, p) === room;

/**
 * Ends `p`'s watching, if any: they acted, were attacked or got preoccupied otherwise (preoccupation.ts), died or their body changed hands.
 * Silent, so nobody learns they were watching. Mutates a state the caller already cloned.
 */
export function stopWatching(p: PlayerState): void {
  delete p.watching;
}

/** `state` with every watch that can no longer go on (`watchedRoom`) ended for good, or `state` itself when there is none. */
export function settleWatching(state: GameState): GameState {
  const over = (p: Readonly<PlayerState>): boolean => p.watching !== undefined && watchedRoom(state, p) === undefined;
  if (!state.players.some(over)) return state;
  return {
    ...state,
    players: state.players.map((p) => {
      if (!over(p)) return p;
      const { watching: _watching, ...rest } = p;
      return rest;
    }),
  };
}
