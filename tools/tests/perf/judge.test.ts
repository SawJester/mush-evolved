import { describe, expect, it } from "vitest";
import { judge, median, type Move } from "../../src/perf/judge.ts";

const move = (updates: number[], kind: Move["kind"] = "enter", layout = "desktop"): Move => ({ layout, kind, updates });

const BUDGETS = { floor: 100, leave: 150, enter: 150 };

describe("npm run perf's verdict", () => {
  it("takes the median of odd and even counts", () => {
    expect(median([9, 1, 5])).toBe(5);
    expect(median([1, 9, 3, 5])).toBe(4);
  });

  it("judges each move by its slowest update, so small updates can't hide it", () => {
    const [row] = judge([move([1, 1, 1, 200]), move([1, 1, 220]), move([210, 1])], BUDGETS);
    expect(row).toMatchObject({ moves: 3, updates: 9, median: 210, worst: 220, over: true });
  });

  it("lets one slow move pass: only the median is judged", () => {
    const [row] = judge([move([50]), move([60]), move([900])], BUDGETS);
    expect(row).toMatchObject({ median: 60, worst: 900, over: false });
  });

  it("allows exactly the budget", () => {
    expect(judge([move([150])], BUDGETS)[0]!.over).toBe(false);
  });

  it("judges layouts and kinds of move apart", () => {
    const rows = judge([move([200]), move([10], "floor"), move([20], "enter", "phone")], BUDGETS);
    expect(rows.map((r) => [r.layout, r.kind, r.over])).toEqual([["desktop", "enter", true], ["desktop", "floor", false], ["phone", "enter", false]]);
  });

  it("holds each kind of move to its own budget", () => {
    const rows = judge([move([120], "floor"), move([120], "leave")], BUDGETS);
    expect(rows.map((r) => [r.kind, r.budget, r.over])).toEqual([["floor", 100, true], ["leave", 150, false]]);
  });

  it("refuses a move that measured nothing, rather than passing it", () => {
    expect(() => judge([move([])], BUDGETS)).toThrow(/nothing was measured/);
  });

  it("refuses an empty run, rather than passing it", () => {
    expect(() => judge([], BUDGETS)).toThrow(/no moves/);
  });
});
