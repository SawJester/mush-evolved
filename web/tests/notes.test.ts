// The notes store (#503, web/src/notes.ts): debounced saves that wait for the server's copy after (re)connecting.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_NOTE_LENGTH, MAX_NOTE_TABS, type GameClientMessage } from "@mush2/shared";
import { createNotesStore, SAVE_AFTER_MS } from "../src/notes.ts";

describe("notes store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = () => {
    const sent: GameClientMessage[] = [];
    const store = createNotesStore((m) => sent.push(m));
    return { store, sent };
  };

  it("shows one empty tab until the server's copy, then the server's tabs", () => {
    const { store } = setup();
    expect(store.snapshot()).toEqual({ notes: [{ text: "" }], loaded: false });
    store.fromServer([]);
    expect(store.snapshot()).toEqual({ notes: [{ text: "" }], loaded: true });
    store.fromServer([{ text: "a" }, { text: "b" }]);
    expect(store.snapshot().notes).toEqual([{ text: "a" }, { text: "b" }]);
  });

  it("saves a second after the last edit, once", () => {
    const { store, sent } = setup();
    store.fromServer([]);
    store.edit(0, "h");
    vi.advanceTimersByTime(SAVE_AFTER_MS - 1);
    store.edit(0, "hi");
    vi.advanceTimersByTime(SAVE_AFTER_MS - 1);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([{ type: "note", tab: 0, text: "hi" }]);
  });

  it("sends the empty first tab before a new second one, so the server sees no gap", () => {
    const { store, sent } = setup();
    store.fromServer([]);
    store.edit(1, "");
    store.flush();
    expect(sent).toEqual([
      { type: "note", tab: 0, text: "" },
      { type: "note", tab: 1, text: "" },
    ]);
    store.edit(2, "c");
    store.flush();
    expect(sent.at(-1)).toEqual({ type: "note", tab: 2, text: "c" });
    expect(sent).toHaveLength(3);
  });

  it("adds no tab past the 16th or with a gap, and clamps long text", () => {
    const { store } = setup();
    store.fromServer(Array.from({ length: MAX_NOTE_TABS }, () => ({ text: "" })));
    store.edit(MAX_NOTE_TABS, "x");
    expect(store.snapshot().notes).toHaveLength(MAX_NOTE_TABS);
    store.edit(0, "a".repeat(MAX_NOTE_LENGTH + 10));
    expect(store.snapshot().notes[0]!.text).toHaveLength(MAX_NOTE_LENGTH);
    const other = setup().store;
    other.fromServer([]);
    other.edit(3, "gap");
    expect(other.snapshot().notes).toHaveLength(1);
  });

  it("holds edits while disconnected, keeps them over the server's older copy, and sends them then", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "old" }, { text: "other" }]);
    store.disconnected();
    store.edit(0, "new");
    vi.advanceTimersByTime(SAVE_AFTER_MS);
    store.flush();
    expect(sent).toEqual([]);
    store.fromServer([{ text: "old" }, { text: "changed elsewhere" }]);
    expect(store.snapshot().notes).toEqual([{ text: "new" }, { text: "changed elsewhere" }]);
    expect(sent).toEqual([{ type: "note", tab: 0, text: "new" }]);
  });

  it("takes another device's save for tabs not edited here", () => {
    const { store } = setup();
    store.fromServer([{ text: "a" }]);
    store.edit(0, "mine");
    store.flush();
    store.fromServer([{ text: "theirs" }, { text: "added" }]);
    expect(store.snapshot().notes).toEqual([{ text: "theirs" }, { text: "added" }]);
  });

  it("sends a tab's icon with its text at once, and clears it", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "a" }]);
    store.setIcon(0, "fire");
    expect(store.snapshot().notes).toEqual([{ text: "a", icon: "fire" }]);
    expect(sent).toEqual([{ type: "note", tab: 0, text: "a", icon: "fire" }]);
    store.edit(0, "ab");
    store.flush();
    expect(sent.at(-1)).toEqual({ type: "note", tab: 0, text: "ab", icon: "fire" });
    store.setIcon(0, undefined);
    expect(sent.at(-1)).toEqual({ type: "note", tab: 0, text: "ab" });
  });

  it("deletes a tab after sending unsent edits, and leaves one empty tab when the last goes", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "a" }, { text: "b" }, { text: "c" }]);
    store.edit(2, "c2");
    store.remove(1);
    expect(sent).toEqual([
      { type: "note", tab: 2, text: "c2" },
      { type: "noteDelete", tab: 1 },
    ]);
    expect(store.snapshot().notes).toEqual([{ text: "a" }, { text: "c2" }]);
    store.remove(1);
    store.remove(0);
    expect(store.snapshot().notes).toEqual([{ text: "" }]);
    expect(sent.slice(-2)).toEqual([
      { type: "noteDelete", tab: 1 },
      { type: "noteDelete", tab: 0 },
    ]);
  });

  it("doesn't tell the server of deleting a tab it never got", () => {
    const { store, sent } = setup();
    store.fromServer([]);
    store.remove(0);
    store.flush();
    expect(sent).toEqual([]);
  });

  it("holds a delete while disconnected, applies it to the server's copy, then sends it before later edits", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "a" }, { text: "b" }, { text: "c" }]);
    store.disconnected();
    store.remove(0);
    store.edit(1, "c2");
    expect(store.snapshot().notes).toEqual([{ text: "b" }, { text: "c2" }]);
    expect(sent).toEqual([]);
    store.fromServer([{ text: "a" }, { text: "b elsewhere" }, { text: "c" }]);
    expect(store.snapshot().notes).toEqual([{ text: "b elsewhere" }, { text: "c2" }]);
    expect(sent).toEqual([
      { type: "noteDelete", tab: 0 },
      { type: "note", tab: 1, text: "c2" },
    ]);
  });

  it("tells subscribers of a change, and keeps the snapshot's identity otherwise", () => {
    const { store } = setup();
    store.fromServer([]);
    const fn = vi.fn();
    store.subscribe(fn);
    const before = store.snapshot();
    store.edit(0, "");
    expect(store.snapshot()).toBe(before);
    store.edit(0, "x");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
