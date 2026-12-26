// Which chat messages merge into the entry above them (#818).
import { describe, expect, it } from "vitest";
import { continuesEntry, ENTRY_GAP_MS, type EntryPart } from "../../src/hud/continuesEntry.ts";

const said = (over: Partial<EntryPart> = {}): EntryPart => ({ from: "p1", cycle: 3, at: 1_000_000, ...over });

describe("continuesEntry", () => {
  it("merges the same speaker's next message in the same cycle", () => {
    expect(continuesEntry(said(), said({ at: 1_060_000 }))).toBe(true);
  });
  it("starts a new entry at the top, for another speaker and in another cycle", () => {
    expect(continuesEntry(undefined, said())).toBe(false);
    expect(continuesEntry(said(), said({ from: "p2" }))).toBe(false);
    expect(continuesEntry(said(), said({ cycle: 4 }))).toBe(false);
  });
  it("starts a new entry after a long gap, measured from the message above", () => {
    expect(continuesEntry(said(), said({ at: 1_000_000 + ENTRY_GAP_MS }))).toBe(true);
    expect(continuesEntry(said(), said({ at: 1_000_001 + ENTRY_GAP_MS }))).toBe(false);
  });
  it("merges without times, in games from before timestamps", () => {
    const { at: _, ...untimed } = said();
    expect(continuesEntry(untimed, untimed)).toBe(true);
  });
  it("never merges the game's messages or announcements", () => {
    const system = said({ from: null, system: { key: "x" } as NonNullable<EntryPart["system"]> });
    expect(continuesEntry(system, system)).toBe(false);
    expect(continuesEntry(said(), said({ announcement: 1 }))).toBe(false);
    expect(continuesEntry(said({ announcement: 1 }), said())).toBe(false);
  });
});
