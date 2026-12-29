import { describe, expect, it } from "vitest";
import { placeStacks, type Box, type Stack } from "../../src/iso/popLayout.ts";

const PANEL = { width: 360, height: 400 };
const stack = (over: Box | null, width = 100, height = 20): Stack => ({ width, height, over });
const head = (x: number, y: number): Box => ({ x, y, width: 32, height: 48 });
const boxes = (stacks: Stack[], obstacles: Box[] = []) => placeStacks(stacks, obstacles, PANEL).map((p, i) => ({ ...p, width: stacks[i]!.width, height: stacks[i]!.height }));
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe("placeStacks", () => {
  it("centres a stack over its source, and the fixed one at the top middle", () => {
    const [over, fixed] = boxes([stack(head(100, 200)), stack(null)]);
    expect(over!.x).toBe(66);
    expect(over!.y + 20).toBeLessThanOrEqual(200);
    expect(fixed).toMatchObject({ x: 130, y: 4 });
  });

  it("moves up over names and other stacks, never onto them", () => {
    const names = [{ x: 90, y: 185, width: 50, height: 11 }, { x: 100, y: 160, width: 50, height: 11 }];
    const placed = boxes([stack(head(100, 200)), stack(head(110, 195))], names);
    for (const p of placed) for (const n of names) expect(overlap(p, n)).toBe(false);
    expect(overlap(placed[0]!, placed[1]!)).toBe(false);
    expect(Math.max(...placed.map((p) => p.y))).toBeLessThan(160);
  });

  it("goes below when there is no room above, and the fixed one under a card at the top", () => {
    const card = { x: 0, y: 0, width: 300, height: 60 };
    const [over, fixed] = boxes([stack(head(100, 62)), stack(null)], [card]);
    expect(over!.y).toBeGreaterThanOrEqual(62 + 48);
    expect(fixed!.y).toBeGreaterThanOrEqual(60);
  });

  it("stays inside the panel whatever happens", () => {
    const far = [head(-500, -500), head(900, 900), head(100, 100)].map((h) => stack(h));
    for (const p of boxes(far, [{ x: 0, y: 0, ...PANEL }])) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.x + p.width).toBeLessThanOrEqual(PANEL.width);
      expect(p.y + p.height).toBeLessThanOrEqual(PANEL.height);
    }
    expect(boxes([stack(null, 100, 900)])[0]!.y).toBe(4);
  });
});
