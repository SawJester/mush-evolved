import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  defaultAutoStarfield,
  getAutoStarfieldLevel,
  getEffectiveStarfieldLevel,
  getStarfieldSetting,
  nextAutoStepDown,
  parseStarfieldSetting,
  reloadGraphicsForTests,
  setStarfieldSetting,
  starfieldFrameMs,
  stepDownAutoStarfield,
} from "./graphics.ts";

const desktop = () => false;
const phone = (q: string) => q.includes("max-width");
const touch = (q: string) => q.includes("pointer: coarse");

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

describe("graphics starfield setting (#791)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", makeStorage());
    reloadGraphicsForTests();
  });

  it("defaults to auto and parses unknown values back to auto", () => {
    expect(getStarfieldSetting()).toBe("auto");
    expect(parseStarfieldSetting("balanced")).toBe("balanced");
    expect(parseStarfieldSetting("saver")).toBe("saver");
    expect(parseStarfieldSetting("still")).toBe("still");
    expect(parseStarfieldSetting("smooth")).toBe("smooth");
    expect(parseStarfieldSetting("invalid")).toBe("auto");
    expect(parseStarfieldSetting(null)).toBe("auto");
  });

  it("picks Balanced on phone layout or coarse pointer, Smooth otherwise", () => {
    expect(defaultAutoStarfield(desktop)).toBe("smooth");
    expect(defaultAutoStarfield(phone)).toBe("balanced");
    expect(defaultAutoStarfield(touch)).toBe("balanced");
    expect(getEffectiveStarfieldLevel(desktop)).toBe("smooth");
    expect(getEffectiveStarfieldLevel(phone)).toBe("balanced");
    expect(getEffectiveStarfieldLevel(touch)).toBe("balanced");
  });

  it("maps each level to the expected sky-only frame interval", () => {
    expect(starfieldFrameMs("smooth")).toBe(0);
    expect(starfieldFrameMs("balanced")).toBeCloseTo(1000 / 30, 5);
    expect(starfieldFrameMs("saver")).toBeCloseTo(1000 / 10, 5);
    expect(starfieldFrameMs("still")).toBe(Infinity);
  });

  it("steps Auto down Smooth -> Balanced -> Battery saver and never to Still", () => {
    expect(nextAutoStepDown("smooth")).toBe("balanced");
    expect(nextAutoStepDown("balanced")).toBe("saver");
    expect(nextAutoStepDown("saver")).toBeNull();

    expect(stepDownAutoStarfield(desktop)).toBe("balanced");
    expect(getEffectiveStarfieldLevel(desktop)).toBe("balanced");

    expect(stepDownAutoStarfield(desktop)).toBe("saver");
    expect(getEffectiveStarfieldLevel(desktop)).toBe("saver");

    expect(stepDownAutoStarfield(desktop)).toBeNull();
    expect(getEffectiveStarfieldLevel(desktop)).toBe("saver");
  });

  it("remembers the lowered Auto level across reloads and when switching away and back to Auto", () => {
    expect(stepDownAutoStarfield(desktop)).toBe("balanced");

    // Choosing a manual level stops Auto from changing anything.
    setStarfieldSetting("smooth");
    expect(getEffectiveStarfieldLevel(desktop)).toBe("smooth");
    expect(stepDownAutoStarfield(desktop)).toBeNull();

    // Reloading preserves both the manual setting and the remembered Auto level.
    reloadGraphicsForTests();
    expect(getStarfieldSetting()).toBe("smooth");
    expect(getAutoStarfieldLevel(desktop)).toBe("balanced");

    // Choosing Auto again resumes from the remembered level, never raising it.
    setStarfieldSetting("auto");
    expect(getEffectiveStarfieldLevel(desktop)).toBe("balanced");
  });

  it("preserves unknown keys in mush2.graphics so future graphics options can join without migration", () => {
    localStorage.setItem("mush2.graphics", JSON.stringify({ starfield: "auto", renderScale: 0.75 }));
    reloadGraphicsForTests();
    setStarfieldSetting("balanced");
    const raw = JSON.parse(localStorage.getItem("mush2.graphics")!) as Record<string, unknown>;
    expect(raw.starfield).toBe("balanced");
    expect(raw.renderScale).toBe(0.75);
  });
});
