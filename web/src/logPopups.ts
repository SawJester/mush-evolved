// The "Log lines in the room view" option (#927): when new room log lines pop up in the room view (`scene/logPops.ts`).
// A per-device preference kept in localStorage, like `overheadNames.ts`. Watched games (replays and running ships you spectate) only, by default.

import { useSyncExternalStore } from "react";

export const LOG_POPUP_SETTINGS = ["off", "watched", "always"] as const;
export type LogPopups = (typeof LOG_POPUP_SETTINGS)[number];

const KEY = "mush2.logPopups";

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const parseLogPopups = (v: string | null): LogPopups => LOG_POPUP_SETTINGS.find((s) => s === v) ?? "watched";

let current: LogPopups = load();

function load(): LogPopups {
  try {
    return parseLogPopups(localStorage.getItem(KEY));
  } catch {
    return "watched"; // storage blocked: the default
  }
}

export function setLogPopups(value: LogPopups): void {
  current = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
    // storage blocked: the choice lasts until the page reloads
  }
  for (const l of listeners) l();
}

export function useLogPopups(): LogPopups {
  return useSyncExternalStore(subscribe, () => current);
}

/** Whether lines pop up under `setting`. `watched`: a replay or a spectated ship, not a game you play. */
export const popsUp = (setting: LogPopups, watched: boolean): boolean => setting === "always" || (setting === "watched" && watched);
