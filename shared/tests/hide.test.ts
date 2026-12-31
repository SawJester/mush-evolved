import { describe, expect, it } from "vitest";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { costOf, makeSeats, mustApply, offered, player, testConfig } from "./support.ts";

const config = testConfig({
  startItems: [
    { type: "wrench", room: "LABORATORY" },
    { type: "medikit", room: "LABORATORY" },
    { type: "wrench", room: "LABORATORY" },
    { type: "wrench", room: "LABORATORY" },
    { type: "wrench", room: "LABORATORY" },
    { type: "camera", room: "LABORATORY" },
  ],
});
const newGame = () => createGame(makeSeats(4), config, 7);

/** p0 and p1 in the lab; p0 carries item-1 and has hidden it. */
function hidden(): GameState {
  let s = newGame();
  for (const p of s.players) p.room = "LABORATORY";
  return mustApply(s, "p0", { type: "take", item: "item-1" }, { type: "hide", item: "item-1" });
}

const roomIds = (s: GameState, id: string) => viewFor(s, id).roomItems.map((i) => i.id);

describe("hide and search", () => {
  it("hides a carried item from everyone but the hider, and they keep seeing it as hidden", () => {
    const s = hidden();
    expect(player(s, "p0").ap).toBe(config.startAp - config.hide.cost.ap);
    expect(roomIds(s, "p0")).toContain("item-1");
    expect(viewFor(s, "p0").roomItems.find((i) => i.id === "item-1")?.hidden).toBe(true);
    expect(roomIds(s, "p1")).not.toContain("item-1");
    expect(JSON.stringify(viewFor(s, "p1"))).not.toContain("item-1\"");
  });

  it("offers nothing on others' hidden items and refuses them", () => {
    const s = hidden();
    const types = offered(s, "p1").map((a) => ("item" in a ? a.item : null));
    expect(types).not.toContain("item-1");
    const refused = applyAction(s, "p1", { type: "take", item: "item-1" });
    expect(refused.ok).toBe(false);
  });

  it("lets the hider take it back, as a normal take", () => {
    const s = mustApply(hidden(), "p0", { type: "take", item: "item-1" });
    expect(viewFor(s, "p0").inventory.map((i) => i.id)).toEqual(["item-1"]);
    expect(s.items.find((i) => i.id === "item-1")?.hiddenBy).toBeUndefined();
  });

  it("only offers hiding for items that can be dropped (not the camera)", () => {
    let s = newGame();
    s = mustApply(s, "p0", { type: "take", item: "item-2" });
    expect(offered(s, "p0")).toContainEqual({ type: "hide", item: "item-2" });
    expect(offered(s, "p0").some((a) => a.type === "hide" && a.item === "item-6")).toBe(false);
    expect(applyAction(s, "p0", { type: "hide", item: "item-6" }).ok).toBe(false);
  });

  it("hides an item on the floor of your room without picking it up", () => {
    const start = newGame();
    for (const p of start.players) p.room = "LABORATORY";
    expect(offered(start, "p0")).toContainEqual({ type: "hide", item: "item-2" });
    const s = mustApply(start, "p0", { type: "hide", item: "item-2" });
    expect(player(s, "p0").ap).toBe(config.startAp - config.hide.cost.ap);
    expect(s.items.find((i) => i.id === "item-2")).toMatchObject({ at: { kind: "room", id: "LABORATORY" }, hiddenBy: "p0" });
    expect(viewFor(s, "p0").inventory).toEqual([]);
    expect(roomIds(s, "p0")).toContain("item-2");
    expect(roomIds(s, "p1")).not.toContain("item-2");
  });

  it("won't hide a floor item in another room, one already hidden, or one someone else hid", () => {
    const away = newGame();
    player(away, "p0").room = "NEXUS_ROOM";
    expect(offered(away, "p0").some((a) => a.type === "hide")).toBe(false);
    expect(applyAction(away, "p0", { type: "hide", item: "item-2" }).ok).toBe(false);
    const s = hidden();
    expect(offered(s, "p0").some((a) => a.type === "hide" && a.item === "item-1")).toBe(false);
    expect(applyAction(s, "p0", { type: "hide", item: "item-1" }).ok).toBe(false);
    expect(offered(s, "p1").some((a) => a.type === "hide" && a.item === "item-1")).toBe(false);
    expect(applyAction(s, "p1", { type: "hide", item: "item-1" }).ok).toBe(false);
  });

  it("search finds every hidden item into free slots, the rest stay in the room, for 1 AP", () => {
    let s = newGame();
    for (const p of s.players) p.room = "LABORATORY";
    s = mustApply(s, "p0", { type: "take", item: "item-1" }, { type: "hide", item: "item-1" }, { type: "take", item: "item-2" }, { type: "hide", item: "item-2" });
    s = mustApply(s, "p1", { type: "take", item: "item-3" }, { type: "take", item: "item-4" }, { type: "take", item: "item-5" });
    expect(costOf(s, "p1", { type: "search" })).toEqual({ ap: config.search.cost.ap, mp: 0 });
    s = mustApply(s, "p1", { type: "search" });
    expect(s.items.filter((i) => i.hiddenBy !== undefined)).toEqual([]);
    expect(viewFor(s, "p1").inventory).toHaveLength(config.startInventorySlots ?? 3);
    expect(roomIds(s, "p2")).toEqual(expect.arrayContaining(["item-1", "item-2"]));
  });

  it("search finds hidden items for a free hand and fails quietly when there are none", () => {
    let s = hidden();
    s = mustApply(s, "p1", { type: "search" });
    expect(viewFor(s, "p1").inventory.map((i) => i.id)).toEqual(["item-1"]);
    const none = mustApply(newGame(), "p1", { type: "search" });
    const log = viewFor(none, "p1").log;
    expect(log).toContainEqual(expect.objectContaining({ key: "searchedNothing" }));
  });

  it("is always offered, whether or not anything is hidden", () => {
    expect(offered(newGame(), "p1")).toContainEqual({ type: "search" });
    expect(offered(hidden(), "p1")).toContainEqual({ type: "search" });
  });

  it("logs secretly: alone only the hider has it, with a witness the room does", () => {
    const setup = (witness: boolean) => {
      const g = newGame();
      for (const p of g.players) p.room = witness || p.id === "p0" ? "LABORATORY" : "CORRIDOR_A";
      return mustApply(g, "p0", { type: "take", item: "item-1" }, { type: "hide", item: "item-1" });
    };
    const seen = (s: GameState) => viewFor(s, "p1").log.some((e) => e.key === "hid");
    expect(viewFor(setup(false), "p0").log.some((e) => e.key === "hid")).toBe(true);
    expect(seen(setup(false))).toBe(false);
    expect(seen(setup(true))).toBe(true);
  });

  it("is refused during pre-selection", () => {
    const s = hidden();
    s.preselection = true;
    expect(applyAction(s, "p1", { type: "search" }).ok).toBe(false);
    expect(applyAction(s, "p0", { type: "take", item: "item-2" }).ok).toBe(true);
    expect(applyAction(mustApply(s, "p0", { type: "take", item: "item-2" }), "p0", { type: "hide", item: "item-2" }).ok).toBe(false);
  });

  it("cannot hide Schrödinger the cat", () => {
    const catConfig = testConfig({ startItems: [{ type: "body_cat", room: "LABORATORY" }] });
    const s = createGame(makeSeats(4), catConfig, 7);
    player(s, "p0").room = "LABORATORY";
    expect(offered(s, "p0").some((a) => a.type === "hide" && a.item === "item-1")).toBe(false);
    expect(applyAction(s, "p0", { type: "hide", item: "item-1" }).ok).toBe(false);
  });
});
