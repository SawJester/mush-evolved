// The scale of the wiki's room pictures: whole device pixels per art pixel, as in the game.

import { describe, expect, it } from "vitest";
import { pictureScale } from "../../../wiki/src/artPixels.ts";

describe("the wiki's picture scale", () => {
  it("is the game's when the picture fits", () => {
    expect(pictureScale(400, 1000, 1)).toBe(1);
    expect(pictureScale(400, 1000, 1.25)).toBeCloseTo(0.8);
    expect(pictureScale(400, 1000, 1.5) * 1.5).toBeCloseTo(1);
    expect(pictureScale(400, 1000, 2)).toBe(1);
  });

  it("drops to fewer whole device pixels when it doesn't", () => {
    expect(pictureScale(400, 328, 3) * 3).toBeCloseTo(2);
    expect(pictureScale(765, 328, 3) * 3).toBeCloseTo(1);
  });

  it("never goes under one device pixel", () => {
    expect(pictureScale(765, 328, 1)).toBe(1);
    expect(pictureScale(765, 328, 2) * 2).toBe(1);
  });
});
