// What the room view shows while you watch another room through its camera (Watchman, #713): your view with that room and
// its contents in place of yours, as if you stood there. You aren't in it: draw it as an observer's (no self). Actions
// through a door are left out: yours may lead to the same room as one there, but it isn't the door you'd go through.

import { doorTo, type PlayerView } from "@mush2/shared";

export function cameraView(view: PlayerView, watched: NonNullable<PlayerView["watching"]>): PlayerView {
  const { room, logWindow, logSeen: _logSeen, ...contents } = watched;
  return { ...view, ...contents, you: { ...view.you, room }, actions: view.actions.filter((o) => doorTo(o.action) === null), logWindows: { ...view.logWindows, room: logWindow } };
}

/** The room you watch through its camera, or null. An observer (no real self, #652) watches none. */
export const watchedRoom = (view: PlayerView, observer: boolean): NonNullable<PlayerView["watching"]> | null => (observer ? null : (view.watching ?? null));

/** The view the room on screen is drawn from: `cameraView` while you watch another room, else the view itself. */
export function seenView(view: PlayerView, observer: boolean): PlayerView {
  const watched = watchedRoom(view, observer);
  return watched ? cameraView(view, watched) : view;
}
