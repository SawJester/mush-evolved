// Where the Room tab's history starts (#578): room lines are kept for `view.logWindows.room` cycles (8, 16 with
// Tracker) and your private lines for `view.logWindows.private` (16). Each start is marked by a thin "Start of …
// history" line under its cycle's divider, in the modes that show those lines, clamped to the ship's first cycle; one
// combined line when both start at the same cycle.

import type { LogMode } from "../logRead.ts";

export interface WindowDivider {
  /** Which history starts here: room lines, your private lines, or both. */
  kind: "room" | "private" | "all";
  /** The first cycle in the window (1 at the earliest). */
  start: number;
}

/** The window dividers to draw at `cycle` in `mode`, oldest start first. Games start at cycle 1. */
export function windowDividers(cycle: number, windows: { room: number; private: number }, mode: LogMode): WindowDivider[] {
  const startOf = (cycles: number) => Math.max(1, cycle - cycles + 1);
  const room: WindowDivider = { kind: "room", start: startOf(windows.room) };
  const mine: WindowDivider = { kind: "private", start: startOf(windows.private) };
  if (mode === "room") return [room];
  if (mode === "mine") return [mine];
  if (room.start === mine.start) return [{ kind: "all", start: room.start }];
  return [room, mine].sort((a, b) => a.start - b.start);
}

/** The index of the row a divider starting at `start` goes before: the first row from that cycle on, else after the last. */
export function dividerRow(rows: readonly { cycle: number }[], start: number): number {
  const i = rows.findIndex((r) => r.cycle >= start);
  return i === -1 ? rows.length : i;
}
