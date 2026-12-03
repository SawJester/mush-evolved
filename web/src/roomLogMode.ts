// What the Room tab shows (#578): its Room and Personal chips. A per-device preference kept in localStorage, like
// `pressMode.ts`; both on (`both`) by default.

import { useSyncExternalStore } from "react";
import type { LogMode } from "./logRead.ts";

const KEY = "mush2.roomLogMode";
const MODES: readonly LogMode[] = ["room", "mine", "both"];

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

let mode: LogMode = load();

function load(): LogMode {
  try {
    const raw = localStorage.getItem(KEY);
    return MODES.find((m) => m === raw) ?? "both";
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

/** The chips that are on in `m`. */
export const chipsOf = (m: LogMode): ("room" | "mine")[] => (m === "both" ? ["room", "mine"] : [m]);

/** The mode the pressed chips make, or null when none is on (the last chip on can't be turned off). */
export function modeOf(chips: readonly string[]): LogMode | null {
  const room = chips.includes("room");
  const mine = chips.includes("mine");
  return room && mine ? "both" : room ? "room" : mine ? "mine" : null;
}
