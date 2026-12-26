import { Action, BROKEN, isString, type ActionVisibility } from "./action.ts";
import { CHEAT_ROOM } from "../cheatRoom.ts";
import { CAMERA_EQUIPMENT, hasCamera } from "../equipment.ts";
import { beginPreoccupation } from "../preoccupation.ts";
import { hasSkill } from "../skills.ts";
import type { GameState, PlayerState, RoomId } from "../types.ts";
import { stopWatching, watchedRoom } from "../watching.ts";

export type WatchActionData = { type: "watch"; room: RoomId };
export type StopWatchingActionData = { type: "stop_watching" };

/** The `validate` code for a room whose own camera is broken: listed disabled in the camera picker. */
export const CAMERA_BROKEN = "camera_broken";

/** The `validate` code for Watch when no other room has a camera: the button shows disabled. */
export const NO_OTHER_CAMERA = "no_other_camera";

/** Whether `room` (which may come from a client) has a camera installed, working or not. */
const cameraIn = (state: Readonly<GameState>, room: RoomId): boolean =>
  Object.hasOwn(state.equipment, room) && (state.equipment[room] ?? []).some((e) => e.type === CAMERA_EQUIPMENT);

/**
 * Watchman (owner, 2026-12-25, #713): watch another room through its camera, from a room with a working one. Free,
 * instant and private; choosing another room while watching switches to it. Leaves no log line and no history, so
 * nothing shows it, but starting from a bed, a terminal or a wheelchair push ends that, as roommates see (owner,
 * 2026-12-25, #861). What ends it is in preoccupation.ts and watching.ts; which of their own actions do is
 * `Action.endsWatching`.
 */
export class WatchAction extends Action<WatchActionData> {
  override visibility: ActionVisibility = "private";
  override instant = true;
  override recorded = false;

  constructor() {
    super("watch", { room: isString });
  }

  /** Every other room with a camera, broken ones included. With none, your own room, always refused (`NO_OTHER_CAMERA`). */
  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): WatchActionData[] {
    if (!hasSkill(player, "watchman") || !cameraIn(state, player.room)) return [];
    const watched = watchedRoom(state, player);
    const rooms = Object.keys(state.config.rooms).filter((room) => room !== player.room && room !== watched && room !== CHEAT_ROOM && cameraIn(state, room));
    if (rooms.length === 0 && watched === undefined) return [{ type: "watch", room: player.room }];
    return rooms.map((room) => ({ type: "watch", room }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, { room }: WatchActionData): string | null {
    if (!hasSkill(player, "watchman")) return "no_skill";
    if (!cameraIn(state, player.room)) return "no_camera";
    if (!hasCamera(state, player.room)) return BROKEN;
    if (room === player.room) return NO_OTHER_CAMERA;
    if (room === watchedRoom(state, player)) return "already_watching";
    if (!cameraIn(state, room)) return "no_camera";
    return hasCamera(state, room) ? null : CAMERA_BROKEN;
  }

  override apply(state: GameState, player: PlayerState, { room }: WatchActionData): void {
    beginPreoccupation(state, player, "camera");
    player.watching = { from: player.room, room, seen: 0 };
  }
}

/** Stops watching (owner, 2026-12-25, #713). Free, instant and private, with no log line, like Watch. */
export class StopWatchingAction extends Action<StopWatchingActionData> {
  override visibility: ActionVisibility = "private";
  override instant = true;
  override recorded = false;

  constructor() {
    super("stop_watching");
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): StopWatchingActionData[] {
    return watchedRoom(state, player) !== undefined ? [{ type: "stop_watching" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    return watchedRoom(state, player) !== undefined ? null : "not_watching";
  }

  override apply(_state: GameState, player: PlayerState): void {
    stopWatching(player);
  }
}
