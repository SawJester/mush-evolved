// Where the Room tab's room and private histories start (#578).

import { describe, expect, it } from "vitest";
import { dividerRow, windowDividers } from "../../src/hud/logWindowDivider.ts";

describe("window dividers (#578)", () => {
  const windows = { room: 8, private: 16 };

  it("clamps each start to the ship's first cycle, combining them when they meet", () => {
    expect(windowDividers(1, windows, "both")).toEqual([{ kind: "all", start: 1 }]);
    expect(windowDividers(8, windows, "both")).toEqual([{ kind: "all", start: 1 }]);
    expect(windowDividers(9, windows, "both")).toEqual([
      { kind: "private", start: 1 },
      { kind: "room", start: 2 },
    ]);
    expect(windowDividers(3, windows, "room")).toEqual([{ kind: "room", start: 1 }]);
  });

  it("shows each window's divider in the modes with its lines, oldest first", () => {
    expect(windowDividers(20, windows, "both")).toEqual([
      { kind: "private", start: 5 },
      { kind: "room", start: 13 },
    ]);
    expect(windowDividers(20, windows, "room")).toEqual([{ kind: "room", start: 13 }]);
    expect(windowDividers(20, windows, "mine")).toEqual([{ kind: "private", start: 5 }]);
  });

  it("combines them when both windows are 16 (Tracker)", () => {
    expect(windowDividers(20, { room: 16, private: 16 }, "both")).toEqual([{ kind: "all", start: 5 }]);
    expect(windowDividers(20, { room: 16, private: 16 }, "room")).toEqual([{ kind: "room", start: 5 }]);
  });

  it("goes before the first row from its start cycle on, else after the last row", () => {
    const rows = [{ cycle: 1 }, { cycle: 3 }, { cycle: 5 }];
    expect(dividerRow(rows, 3)).toBe(1);
    expect(dividerRow(rows, 4)).toBe(2);
    expect(dividerRow(rows, 9)).toBe(3);
  });
});
