import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArtImg } from "./ArtImg.tsx";
import { artBounds, centerShift } from "./artBounds.ts";
import { TAB_ICONS } from "./assets.ts";

describe("ArtImg", () => {
  it("knows the bounds of icons imported through assets.ts", () => {
    expect(artBounds(TAB_ICONS.announcements)).toEqual({ width: 16, height: 16, x: 4, y: 0, artWidth: 10, artHeight: 16 });
  });

  it("shifts by whole source pixels only, leaving an odd pixel of slack where it is", () => {
    expect(centerShift({ width: 16, height: 16, x: 4, y: 0, artWidth: 10, artHeight: 16 })).toEqual({ x: -1, y: 0 });
    expect(centerShift({ width: 16, height: 16, x: 3, y: 0, artWidth: 10, artHeight: 16 })).toEqual({ x: 0, y: 0 });
    expect(centerShift({ width: 70, height: 65, x: 7, y: 27, artWidth: 56, artHeight: 36 })).toEqual({ x: 0, y: -12 });
  });

  it("centers tip.png one source pixel left, as a share of its own width", () => {
    const html = renderToStaticMarkup(<ArtImg src={TAB_ICONS.announcements} fit="center" />);
    expect(html).toContain("translate:-6.25% 0%");
  });

  it("trims to the art's box and offsets the canvas inside it", () => {
    const html = renderToStaticMarkup(<ArtImg src={TAB_ICONS.announcements} fit="trim" />);
    expect(html).toMatch(/<span class="art-trim" style="--trim-w:10;--trim-h:16;aspect-ratio:10 \/ 16">/);
    expect(html).toContain("width:160%;left:-40%;top:0%");
  });

  it("is a plain img for art that isn't measured", () => {
    expect(renderToStaticMarkup(<ArtImg src="/x.png" fit="trim" alt="x" />)).toMatch(/<img src="\/x.png" alt="x"\/>$/);
  });
});
