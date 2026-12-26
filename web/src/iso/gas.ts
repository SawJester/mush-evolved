// The gas a Mass Mushification fills your room with (owner, 2026-12-25): when it starts, how thick it is as it goes, and
// which floor cells a cloud hangs over. Pure, so it is tested; `pixi/gas.ts` draws it.

import type { LogLine } from "@mush2/shared";

/** How long the gas takes to come, stays, and takes to go, in ms. */
export const GAS_IN_MS = 1500;
export const GAS_HOLD_MS = 8000;
export const GAS_OUT_MS = 2000;
export const GAS_MS = GAS_IN_MS + GAS_HOLD_MS + GAS_OUT_MS;

/** How thick the gas is `ms` after it starts, 0 to 1. */
export function gasAmount(ms: number): number {
  if (ms <= 0 || ms >= GAS_MS) return 0;
  const t = Math.min(1, ms / GAS_IN_MS, (GAS_MS - ms) / GAS_OUT_MS);
  return t * t * (3 - 2 * t);
}

/**
 * The lines that say a Mass Mushification just happened: its user's own (roommates may see it too), and the private one every
 * other living player gets. Everyone gets the gas in their own room, so it says nothing about who did it or where.
 */
const GAS_LINES: ReadonlySet<string> = new Set(["massMouldering", "soiledByMassMouldering"]);

/** When the latest Mass Mushification in `log` that still has gas at `now` happened (both the server's clock), or null. */
export function gasSince(log: readonly LogLine[], now: number): number | null {
  let since: number | null = null;
  for (const e of log) if (GAS_LINES.has(e.key) && e.at !== undefined && now - e.at < GAS_MS && (since === null || e.at > since)) since = e.at;
  return since;
}

/** Clouds per floor cell, and the fewest and most in a room (all its cells, if fewer). */
const CLOUDS_PER_CELL = 0.5;
const MIN_CLOUDS = 12;
const MAX_CLOUDS = 120;

export function cloudCount(cells: number): number {
  return Math.min(cells, MAX_CLOUDS, Math.max(MIN_CLOUDS, Math.round(cells * CLOUDS_PER_CELL)));
}

/** The floor cells with a cloud over them, one each: the same for the same floor and seed, so the gas stays put between renders. */
export function gasCells<C extends { x: number; y: number }>(floor: readonly C[], seed: number): C[] {
  const rank = ({ x, y }: C) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  };
  return floor
    .map((cell) => ({ cell, r: rank(cell) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, cloudCount(floor.length))
    .map(({ cell }) => cell);
}
