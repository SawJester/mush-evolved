import type { ChunkEntry } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { cleanChunk, isMissingObject } from "../../src/ops/cleanReplays.ts";

/** A chunk recorded before #968: a full copy, then a takeover that changes a player's name. */
const OLD = [
  { at: 1, history: { v: 1, full: { cycle: 1, players: [{ id: "p0", name: "Ann" }] } } },
  { at: 2, history: { diff: { k: "o", c: { cycle: { k: "s", v: 2 }, players: { k: "a", e: { 0: { k: "o", c: { name: { k: "s", v: "Bob" } } } } } } } } },
] as unknown as ChunkEntry[];

describe("cleanChunk (#968)", () => {
  it("takes the names out, keeps everything else, and leaves a clean chunk alone", () => {
    const cleaned = cleanChunk(OLD);
    expect(cleaned.changed).toBe(true);
    expect(JSON.stringify(cleaned.entries)).not.toMatch(/Ann|Bob/);
    expect(cleaned.entries[1]).toMatchObject({ at: 2, history: { diff: { c: { cycle: { v: 2 } } } } });
    expect(cleanChunk(cleaned.entries)).toEqual({ entries: cleaned.entries, changed: false });
  });

  it("refuses a chunk it can't rebuild", () => {
    expect(() => cleanChunk(OLD.slice(1))).toThrow("nothing before it");
  });
});

describe("isMissingObject (#968)", () => {
  it("takes only a missing key for a game without a replay, never another failure", () => {
    expect(isMissingObject("✘ [ERROR] The specified key does not exist.")).toBe(true);
    expect(isMissingObject("✘ [ERROR] The specified bucket does not exist.")).toBe(false);
    expect(isMissingObject('fetch failed. Logs were written to "wrangler-2026-12-31_16-23-13_404.log"')).toBe(false);
  });
});
