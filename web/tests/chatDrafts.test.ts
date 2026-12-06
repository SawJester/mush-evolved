import { describe, expect, it, vi } from "vitest";
import { createDraftStore } from "../src/chatDrafts.ts";

describe("createDraftStore", () => {
  it("returns undefined for channels with no draft", () => {
    const store = createDraftStore();
    expect(store.get("botany")).toBeUndefined();
  });

  it("stores text, height, and Post as target per channel", () => {
    const store = createDraftStore();
    store.set("botany", { text: "water the fern", height: 120, as: "p2" });
    store.set("research", { text: "start serum" });

    expect(store.get("botany")).toEqual({ text: "water the fern", height: 120, as: "p2" });
    expect(store.get("research")).toEqual({ text: "start serum" });
  });

  it("keeps the Post as choice with or without text, and drops an entry left empty", () => {
    const store = createDraftStore();
    store.set("botany", { as: "p2" });
    expect(store.get("botany")).toEqual({ text: "", as: "p2" });

    store.set("botany", { text: "hi" });
    expect(store.get("botany")).toEqual({ text: "hi", as: "p2" });

    store.set("botany", { text: "", as: undefined });
    expect(store.get("botany")).toBeUndefined();
  });

  it("clears only the text after a send, keeping dragged height and Post as", () => {
    const store = createDraftStore();
    store.set("botany", { text: "hi", height: 150, as: "p2" });
    store.clear("botany");
    expect(store.get("botany")).toEqual({ text: "", height: 150, as: "p2" });
  });

  it("isolates separate store instances", () => {
    const a = createDraftStore();
    const b = createDraftStore();
    a.set("botany", { text: "game A" });
    expect(b.get("botany")).toBeUndefined();
  });

  it("tells only the changed channel's subscribers, and only on a real change", () => {
    const store = createDraftStore();
    const botany = vi.fn();
    const research = vi.fn();
    store.subscribe("botany", botany);
    const stop = store.subscribe("research", research);
    store.set("botany", { text: "a" });
    store.set("botany", { text: "a" });
    expect(botany).toHaveBeenCalledTimes(1);
    expect(research).not.toHaveBeenCalled();
    stop();
    store.set("research", { text: "b" });
    expect(research).not.toHaveBeenCalled();
  });

  describe("restore (Edit on a failed send, #588)", () => {
    it("fills an empty composer with the text and its Post as target", () => {
      const store = createDraftStore();
      store.set("global", { height: 90 });
      store.restore("global", "spoofed hello", "p2");
      expect(store.get("global")).toEqual({ text: "spoofed hello", height: 90, as: "p2" });
    });

    it("appends after newer text instead of overwriting it", () => {
      const store = createDraftStore();
      store.set("global", { text: "typed since\n" });
      store.restore("global", "the failed one", undefined);
      expect(store.get("global")?.text).toBe("typed since\nthe failed one");
    });

    it("sets Post as back to the message's own sender, never leaving a spoof on", () => {
      const store = createDraftStore();
      store.set("global", { as: "p2" });
      store.restore("global", "as myself", undefined);
      expect(store.get("global")).toEqual({ text: "as myself" });
    });
  });
});
