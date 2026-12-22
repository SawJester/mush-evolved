// The render budgets for the game screen, in ms of React work per update in a dev build (several times slower than
// production). Plain constants with no React import, so `npm run perf` (tools/src/perf/perf.ts) can read them in Node.

/** An update slower than this warns in the console (RenderWatch.tsx). Set above the 56-97ms a move cost in a full game
 * on 2026-11-06 so it only fires on a real regression; lower it as that improves. */
export const SLOW_RENDER_MS = 100;

/**
 * What `npm run perf` allows the median move of each kind in a full game (its slowest update). Set on 2026-12-21 from
 * five runs on the owner's machine, with other work going on: floor walks had medians of 69-114ms, doors 126-243ms.
 * With chat rows re-rendering on every view (the regression of 2026-11-06, put back on purpose) floor walks took
 * 189-202ms, while doors stayed within their usual spread. So floor walks are what catches that kind of regression, and
 * the door budget only a much bigger one.
 */
export const PERF_BUDGET_MS = { floor: 150, leave: 300, enter: 300 };
