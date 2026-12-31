import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clampWidth, clearWidth, INSPECT_REM, ITRACKIE_MIN_REM, loadWidth, maxWidth, ROOM_MIN_REM, saveWidth, squareWidth } from "./panelWidths.ts";

describe("iTrackie width (#710)", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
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

  it("makes the room view square by default, however wide the iTrackie gets", () => {
    const space = 100;
    const height = 35;
    expect(space - INSPECT_REM - squareWidth(space, height)).toBe(height);
  });

  it("gets as close to square as the minimum widths allow", () => {
    expect(squareWidth(60, 40)).toBe(ITRACKIE_MIN_REM);
    expect(squareWidth(80, 10)).toBe(80 - ROOM_MIN_REM - INSPECT_REM);
  });

  it("forgets the picked width when cleared", () => {
    saveWidth("k", 24);
    clearWidth("k");
    expect(loadWidth("k")).toBeNull();
  });

  it("saves and loads the width, with none for missing or bad data", () => {
    expect(loadWidth("k")).toBeNull();
    saveWidth("k", 24);
    expect(loadWidth("k")).toBe(24);
    localStorage.setItem("k", "3");
    expect(loadWidth("k")).toBe(ITRACKIE_MIN_REM);
    localStorage.setItem("k", '{"itrackie":24}');
    expect(loadWidth("k")).toBeNull();
    localStorage.setItem("k", "not json");
    expect(loadWidth("k")).toBeNull();
  });
});
