import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { applyAction, createGame, setCheat, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, must, nextCycle, offered, option, player, testConfig } from "./support.ts";

const ceasefire: Action = { type: "ceasefire" };
const endCeasefire: Action = { type: "end_ceasefire" };

function ship(room = "LABORATORY"): GameState {
  const s = createGame(makeSeats(4, "others"), testConfig(), 7, { p2: "mush" });
  for (const p of s.players) p.room = room;
  player(s, "p0").skills = ["diplomacy"];
  return s;
}

describe("Diplomat's Ceasefire", () => {
  it("works from the book slot too", () => {
    const s = ship();
    player(s, "p0").skills = [];
    player(s, "p0").bookSkill = "diplomacy";
    expect(applyAction(s, "p0", ceasefire).ok).toBe(true);
  });

  it("can be called again with the unlimitedAbilities cheat", () => {
    const s = must(applyAction(must(setCheat(ship(), "p0", "unlimitedAbilities", true)), "p0", ceasefire));
    player(s, "p0").room = "MEDLAB";
    expect(offered(s, "p0")).toContainEqual(ceasefire);
    expect(applyAction(s, "p0", ceasefire).ok).toBe(true);
  });

  it("pins the config numbers", () => {
    expect([DEFAULT_CONFIG.ceasefire.cost.ap, DEFAULT_CONFIG.ceasefire.durationCycles]).toEqual([1, 3]);
  });

  it("is offered only to a Diplomat (not Polymath, not in preselection) and works once per game", () => {
    const pre = createGame(makeSeats(3, "others"), testConfig({ preselection: true }), 7);
    player(pre, "p0").skills = ["diplomacy"];
    expect(offered(pre, "p0")).not.toContainEqual(ceasefire);
    expect(applyAction(pre, "p0", ceasefire).ok).toBe(false);

    const s = ship();
    player(s, "p1").skills = ["skilful"];
    expect(offered(s, "p0")).toContainEqual(ceasefire);
    expect(offered(s, "p1")).not.toContainEqual(ceasefire);
    expect(offered(s, "p2")).not.toContainEqual(ceasefire);
    expect(applyAction(s, "p1", ceasefire).ok).toBe(false);
    expect(applyAction(s, "p2", ceasefire).ok).toBe(false);

    const after = must(applyAction(s, "p0", ceasefire));
    expect(player(after, "p0").ap).toBe(player(s, "p0").ap - DEFAULT_CONFIG.ceasefire.cost.ap);
    expect(after.ceasefires.LABORATORY).toBe(DEFAULT_CONFIG.ceasefire.durationCycles);
    expect(player(after, "p0").ceasefireUsed).toBe(true);
    expect(offered(after, "p0")).not.toContainEqual(ceasefire);
    expect(after.log.some((l) => l.key === "ceasefire" && l.room === "LABORATORY")).toBe(true);

    // Still unusable after moving to another room or after expiry.
    const moved = must(applyAction(after, "p0", { type: "move", to: "CORRIDOR_A" }));
    expect(offered(moved, "p0")).not.toContainEqual(ceasefire);
    expect(applyAction(moved, "p0", ceasefire).ok).toBe(false);

    let expired = after;
    for (let i = 0; i < DEFAULT_CONFIG.ceasefire.durationCycles; i++) expired = nextCycle(expired);
    expect(expired.ceasefires.LABORATORY).toBeUndefined();
    expect(applyAction(expired, "p0", ceasefire).ok).toBe(false);
  });

  it("cannot be started in a room that already has an active ceasefire", () => {
    const s = ship();
    player(s, "p1").skills = ["diplomacy"];
    const active = must(applyAction(s, "p0", ceasefire));
    const before = JSON.stringify(active);
    const second = applyAction(active, "p1", ceasefire);
    expect(second.ok).toBe(false);
    expect(JSON.stringify(active)).toBe(before);
  });

  it("blocks all aggressive-tagged actions in the room, showing them disabled with ceasefire, while allowing non-aggressive ones and other rooms", () => {
    const s = ship();
    player(s, "p1").skills = ["sturdy", "torturer"];
    player(s, "p2").role = "mush";
    player(s, "p2").mushSkills = ["transfert", "disheartening_contact", "bacterial_contact", "nightmare"];
    player(s, "p2").spores = 1;
    s.contamination.p0 = 1;
    s.items.push({ id: "knife", type: "knife", at: { kind: "player", id: "p1" } });

    const active = must(applyAction(s, "p0", ceasefire));

    const blocked: Array<[string, Action]> = [
      ["p1", { type: "punch", target: "p0" }],
      ["p1", { type: "attack", weapon: "knife", target: "p0" }],
      ["p1", { type: "guard" }],
      ["p1", { type: "throw_out", target: "p0", to: "CORRIDOR_A" }],
      ["p1", { type: "interrogate", target: "p0" }],
      ["p2", { type: "spike", target: "p0" }],
      ["p2", { type: "body_transfer", target: "p0" }],
      ["p2", { type: "demoralize", target: "p0" }],
      ["p2", { type: "give_disease", target: "p0" }],
      ["p2", { type: "nightmare", target: "p0" }],
    ];
    for (const [actor, action] of blocked) {
      expect(offered(active, actor)).not.toContainEqual(action);
      expect(option(active, actor, action)?.lacks).toEqual(["ceasefire"]);
      expect(applyAction(active, actor, action).ok).toBe(false);
    }

    // When also short on AP, ceasefire stays the primary lack alongside ap.
    player(active, "p1").ap = 0;
    expect(option(active, "p1", { type: "punch", target: "p0" })?.lacks).toEqual(["ceasefire", "ap"]);
    player(active, "p1").ap = DEFAULT_CONFIG.startAp;

    // An aggressive action that fails validate for a hidden reason (no spores) stays hidden under a ceasefire.
    player(active, "p2").spores = 0;
    expect(option(active, "p2", { type: "spike", target: "p0" })).toBeUndefined();

    // Non-aggressive actions in the room still work.
    expect(applyAction(active, "p1", { type: "move", to: "CORRIDOR_A" }).ok).toBe(true);

    // Aggressive actions in another room still work.
    let otherRoom = must(applyAction(active, "p1", { type: "move", to: "CORRIDOR_A" }));
    otherRoom = must(applyAction(otherRoom, "p3", { type: "move", to: "CORRIDOR_A" }));
    expect(applyAction(otherRoom, "p1", { type: "guard" }).ok).toBe(true);
  });

  it("persists for 3 cycles even if the diplomat leaves or dies, then expires", () => {
    const s = ship();
    let cur = must(applyAction(s, "p0", ceasefire));
    cur = must(applyAction(cur, "p0", { type: "move", to: "CORRIDOR_A" }));
    killPlayer(cur, player(cur, "p0"), "other");
    expect(cur.ceasefires.LABORATORY).toBe(3);
    expect(applyAction(cur, "p1", { type: "punch", target: "p2" }).ok).toBe(false);

    cur = nextCycle(cur);
    expect(cur.ceasefires.LABORATORY).toBe(2);
    expect(applyAction(cur, "p1", { type: "punch", target: "p2" }).ok).toBe(false);

    cur = nextCycle(cur);
    expect(cur.ceasefires.LABORATORY).toBe(1);
    expect(applyAction(cur, "p1", { type: "punch", target: "p2" }).ok).toBe(false);

    cur = nextCycle(cur);
    expect(cur.ceasefires.LABORATORY).toBeUndefined();
    expect(applyAction(cur, "p1", { type: "punch", target: "p2" }).ok).toBe(true);
  });

  it("keeps ceasefireUsed on the body across Body Transfer", () => {
    const s = ship();
    player(s, "p1").skills = ["diplomacy"];
    player(s, "p2").role = "mush";
    player(s, "p2").mushSkills = ["transfert"];
    s.contamination.p0 = 1;
    // p0 uses ceasefire in LABORATORY, then moves to CORRIDOR_A so p2 can transfer there.
    let cur = must(applyAction(s, "p0", ceasefire));
    cur = must(applyAction(cur, "p0", { type: "move", to: "CORRIDOR_A" }));
    cur = must(applyAction(cur, "p2", { type: "move", to: "CORRIDOR_A" }));
    // p2 transfers into p0's used body -> cannot use ceasefire.
    cur = must(applyAction(cur, "p2", { type: "body_transfer", target: "p0" }));
    expect(player(cur, "p0").mind).toBe("p2");
    expect(player(cur, "p0").ceasefireUsed).toBe(true);
    expect(applyAction(cur, "p0", ceasefire).ok).toBe(false);
    // p0's original mind (now in p2's body) has not used ceasefire on that body; if it had diplomacy it could,
    // and p1 (fresh Diplomat body) can still use ceasefire once the room's expires.
    expect(player(cur, "p2").ceasefireUsed).toBeUndefined();
  });

  it("lets only the Diplomat's body end its own active Ceasefire, free, instant and from any room, with a public line there", () => {
    const s = ship();
    player(s, "p1").skills = ["diplomacy"];
    expect(offered(s, "p0")).not.toContainEqual(endCeasefire);
    expect(applyAction(s, "p0", endCeasefire).ok).toBe(false);

    let cur = must(applyAction(s, "p0", ceasefire));
    expect(offered(cur, "p0")).toContainEqual(endCeasefire);
    expect(offered(cur, "p1")).not.toContainEqual(endCeasefire);
    const before = JSON.stringify(cur);
    expect(applyAction(cur, "p1", endCeasefire).ok).toBe(false);
    expect(JSON.stringify(cur)).toBe(before);

    cur = must(applyAction(cur, "p0", { type: "move", to: "CORRIDOR_A" }));
    expect(option(cur, "p0", endCeasefire)?.cost).toEqual({ ap: 0, mp: 0 });
    const ap = player(cur, "p0").ap;
    const ended = must(applyAction(cur, "p0", endCeasefire));
    expect(ended.ceasefires.LABORATORY).toBeUndefined();
    expect(player(ended, "p0").ap).toBe(ap);
    expect(player(ended, "p0").ceasefireRoom).toBeUndefined();
    expect(player(ended, "p0").queue ?? []).toEqual([]);
    expect(ended.log.some((l) => l.key === "ceasefireEnded" && l.room === "LABORATORY")).toBe(true);
    expect(offered(ended, "p0")).not.toContainEqual(endCeasefire);
    expect(offered(ended, "p0")).not.toContainEqual(ceasefire);
    expect(applyAction(ended, "p2", { type: "move", to: "CORRIDOR_A" }).ok).toBe(true);
    expect(applyAction(ended, "p1", { type: "punch", target: "p3" }).ok).toBe(true);
  });

  it("can't end another Diplomat's later Ceasefire in the same room once its own has run out", () => {
    const s = ship();
    player(s, "p1").skills = ["diplomacy"];
    let cur = must(applyAction(s, "p0", ceasefire));
    for (let i = 0; i < DEFAULT_CONFIG.ceasefire.durationCycles; i++) cur = nextCycle(cur);
    expect(player(cur, "p0").ceasefireRoom).toBeUndefined();
    cur = must(applyAction(cur, "p1", ceasefire));
    expect(offered(cur, "p0")).not.toContainEqual(endCeasefire);
    expect(applyAction(cur, "p0", endCeasefire).ok).toBe(false);
    expect(offered(cur, "p1")).toContainEqual(endCeasefire);
  });

  it("keeps the right to end it on the body across Body Transfer", () => {
    const s = ship();
    player(s, "p2").role = "mush";
    player(s, "p2").mushSkills = ["transfert"];
    s.contamination.p0 = 1;
    let cur = must(applyAction(s, "p0", ceasefire));
    cur = must(applyAction(cur, "p0", { type: "move", to: "CORRIDOR_A" }));
    cur = must(applyAction(cur, "p2", { type: "move", to: "CORRIDOR_A" }));
    cur = must(applyAction(cur, "p2", { type: "body_transfer", target: "p0" }));
    expect(offered(cur, "p0")).toContainEqual(endCeasefire);
    expect(offered(cur, "p2")).not.toContainEqual(endCeasefire);
  });

  it("hides roomCeasefire from other rooms and the dead, and keeps ceasefireUsed private", () => {
    const s = ship();
    let cur = must(applyAction(s, "p0", ceasefire));
    cur = must(applyAction(cur, "p2", { type: "move", to: "CORRIDOR_A" }));
    killPlayer(cur, player(cur, "p3"), "other");

    expect(viewFor(cur, "p0").roomCeasefire).toBe(3);
    expect(viewFor(cur, "p1").roomCeasefire).toBe(3);
    expect(viewFor(cur, "p2").roomCeasefire).toBeNull();
    expect(viewFor(cur, "p3").roomCeasefire).toBeNull();

    expect(viewFor(cur, "p0").you.ceasefireUsed).toBe(true);
    expect(JSON.stringify(viewFor(cur, "p1"))).not.toContain("ceasefireUsed");
    expect(viewFor(cur, "p0").you.ceasefireRoom).toBe("LABORATORY");
    expect(JSON.stringify(viewFor(cur, "p1"))).not.toContain("ceasefireRoom");
  });
});
