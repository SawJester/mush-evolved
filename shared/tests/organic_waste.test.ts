import { describe, expect, it } from "vitest";
import { CORPSE_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { applyAction, createGame } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, player, testConfig } from "./support.ts";

// Owner, 2026-12-05: a Chef's Cook (never Express cook) turns a corpse into Organic waste, eaten like a ration with the
// original's stats.
const config = testConfig({ startItems: [{ type: "microwave", room: "REFECTORY" }], cook: { dirtyChance: 0 } });

function ship(): GameState {
  const s = createGame(makeSeats(3), config, 1, { p0: "human", p1: "mush", p2: "human" });
  player(s, "p0").room = "REFECTORY";
  player(s, "p0").skills.push("cook"); // Chef
  player(s, "p1").room = "REFECTORY";
  player(s, "p2").alive = false;
  s.items.push({ id: "body", type: CORPSE_ITEM, at: { kind: "room", id: "REFECTORY" }, of: "p2" });
  return s;
}

describe("cooking a corpse into Organic waste", () => {
  it("pins the original's Organic waste stats", () => {
    expect(ITEM_TYPES.organic_scraps.consume).toEqual({ ap: 6, satiety: 16, morale: -4 });
    expect(ITEM_TYPES.organic_scraps.cook).toBeUndefined();
    expect(ITEM_TYPES.organic_scraps.perishable).toBeFalsy();
  });

  it("a Chef's Cook turns a reachable corpse into Organic waste in their inventory, no longer anyone's body", () => {
    const s = ship();
    expect(offered(s, "p0")).toContainEqual({ type: "cook", item: "body" });
    const after = mustApply(s, "p0", { type: "cook", item: "body" });
    const item = after.items.find((i) => i.id === "body")!;
    expect(item).toMatchObject({ type: "organic_scraps", at: { kind: "player", id: "p0" } });
    expect(item.of).toBeUndefined();
    expect(player(after, "p0").stats.corpses_cooked).toBe(1);
    expect(player(after, "p0").ap).toBe(player(s, "p0").ap - config.cook.cost.ap);
    expect(after.log.at(-1)).toMatchObject({ key: "cooked", params: { item: "organic_scraps" } });
  });

  it("is not offered to someone without the Chef skill, and is refused", () => {
    const s = ship();
    expect(player(s, "p1").skills).not.toContain("cook");
    expect(offered(s, "p1")).not.toContainEqual({ type: "cook", item: "body" });
    expect(applyAction(s, "p1", { type: "cook", item: "body" })).toEqual({ ok: false, error: "illegal_action" });
  });

  it("Express cook never works on a corpse, even for a Chef with a charged microwave", () => {
    const s = ship();
    s.items.push({ id: "r1", type: "uncooked_ration", at: { kind: "room", id: "REFECTORY" } });
    expect(offered(s, "p0")).toContainEqual({ type: "express_cook", item: "r1" });
    expect(offered(s, "p0")).not.toContainEqual({ type: "express_cook", item: "body" });
    expect(applyAction(s, "p0", { type: "express_cook", item: "body" })).toEqual({ ok: false, error: "illegal_action" });
  });

  it("is not offered outside a cook room, and is refused there", () => {
    const s = ship();
    player(s, "p0").room = "LABORATORY";
    s.items[s.items.length - 1]!.at = { kind: "player", id: "p0" };
    expect(offered(s, "p0")).not.toContainEqual({ type: "cook", item: "body" });
    expect(applyAction(s, "p0", { type: "cook", item: "body" })).toEqual({ ok: false, error: "illegal_action" });
  });

  it("eating it gives +6 AP, +16 satiety and -4 morale", () => {
    const s = mustApply(ship(), "p0", { type: "cook", item: "body" });
    const p = player(s, "p0");
    p.ap = 0;
    p.satiety = 0;
    p.morale = 10;
    const after = mustApply(s, "p0", { type: "consume", item: "body" });
    expect(player(after, "p0")).toMatchObject({ ap: 6, satiety: 16, morale: 6 });
    expect(after.items.some((i) => i.id === "body")).toBe(false);
  });
});
