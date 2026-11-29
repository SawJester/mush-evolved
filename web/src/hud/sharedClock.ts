// One clock for every "47m" caption on screen. Each caption used to run its own 30-second timer, so hundreds of mounted
// rows meant hundreds of separate re-renders every 30s. Now one interval ticks for all of them, and a caption reads the
// clock through a selector: React re-renders only the rows whose text actually changed.

import { useSyncExternalStore } from "react";

const REFRESH_MS = 30_000;

let now = Date.now();
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === undefined) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, REFRESH_MS);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** The clock's time; refreshed here too while nothing is subscribed, so a first render after a quiet spell isn't stale. */
function current(): number {
  if (timer === undefined && Date.now() - now >= REFRESH_MS) now = Date.now();
  return now;
}

/**
 * `select(now)` on the shared clock. Return a primitive (a caption's text): the row re-renders only when it changes.
 * `select` may be a fresh closure each render.
 */
export function useClock<T extends string | number | boolean | null>(select: (now: number) => T): T {
  return useSyncExternalStore(subscribe, () => select(current()));
}
