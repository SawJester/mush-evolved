// Timing marks for `npm run perf-walk` (tools/src/play/perfWalk.ts): dev builds record how long scene preparation, `describeScene`, the
// renderer's `setScene` and each React update take as `performance.measure` entries named `mush2:<name>`, but only
// while a script has set `window.__mush2Perf`, so an ordinary dev session doesn't pile up entries. Production builds
// drop all of it (`import.meta.env.DEV` is a build-time constant).

declare global {
  interface Window {
    /** Set by a script driving the page to turn the timing marks on (dev builds only). */
    __mush2Perf?: boolean;
  }
}

const PREFIX = "mush2:";

/** Whether marks are being recorded: a dev build with a script asking for them. */
export const perfOn = (): boolean => import.meta.env.DEV && !!window.__mush2Perf;

/** Runs `fn`, recording how long it took as `mush2:<name>` when marks are on. */
export function timed<T>(name: string, fn: () => T): T {
  if (!perfOn()) return fn();
  const start = performance.now();
  try {
    return fn();
  } finally {
    performance.measure(PREFIX + name, { start, end: performance.now() });
  }
}

/** Records a span that already happened (from `start` to now) as `mush2:<name>` when marks are on. */
export function measureSince(name: string, start: number): void {
  if (perfOn()) performance.measure(PREFIX + name, { start, end: performance.now() });
}
