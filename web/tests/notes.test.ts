// The notes store (#503, web/src/notes.ts): debounced saves that wait for the server's copy after (re)connecting, and
// tabs that stay unsaved until the server acks their latest edit (#591).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_NOTE_LENGTH, MAX_NOTE_TABS, type AckedClientMessage } from "@mush2/shared";
import { createNotesStore, SAVE_AFTER_MS, SLOW_DOWN_RETRY_MS } from "../src/notes.ts";

describe("notes store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = () => {
    const sent: AckedClientMessage[] = [];
    const ids: string[] = [];
    /** Whether the socket takes a send. A half-open one does, and nothing comes back. */
    const socket = { open: true };
    const store = createNotesStore((m, reqId) => {
      if (!socket.open) return false;
      sent.push(m);
      ids.push(reqId);
      return true;
    });
    /** Acks the `i`th message sent (default: every one not yet acked). */
    const acked = new Set<number>();
    const ack = (i?: number, error?: string) => {
      for (const n of i === undefined ? ids.keys() : [i]) {
        if (acked.has(n)) continue;
        acked.add(n);
        store.ack(ids[n]!, error);
      }
    };
    return { store, sent, ids, ack, socket };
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

  it("takes another device's save for tabs saved here", () => {
    const { store, ack } = setup();
    store.fromServer([{ text: "a" }]);
    store.edit(0, "mine");
    store.flush();
    ack();
    store.fromServer([{ text: "theirs" }, { text: "added" }]);
    expect(store.snapshot().notes).toEqual([{ text: "theirs" }, { text: "added" }]);
  });

  it("keeps an edit sent on a dead socket over the server's older copy, and sends it again once on the new one", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "old" }]);
    store.edit(0, "new");
    store.flush();
    // Half-open: it "went out", and no ack comes.
    expect(sent).toEqual([{ type: "note", tab: 0, text: "new" }]);
    expect(store.unsaved()).toBe(true);
    store.disconnected();
    store.fromServer([{ text: "old" }]);
    expect(store.snapshot().notes).toEqual([{ text: "new" }]);
    expect(sent).toEqual([
      { type: "note", tab: 0, text: "new" },
      { type: "note", tab: 0, text: "new" },
    ]);
    store.flush();
    expect(sent).toHaveLength(2);
  });

  it("keeps a tab typed in during its save unsaved after the first ack, and saves the newer text", () => {
    const { store, sent, ack } = setup();
    store.fromServer([{ text: "" }]);
    store.edit(0, "hel");
    store.flush();
    store.edit(0, "hello");
    ack(0);
    expect(store.unsaved()).toBe(true);
    // Another device's copy, with the first save in it, doesn't overwrite the newer text.
    store.fromServer([{ text: "hel" }]);
    expect(store.snapshot().notes).toEqual([{ text: "hello" }]);
    expect(sent.at(-1)).toEqual({ type: "note", tab: 0, text: "hello" });
    ack();
    expect(store.unsaved()).toBe(false);
    expect(sent).toHaveLength(2);
  });

  it("doesn't send a tab again for another device's copy while its save is in flight", () => {
    const { store, sent, ack } = setup();
    store.fromServer([{ text: "a" }, { text: "b" }]);
    store.edit(0, "mine");
    store.flush();
    store.fromServer([{ text: "a" }, { text: "theirs" }]);
    expect(store.snapshot().notes).toEqual([{ text: "mine" }, { text: "theirs" }]);
    expect(sent).toEqual([{ type: "note", tab: 0, text: "mine" }]);
    ack();
    expect(store.unsaved()).toBe(false);
  });

  it("sends again after a slow_down, and leaves a note_refused alone until the next edit", () => {
    const { store, sent, ack } = setup();
    store.fromServer([]);
    store.edit(0, "x");
    store.flush();
    ack(0, "slow_down");
    expect(store.unsaved()).toBe(true);
    vi.advanceTimersByTime(SLOW_DOWN_RETRY_MS - 1);
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sent).toHaveLength(2);
    ack(1, "note_refused");
    vi.advanceTimersByTime(60_000);
    expect(sent).toHaveLength(2);
    expect(store.unsaved()).toBe(true);
    store.edit(0, "xy");
    store.flush();
    expect(sent.at(-1)).toEqual({ type: "note", tab: 0, text: "xy" });
  });

  it("sends nothing past a send that didn't go out, so tabs keep their order", () => {
    const { store, sent, socket } = setup();
    store.fromServer([]);
    socket.open = false;
    store.edit(1, "b");
    store.flush();
    expect(sent).toEqual([]);
    socket.open = true;
    store.flush();
    expect(sent).toEqual([
      { type: "note", tab: 0, text: "" },
      { type: "note", tab: 1, text: "b" },
    ]);
  });

  it("tells the server of deleting a tab whose first save is still in flight", () => {
    const { store, sent } = setup();
    store.fromServer([]);
    store.edit(0, "a");
    store.flush();
    store.remove(0);
    expect(sent).toEqual([
      { type: "note", tab: 0, text: "a" },
      { type: "noteDelete", tab: 0 },
    ]);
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

  it("sets a trimmed title, keeps it through edits and icon changes, and clears it when blank", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "a" }]);
    store.setTitle(0, "  Plan  ");
    expect(store.snapshot().notes).toEqual([{ text: "a", title: "Plan" }]);
    expect(sent).toEqual([{ type: "note", tab: 0, text: "a", title: "Plan" }]);
    store.edit(0, "ab");
    store.setIcon(0, "fire");
    expect(sent.at(-1)).toEqual({ type: "note", tab: 0, text: "ab", icon: "fire", title: "Plan" });
    store.setTitle(0, "   ");
    expect(sent.at(-1)).toEqual({ type: "note", tab: 0, text: "ab", icon: "fire" });
    store.setTitle(0, "x".repeat(100));
    expect(store.snapshot().notes[0]!.title).toHaveLength(40);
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

  it("moves a tab with its text, icon and title, and sends every tab whose position changed", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "a", icon: "ap" }, { text: "b" }, { text: "c", title: "C" }, { text: "d" }]);
    store.move(0, 2);
    expect(store.snapshot().notes).toEqual([{ text: "b" }, { text: "c", title: "C" }, { text: "a", icon: "ap" }, { text: "d" }]);
    expect(sent).toEqual([
      { type: "note", tab: 0, text: "b" },
      { type: "note", tab: 1, text: "c", title: "C" },
      { type: "note", tab: 2, text: "a", icon: "ap" },
    ]);
    store.move(3, 1);
    expect(store.snapshot().notes.map((n) => n.text)).toEqual(["b", "d", "c", "a"]);
    expect(sent.slice(3).map((m) => m.type === "note" && m.tab)).toEqual([1, 2, 3]);
  });

  it("ignores a move to the same place, out of range, or before the server's copy", () => {
    const { store, sent } = setup();
    store.move(0, 0);
    store.fromServer([{ text: "a" }, { text: "b" }]);
    store.move(1, 1);
    store.move(0, 2);
    store.move(-1, 0);
    expect(store.snapshot().notes.map((n) => n.text)).toEqual(["a", "b"]);
    expect(sent).toEqual([]);
  });

  it("keeps a move made while disconnected over the server's older copy, and sends it on reconnect", () => {
    const { store, sent } = setup();
    store.fromServer([{ text: "a" }, { text: "b" }]);
    store.disconnected();
    store.move(1, 0);
    expect(sent).toEqual([]);
    store.fromServer([{ text: "a" }, { text: "b" }]);
    expect(store.snapshot().notes.map((n) => n.text)).toEqual(["b", "a"]);
    expect(sent).toEqual([
      { type: "note", tab: 0, text: "b" },
      { type: "note", tab: 1, text: "a" },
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
