import { describe, expect, it } from "vitest";
import { ZOOM_STEPS } from "../../src/hud/InventoryOverlay.tsx";
import { cssZoom, pixelBase } from "../../src/iso/devicePixels.ts";

describe("device pixels per art pixel (#696)", () => {
  it("rounds a fractional ratio down, never below 1", () => {
    expect(pixelBase(1)).toBe(1);
    expect(pixelBase(1.25)).toBe(1);
    expect(pixelBase(1.5)).toBe(1);
    expect(pixelBase(2)).toBe(2);
    expect(pixelBase(2.5)).toBe(2);
    expect(pixelBase(0.9)).toBe(1);
    expect(pixelBase(1.9999999)).toBe(2);
  });

  it("leaves the zoom steps alone at a whole ratio", () => {
    for (const dpr of [1, 2, 3]) for (const step of ZOOM_STEPS) expect(cssZoom(step, dpr)).toBe(step);
  });

  it("makes every step a whole number of device pixels (or a half at ½x) at 125% and 150%", () => {
    for (const dpr of [1.25, 1.5, 1.75, 2.5]) {
      const device = ZOOM_STEPS.map((step) => cssZoom(step, dpr) * dpr);
      expect(device.map((d) => Math.round(d * 2) / 2)).toEqual(ZOOM_STEPS.map((s) => s * pixelBase(dpr)));
    }
    // 125%: the 1x step is 0.8 CSS px, one device pixel, 20% smaller than before.
    expect(cssZoom(1, 1.25)).toBeCloseTo(0.8);
    expect(cssZoom(2, 1.25)).toBeCloseTo(1.6);
  });
});
