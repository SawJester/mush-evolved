import { describe, expect, it } from "vitest";
import { hudPixelVars, isIntegerDpr, snapArtScale, snapArtScaleUp, snapDevicePixels } from "../src/hudPixels.ts";

describe("hudPixels", () => {
  it("recognizes integer DPRs and leaves sizes unchanged at 100% and 200%", () => {
    expect(isIntegerDpr(1)).toBe(true);
    expect(isIntegerDpr(2)).toBe(true);
    expect(isIntegerDpr(3)).toBe(true);
    expect(isIntegerDpr(1.25)).toBe(false);
    expect(isIntegerDpr(1.5)).toBe(false);
    expect(isIntegerDpr(1.875)).toBe(false);

    for (const dpr of [1, 2]) {
      const vars = hudPixelVars(dpr, 1);
      expect(vars["--art-1"]).toBe("1");
      expect(vars["--art-2"]).toBe("2");
      expect(vars["--art-3"]).toBe("3");
      expect(vars["--art-4"]).toBe("4");
      expect(vars["--ui-art-1"]).toBe("var(--ui-zoom, 1)");
      expect(vars["--ui-art-2"]).toBe("calc(2 * var(--ui-zoom, 1))");
      expect(vars["--ui-art-1-up"]).toBe("var(--ui-zoom, 1)");
      expect(vars["--item-tile"]).toBe("4.75rem");
      expect(vars["--item-tile-compact"]).toBe("3.25rem");
      expect(vars["--item-tile-phone"]).toBe("3.5rem");
      expect(vars["--item-tile-step"]).toBe("0.01px");
      expect(vars["--avatar-phone"]).toBe("40px");
      expect(vars["--minimap-cell-phone"]).toBe("1.5px");
      expect(vars["--minimap-cell-phone-expanded"]).toBe("4px");
    }
  });

  it("rounds up for the chat sprites, so they never shrink below the UI scale (owner, 2026-12-13)", () => {
    expect(snapArtScaleUp(1, 1.25)).toBeCloseTo(1.6);
    expect(snapArtScaleUp(1.25, 1.25)).toBeCloseTo(1.6);
    expect(snapArtScaleUp(1, 1.5)).toBeCloseTo(4 / 3);
    expect(snapArtScaleUp(1, 2)).toBe(1);
    for (const dpr of [1.25, 1.5, 1.75]) for (const z of [1, 1.125, 1.25, 1.5]) expect(snapArtScaleUp(z, dpr)).toBeGreaterThanOrEqual(z - 1e-6);
    expect(hudPixelVars(1.25, 1)["--ui-art-1-up"]).toBe("1.6");
  });

  it("rounds exact half-device-pixels down so icons never swell past fixed slots", () => {
    expect(snapDevicePixels(1.25)).toBe(1);
    expect(snapDevicePixels(1.5)).toBe(1);
    expect(snapDevicePixels(1.75)).toBe(2);
    expect(snapDevicePixels(2.5)).toBe(2);
    expect(snapDevicePixels(3.0)).toBe(3);
    expect(snapDevicePixels(3.75)).toBe(4);
  });

  it("produces whole device pixels per art pixel at fractional DPRs (125%, 150%, 175%, 187.5%)", () => {
    for (const dpr of [1.25, 1.5, 1.75, 1.875]) {
      for (const uiZoom of [1, 1.125, 1.25, 1.5]) {
        const vars = hudPixelVars(dpr, uiZoom);
        for (const key of ["--art-1", "--art-2", "--art-3", "--art-4", "--ui-art-1", "--ui-art-2", "--ui-art-3", "--ui-art-4", "--ui-art-1-up"] as const) {
          const cssScale = Number(vars[key]);
          const devicePxPerArtPx = cssScale * dpr;
          expect(devicePxPerArtPx).toBeGreaterThanOrEqual(1 - 1e-4);
          expect(Math.abs(devicePxPerArtPx - Math.round(devicePxPerArtPx))).toBeLessThan(1e-4);
        }

        // Item tiles (50x50 art) land on a whole multiple of 50 device pixels.
        for (const key of ["--item-tile", "--item-tile-compact", "--item-tile-phone", "--item-tile-step"] as const) {
          const cssPx = Number.parseFloat(vars[key]!);
          const devicePxPerArtPx = (cssPx * dpr) / 50;
          expect(devicePxPerArtPx).toBeGreaterThanOrEqual(1 - 1e-4);
          expect(Math.abs(devicePxPerArtPx - Math.round(devicePxPerArtPx))).toBeLessThan(1e-4);
        }

        // Phone avatar (16x16 bust) lands on a whole multiple of 16 device pixels and fits the 40px box.
        const avatarCss = Number.parseFloat(vars["--avatar-phone"]!);
        expect(avatarCss).toBeLessThanOrEqual(40);
        const avatarDpx = (avatarCss * dpr) / 16;
        expect(Math.abs(avatarDpx - Math.round(avatarDpx))).toBeLessThan(1e-4);

        // Phone minimap cells are whole device pixels; expanded is a multiple of 5 dpx (3.2 * 5 = 16 dpx busts).
        const cellDpx = Number.parseFloat(vars["--minimap-cell-phone"]!) * dpr;
        expect(Math.abs(cellDpx - Math.round(cellDpx))).toBeLessThan(1e-4);
        const expCellDpx = Number.parseFloat(vars["--minimap-cell-phone-expanded"]!) * dpr;
        expect(Math.abs(expCellDpx - Math.round(expCellDpx))).toBeLessThan(1e-4);
        const bustDpx = (expCellDpx * 3.2) / 16;
        expect(Math.abs(bustDpx - Math.round(bustDpx))).toBeLessThan(1e-4);
      }
    }
  });

  it("keeps snapped scales within 0.5 device pixels per art pixel of the unsnapped target", () => {
    for (const dpr of [1.25, 1.5, 1.75, 1.875]) {
      for (const multiple of [1, 2, 3, 4]) {
        const snapped = snapArtScale(multiple, dpr);
        expect(Math.abs(snapped * dpr - multiple * dpr)).toBeLessThanOrEqual(0.5 + 1e-4);
      }
    }
  });
});
