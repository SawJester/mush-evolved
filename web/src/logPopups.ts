// The "Log lines in the room view" option (#927): when new room log lines pop up in the room view (`scene/logPops.ts`).
// A per-device preference kept in localStorage, like `overheadNames.ts`. Replays only by default.

import { useSyncExternalStore } from "react";

export const LOG_POPUP_SETTINGS = ["off", "replays", "always"] as const;
export type LogPopups = (typeof LOG_POPUP_SETTINGS)[number];

const KEY = "mush2.logPopups";

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export const parseLogPopups = (v: string | null): LogPopups => LOG_POPUP_SETTINGS.find((s) => s === v) ?? "replays";

let current: LogPopups = load();

function load(): LogPopups {
  try {
    return parseLogPopups(localStorage.getItem(KEY));
  } catch {
    return "replays"; // storage blocked: the default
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

/** Whether lines pop up under `setting`, in a replay or in a live game. */
export const popsUp = (setting: LogPopups, replay: boolean): boolean => setting === "always" || (setting === "replays" && replay);
