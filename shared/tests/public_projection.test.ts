import { describe, expect, it } from "vitest";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, offered, option, player, testConfig } from "./support.ts";

// Alien Holographic TV (owner, 2026-11-29): Public projection, +3 morale once per viewer per TV.
const ROOM = "REFECTORY";
const OTHER = "LABORATORY";

function ship(): GameState {
  const s = createGame(makeSeats(4), testConfig(), 9);
  for (const p of s.players) {
    p.room = ROOM;
    p.morale = 5;
  }
  player(s, "p3").room = OTHER;
  s.items.push({ id: "tv", type: "alien_holographic_tv", at: { kind: "room", id: ROOM } });
  return s;
}
const project = { type: "public_projection", item: "tv" } as const;
const morale = (s: GameState) => s.players.map((p) => p.morale);
const said = (s: GameState, id: string, key: string) => viewFor(s, id).log.some((e) => e.key === key);

describe("Alien Holographic TV", () => {
  it("pins the owner's numbers", () => {
    const c = testConfig();
    expect([c.holoTv.cost.ap, c.holoTv.morale]).toEqual([2, 3]);
    expect(ITEM_TYPES.alien_holographic_tv).toMatchObject({ canBreak: true, repairChance: 0.03 });
  });

  it("gives every living person in the room, the user included, +3 morale once; a public line; reachable from the floor", () => {
    const s = ship();
    player(s, "p1").role = "mush";
    expect(option(s, "p0", { type: "public_projection" })).toMatchObject({ cost: { ap: s.config.holoTv.cost.ap } });
    const after = mustApply(s, "p0", project);
    const m = s.config.holoTv.morale;
    expect(morale(after)).toEqual([5 + m, 5 + m, 5 + m, 5]);
    expect(player(after, "p0").ap).toBe(player(s, "p0").ap - s.config.holoTv.cost.ap);
    expect(after.log.find((e) => e.key === "publicProjection")).toMatchObject({ room: ROOM, visibleTo: "all" });
    expect(said(after, "p3", "publicProjection")).toBe(false);
  });

  it("can be shown again: those who saw it get 'already saw this show' privately, newcomers gain", () => {
    const once = mustApply(ship(), "p0", project);
    player(once, "p3").room = ROOM;
    const twice = mustApply(once, "p1", project);
    const m = once.config.holoTv.morale;
    expect(morale(twice)).toEqual([5 + m, 5 + m, 5 + m, 5 + m]);
    const already = twice.log.filter((e) => e.key === "alreadySawShow").map((e) => e.visibleTo);
    expect(already).toEqual([["p0"], ["p1"], ["p2"]]);
    expect(said(twice, "p3", "alreadySawShow")).toBe(false);
  });

  it("gives a newcomer the same lines whether or not a roommate had seen the show (#867)", () => {
    const newcomerLines = (seenBy: string[]) => {
      const s = ship();
      s.items.find((i) => i.id === "tv")!.watchedBy = seenBy;
      const after = mustApply(s, "p0", project);
      return viewFor(after, "p2").log.map((e) => ({ key: e.key, params: e.params }));
    };
    const nobodyHad = newcomerLines([]);
    expect(nobodyHad).toContainEqual({ key: "gainMorale", params: { amount: testConfig().holoTv.morale } });
    expect(newcomerLines(["p1"])).toEqual(nobodyHad);
  });

  it("each TV keeps its own audience", () => {
    const s = mustApply(ship(), "p0", project);
    s.items.push({ id: "tv2", type: "alien_holographic_tv", at: { kind: "room", id: ROOM } });
    const m = s.config.holoTv.morale;
    expect(player(mustApply(s, "p0", { type: "public_projection", item: "tv2" }), "p0").morale).toBe(5 + 2 * m);
  });

  it("shows 'seen' only to those who saw it, never who else did", () => {
    const s = ship();
    player(s, "p1").room = OTHER;
    const after = mustApply(s, "p0", project);
    player(after, "p1").room = ROOM;
    const tvFor = (id: string) => viewFor(after, id).roomItems.find((i) => i.id === "tv")!;
    expect(tvFor("p0").seen).toBe(true);
    expect(tvFor("p1").seen).toBeUndefined();
    expect(JSON.stringify(viewFor(after, "p1"))).not.toContain("watchedBy");
    expect(JSON.stringify(viewFor(after, "p0"))).not.toContain("watchedBy");
  });

  it("isn't offered without a reachable working TV; refusing leaves state unchanged", () => {
    const s = ship();
    expect(offered(s, "p3").some((a) => a.type === "public_projection")).toBe(false);
    expect(applyAction(s, "p3", project)).toEqual({ ok: false, error: "illegal_action" });
    s.items.find((i) => i.id === "tv")!.broken = true;
    expect(offered(s, "p0").some((a) => a.type === "public_projection")).toBe(false);
    expect(option(s, "p0", { type: "repair", item: "tv" })?.chance).toBeCloseTo(0.03);
  });
});
