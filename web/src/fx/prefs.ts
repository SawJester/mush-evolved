// The "Damage flash" option (#708): whether sprites hit in combat flash red. A per-device preference kept in
// localStorage, like `pressMode.ts`. On by default; `prefers-reduced-motion: reduce` turns the flash off whatever this says
// (the renderer checks that itself).

import { useSyncExternalStore } from "react";

const KEY = "mush2.damageFlash";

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

export function setDamageFlash(value: boolean): void {
  on = value;
  try {
    localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    // storage blocked: the choice lasts until the page reloads
  }
  for (const l of listeners) l();
}

export function useDamageFlashPref(): boolean {
  return useSyncExternalStore(subscribe, () => on);
}
