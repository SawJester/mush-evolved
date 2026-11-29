import { describe, expect, it } from "vitest";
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

  it("drops `as` when the draft text is empty or whitespace-only", () => {
    const store = createDraftStore();
    store.set("botany", { as: "p2" });
    expect(store.get("botany")).toBeUndefined();

    store.set("botany", { text: "   ", as: "p2" });
    expect(store.get("botany")).toEqual({ text: "   " });

    store.set("botany", { text: "hi", as: "p2" });
    expect(store.get("botany")?.as).toBe("p2");

    store.set("botany", { text: "" });
    expect(store.get("botany")).toBeUndefined();
  });

  it("keeps dragged height when text is emptied or cleared, while dropping `as`", () => {
    const store = createDraftStore();
    store.set("botany", { text: "hi", height: 150, as: "p2" });
    store.clear("botany");
    expect(store.get("botany")).toEqual({ text: "", height: 150 });
  });

  it("isolates separate store instances", () => {
    const a = createDraftStore();
    const b = createDraftStore();
    a.set("botany", { text: "game A" });
    expect(b.get("botany")).toBeUndefined();
  });
});
