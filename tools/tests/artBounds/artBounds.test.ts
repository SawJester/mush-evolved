import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OUTPUT, computeArtBounds, formatArtBounds } from "../../src/artBounds/artBounds.ts";

describe("Mush/derived/art-bounds.json", () => {
  it("matches the icons on disk (run `npm run art-bounds` after changing them)", async () => {
    expect(readFileSync(OUTPUT, "utf8")).toBe(formatArtBounds(await computeArtBounds()));
  });

  it("records tip.png's art as 10px wide at x 4 of its 16px canvas", async () => {
    const bounds = JSON.parse(readFileSync(OUTPUT, "utf8"));
    expect(bounds["www/img/icons/ui/tip.png"]).toEqual([16, 16, 4, 0, 10, 16]);
  });
});
