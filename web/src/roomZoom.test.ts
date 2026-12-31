import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadRoomZoom, saveRoomZoom } from "./roomZoom.ts";

describe("remembered room zoom", () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("starts at the default when nothing is stored", () => {
    expect(loadRoomZoom()).toBe(1);
  });

  it.each([0.5, 1, 2])("comes back at %s", (zoom) => {
    saveRoomZoom(zoom);
    expect(loadRoomZoom()).toBe(zoom);
  });

  it("prefers the player's choice to the wide-screen default", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    expect(loadRoomZoom()).toBe(2);
    saveRoomZoom(1);
    expect(loadRoomZoom()).toBe(1);
  });

  it("ignores a stored value that isn't a zoom step", () => {
    localStorage.setItem("mush2.roomZoom", "3");
    expect(loadRoomZoom()).toBe(1);
  });

  it("falls back to the default when storage is blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    expect(() => saveRoomZoom(2)).not.toThrow();
    expect(loadRoomZoom()).toBe(1);
  });
});
