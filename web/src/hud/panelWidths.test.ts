import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clampWidth, DEFAULT_ITRACKIE_REM, INSPECT_REM, ITRACKIE_MIN_REM, loadWidth, maxWidth, ROOM_MIN_REM, saveWidth } from "./panelWidths.ts";

describe("iTrackie width (#710)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("draws the wished width when it leaves the room view its minimum", () => {
    expect(clampWidth(25, 100)).toBe(25);
  });

  it("never draws the iTrackie below today's width", () => {
    expect(clampWidth(5, 100)).toBe(ITRACKIE_MIN_REM);
    expect(clampWidth(30, 10)).toBe(ITRACKIE_MIN_REM);
  });

  it("stops where the room view would go below its minimum", () => {
    const space = 80;
    expect(maxWidth(space)).toBe(space - ROOM_MIN_REM - INSPECT_REM);
    expect(clampWidth(100, space)).toBe(space - ROOM_MIN_REM - INSPECT_REM);
  });

  it("saves and loads the width, falling back to the default for missing or bad data", () => {
    expect(loadWidth("k")).toBe(DEFAULT_ITRACKIE_REM);
    saveWidth("k", 24);
    expect(loadWidth("k")).toBe(24);
    localStorage.setItem("k", "3");
    expect(loadWidth("k")).toBe(ITRACKIE_MIN_REM);
    localStorage.setItem("k", '{"itrackie":24}');
    expect(loadWidth("k")).toBe(DEFAULT_ITRACKIE_REM);
    localStorage.setItem("k", "not json");
    expect(loadWidth("k")).toBe(DEFAULT_ITRACKIE_REM);
  });
});
