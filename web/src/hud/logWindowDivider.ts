// Where the Room tab's history starts (#578): room lines are kept for `view.logWindows.room` cycles (8, 16 with
// Tracker or as a Watchman by a working camera) and your private lines for `view.logWindows.private` (16). Each start is marked by a thin "Start of …
// history" line under its cycle's divider, in the modes that show those lines; one combined line when both start at the
// same cycle. The game's own start (`view.startCycle`) has its own line, in place of any history reaching back to it.

import type { LogMode } from "../logRead.ts";

export interface WindowDivider {
  /** Which history starts here: the whole game's, room lines, your private lines, or both. */
  kind: "game" | "room" | "private" | "all";
  /** The first cycle in the window (the ship's first at the earliest). */
  start: number;
}

/**
 * The window dividers to draw at `cycle` in `mode`, oldest start first. Room and Both always have the game's start, since
 * ship-wide lines are kept from it on; Personal has it only while your private history reaches it. None in a coma, where the view has no cycles (`startCycle` 0).
 */
export function windowDividers(cycle: number, startCycle: number, windows: { room: number; private: number }, mode: LogMode): WindowDivider[] {
  if (startCycle === 0) return [];
  const game: WindowDivider = { kind: "game", start: startCycle };
  const room: WindowDivider = { kind: "room", start: cycle - windows.room + 1 };
  const mine: WindowDivider = { kind: "private", start: cycle - windows.private + 1 };
  if (mode === "mine") return [mine.start > startCycle ? mine : game];
  const later = (mode === "room" ? [room] : room.start === mine.start ? [{ kind: "all" as const, start: room.start }] : [room, mine])
    .filter((d) => d.start > startCycle)
    .sort((a, b) => a.start - b.start);
  return [game, ...later];
}

/** The index of the row a divider starting at `start` goes before: the first row from that cycle on, else after the last. */
export function dividerRow(rows: readonly { cycle: number }[], start: number): number {
  const i = rows.findIndex((r) => r.cycle >= start);
  return i === -1 ? rows.length : i;
}
