// Where the Room tab's room and private histories start (#578).

import { describe, expect, it } from "vitest";
import { dividerRow, windowDividers } from "../../src/hud/logWindowDivider.ts";

describe("window dividers (#578)", () => {
  const windows = { room: 8, private: 16 };

  const game = { kind: "game", start: 1 };

  it("draws the game's start alone in place of histories reaching back to it", () => {
    expect(windowDividers(1, 1, windows, "both")).toEqual([game]);
    expect(windowDividers(8, 1, windows, "both")).toEqual([game]);
    expect(windowDividers(9, 1, windows, "both")).toEqual([game, { kind: "room", start: 2 }]);
    expect(windowDividers(3, 1, windows, "room")).toEqual([game]);
    expect(windowDividers(16, 1, windows, "mine")).toEqual([game]);
  });

  it("draws none in a coma", () => {
    expect(windowDividers(0, 0, windows, "both")).toEqual([]);
  });

  it("starts at the ship's launch cycle", () => {
    expect(windowDividers(5, 5, windows, "both")).toEqual([{ kind: "game", start: 5 }]);
    expect(windowDividers(12, 5, windows, "both")).toEqual([{ kind: "game", start: 5 }]);
    expect(windowDividers(13, 5, windows, "both")).toEqual([{ kind: "game", start: 5 }, { kind: "room", start: 6 }]);
  });

  it("shows each window's divider in the modes with its lines, oldest first", () => {
    expect(windowDividers(20, 1, windows, "both")).toEqual([
      game,
      { kind: "private", start: 5 },
      { kind: "room", start: 13 },
    ]);
    expect(windowDividers(20, 1, windows, "room")).toEqual([game, { kind: "room", start: 13 }]);
    expect(windowDividers(20, 1, windows, "mine")).toEqual([{ kind: "private", start: 5 }]);
  });

  it("combines them when both windows are 16 (Tracker)", () => {
    expect(windowDividers(20, 1, { room: 16, private: 16 }, "both")).toEqual([game, { kind: "all", start: 5 }]);
    expect(windowDividers(20, 1, { room: 16, private: 16 }, "room")).toEqual([game, { kind: "room", start: 5 }]);
  });

  it("goes before the first row from its start cycle on, else after the last row", () => {
    const rows = [{ cycle: 1 }, { cycle: 3 }, { cycle: 5 }];
    expect(dividerRow(rows, 3)).toBe(1);
    expect(dividerRow(rows, 4)).toBe(2);
    expect(dividerRow(rows, 9)).toBe(3);
  });
});
