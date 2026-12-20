import { describe, expect, it } from "vitest";
import { AUTO_RELOAD_COOLDOWN_MS, isChunkLoadError, shouldAutoReload } from "./CrashBoundary.tsx";

const chunk = new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/GameScreen-abc.js");

describe("isChunkLoadError", () => {
  it("recognizes each browser's failed dynamic import", () => {
    expect(isChunkLoadError(chunk)).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
  });
  it("ignores other errors", () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false);
  });
});

describe("shouldAutoReload", () => {
  const other = new Error("boom");
  it("reloads a failed chunk load or a crash on a stale client", () => {
    expect(shouldAutoReload(chunk, false, null, 1000)).toBe(true);
    expect(shouldAutoReload(other, true, null, 1000)).toBe(true);
  });
  it("leaves other crashes to the button", () => {
    expect(shouldAutoReload(other, false, null, 1000)).toBe(false);
  });
  it("doesn't loop: at most once per cooldown", () => {
    expect(shouldAutoReload(chunk, false, 1000, 1000 + AUTO_RELOAD_COOLDOWN_MS - 1)).toBe(false);
    expect(shouldAutoReload(chunk, false, 1000, 1000 + AUTO_RELOAD_COOLDOWN_MS)).toBe(true);
  });
});
