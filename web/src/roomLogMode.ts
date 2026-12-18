// What the Room tab shows (#578): its Room, Personal and Both chips. A per-device preference kept in localStorage, like
// `pressMode.ts`; Both by default.

import { useSyncExternalStore } from "react";
import type { LogMode } from "./logRead.ts";

const KEY = "mush2.roomLogMode";
export const LOG_MODES: readonly LogMode[] = ["room", "mine", "both"];

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

let mode: LogMode = load();

function load(): LogMode {
  try {
    const raw = localStorage.getItem(KEY);
    return LOG_MODES.find((m) => m === raw) ?? "both";
  } catch {
    return "both"; // storage blocked: the default
  }
}

export function setRoomLogMode(next: LogMode): void {
  if (next === mode) return;
  mode = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // Full or blocked: the choice lasts until reload.
  }
  for (const l of listeners) l();
}

/** The Room tab's mode, redrawing when it changes. */
export const useRoomLogMode = (): LogMode => useSyncExternalStore(subscribe, () => mode);
