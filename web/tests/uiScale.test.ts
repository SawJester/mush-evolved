import { describe, expect, it } from "vitest";
import { autoStep, parseUiScale, UI_SCALES } from "../src/uiScale.ts";

describe("UI scale preference", () => {
  it("reads a stored scale, and falls back to auto for anything else", () => {
    for (const s of UI_SCALES) expect(parseUiScale(s)).toBe(s);
    expect(parseUiScale(null)).toBe("auto");
    expect(parseUiScale("200")).toBe("auto");
  });
});

describe("Auto UI scale", () => {
  it("picks the largest step whose minimum window fits, capped at 150%", () => {
    expect(autoStep(1366, 768)).toBe("100"); // laptop
    expect(autoStep(1536, 800)).toBe("125"); // 1920x1200 laptop at 125% Windows scaling
    expect(autoStep(1536, 770)).toBe("112.5"); // the same with a taller toolbar
    expect(autoStep(1500, 900)).toBe("100"); // tall but narrow: width decides
    expect(autoStep(1920, 950)).toBe("125"); // 1080p at 100% Windows scaling
    expect(autoStep(2048, 1018)).toBe("150"); // 1440p at 125% Windows scaling
    expect(autoStep(2048, 1000)).toBe("125"); // a taller toolbar
    expect(autoStep(3840, 2000)).toBe("150"); // the cap
    expect(autoStep(2560, 700)).toBe("100"); // wide but short: height decides
  });

  it("leaves the phone layout to the stylesheet", () => {
    expect(autoStep(1023, 1400)).toBeNull();
    expect(autoStep(430, 932)).toBeNull();
  });
});
