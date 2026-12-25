// The "Show names above characters" option (#819): whether the room view draws each character's given name over their
// head. A per-device preference kept in localStorage, like `fx/prefs.ts`. On by default.

import { useSyncExternalStore } from "react";

const KEY = "mush2.overheadNames";

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

let on: boolean = load();

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true; // storage blocked: the default
  }
}

export function setOverheadNames(value: boolean): void {
  on = value;
  try {
    localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    // storage blocked: the choice lasts until the page reloads
  }
  for (const l of listeners) l();
}

export function useOverheadNames(): boolean {
  return useSyncExternalStore(subscribe, () => on);
}
