import { describe, expect, it } from "vitest";
import { espPulse, filterKey, FLASH, flashAmount, GLITCH, glitchAt, glitchPatch, glitchStill, lookOf, selectionPulse } from "../../src/iso/pixi/effects.ts";
import type { SceneSprite } from "../../src/iso/scene.ts";

// What a look costs, not how it looks: tints, glows and timings are tuned by eye (`npm run screenshot`), so they aren't
// pinned here. A filter per sprite is what would make the renderer slow, so these check which looks need one and that
// sprites with the same look share it.

const sprite = (over: Partial<SceneSprite>): SceneSprite => ({
  key: "s",
  x: 0,
  y: 0,
  width: 32,
  height: 16,
  image: { url: "u", frame: { sx: 0, sy: 0, width: 32, height: 16 }, keyed: false },
  role: "tile",
  ...over,
});

describe("Pixi looks", () => {
  it("need no filter for a plain sprite, or for fog, which is a tint", () => {
    expect(filterKey(lookOf(sprite({})))).toBe("");
    expect(filterKey(lookOf(sprite({ effect: "fogged" })))).toBe("");
    expect(filterKey(lookOf(sprite({ effect: "foggedLifted" })))).toBe("");
  });

  it("share a filter between people with the same look, fogged or not", () => {
    const fogged = lookOf(sprite({ role: "person", shadow: "standing", effect: "fogged" }));
    const plain = lookOf(sprite({ role: "person", shadow: "standing" }));
    expect(filterKey(fogged)).not.toBe("");
    expect(filterKey(fogged)).toBe(filterKey(plain));
    expect(filterKey(fogged)).not.toBe(filterKey(lookOf(sprite({ role: "person", shadow: "standing", effect: "hover" }))));
  });
});

describe("espPulse", () => {
  it("holds still with reduced motion", () => {
    expect(espPulse(400, true)).toBe(1);
    expect(espPulse(1600, true)).toBe(1);
  });
});

describe("selectionPulse", () => {
  it("holds still with reduced motion and stays visible while it pulses", () => {
    expect(selectionPulse(300, true)).toBe(1);
    for (let t = 0; t < 1200; t += 50) {
      expect(selectionPulse(t, false)).toBeGreaterThanOrEqual(0.5);
      expect(selectionPulse(t, false)).toBeLessThanOrEqual(1);
    }
  });

  it("is one shared filter for every selected sprite", () => {
    const a = filterKey(lookOf(sprite({ role: "person", shadow: "standing", effect: "selected" })));
    const b = filterKey(lookOf(sprite({ role: "person", shadow: "standing", effect: "selected" })));
    expect(a).toBe(b);
    expect(a).not.toBe(filterKey(lookOf(sprite({ role: "person", shadow: "standing", effect: "broken" }))));
  });
});

describe("damage flash", () => {
  it("fades once from its peak to nothing over FLASH.ms, never rising again", () => {
    expect(flashAmount(0, false)).toBe(FLASH.peak);
    let last = Infinity;
    for (let t = 0; t < FLASH.ms; t += 10) {
      const a = flashAmount(t, false);
      expect(a).toBeLessThanOrEqual(last);
      expect(a).toBeGreaterThan(0);
      last = a;
    }
    expect(flashAmount(FLASH.ms, false)).toBe(0);
    expect(flashAmount(-1, false)).toBe(0);
  });

  it("is nothing with reduced motion", () => {
    expect(flashAmount(0, true)).toBe(0);
    expect(flashAmount(100, true)).toBe(0);
  });
});

describe("a defaced room's glitch", () => {
  const SPAN = 600_000;
  /** When each burst in the first ten minutes starts, per clock, stepping by `nextIn` as the renderer does. */
  const starts = GLITCH.clocks.map((_, clock) => {
    const found: number[] = [];
    let last: number | null = null;
    for (let now = 0; now < SPAN; ) {
      const { burst, nextIn } = glitchAt(now, clock);
      if (burst !== null && burst !== last) found.push(now);
      last = burst;
      expect(nextIn).toBeGreaterThan(0);
      now += Math.max(nextIn, 0.01);
    }
    return found;
  });

  it("bursts at most three times in any second, all clocks together (WCAG 2.3.1)", () => {
    const all = starts.flat().sort((a, b) => a - b);
    for (const [i, t] of all.entries()) expect((all[i + 3] ?? Infinity) - t).toBeGreaterThanOrEqual(1000);
    // By construction, not by luck of these ten minutes: a clock rests a full second between bursts, and there are three.
    expect(GLITCH.clocks.length * Math.ceil(1000 / GLITCH.restMs)).toBeLessThanOrEqual(3);
    for (const c of GLITCH.clocks) expect(c.burstMs).toBeLessThan(GLITCH.restMs);
  });

  it("runs each clock at its own pace, sometimes overlapping, with calm between", () => {
    const counts = starts.map((s) => s.length);
    expect(Math.min(...counts)).toBeGreaterThan(50);
    expect(new Set(counts).size).toBe(GLITCH.clocks.length);
    let together = 0;
    let calm = 0;
    for (let now = 0; now < SPAN; now += 50) {
      const going = GLITCH.clocks.filter((_, clock) => glitchAt(now, clock).burst !== null).length;
      if (going > 1) together++;
      if (going === 0) calm++;
    }
    expect(together).toBeGreaterThan(0);
    expect(calm).toBeGreaterThan(SPAN / 50 / 2);
  });

  const floor = Array.from({ length: 200 }, (_, i) => sprite({ key: `f${i}`, kind: "ground", x: (i % 20) * 32, y: Math.floor(i / 20) * 16 }));
  const walls = Array.from({ length: 10 }, (_, i) => sprite({ key: `w${i}`, kind: "wall", x: i * 32, height: 66 }));
  const room = [...floor, ...walls];

  it("tears a few neighbouring sprites at a time, the same ones all through a burst, and gets to walls and floor alike", () => {
    for (const [clock, { sprites }] of GLITCH.clocks.entries()) {
      const patches = Array.from({ length: 50 }, (_, i) => glitchPatch(room, i, clock));
      for (const p of patches) expect(p.size).toBe(sprites);
      expect(glitchPatch(room, 7, clock)).toEqual(patches[7]);
      const all = [...new Set(patches.flatMap((p) => [...p]))];
      expect(all.some((k) => k.startsWith("w"))).toBe(true);
      expect(all.some((k) => k.startsWith("f"))).toBe(true);
    }
    expect(glitchPatch(room, 7, 0)).not.toEqual(glitchPatch(room, 7, 1));
    expect(glitchPatch([], 1, 0).size).toBe(0);
  });

  it("holds a scattered few with reduced motion", () => {
    const still = glitchStill(room);
    expect(still.size).toBe(GLITCH.stillSprites);
    expect(glitchStill(room)).toEqual(still);
    expect(glitchStill(walls).size).toBe(walls.length);
    expect(glitchStill([]).size).toBe(0);
  });
});
