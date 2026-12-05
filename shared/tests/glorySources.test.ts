// Glory's cycle and Mush sources (#543; rules-design.md "Glory"): +1 per cycle, spores and conversions credited to the
// Mush who gave them, deaths and Chun's split among the living Mush, Mushicide, and the serum's sealed +16.

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { grantGlorySplit } from "../src/glory.ts";
import { contaminate } from "../src/infection.ts";
import { ANTI_MUSH_SERUM_ITEM, CAT_ITEM } from "../src/itemIds.ts";
import { swapMinds } from "../src/mind.ts";
import { createGame, newCycle, viewFor } from "../src/rules.ts";
import { triggerRoomTrap } from "../src/traps.ts";
import type { GameState, GloryCause, PlayerId } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, must, mustApply, noCharacterModifiers, player, testConfig } from "./support.ts";

const ROOM = "LABORATORY";

/** p0 and p1 Mush, p2–p5 human, everyone in the lab; no character traits (Chun's immunity), plenty of AP. */
function ship(seats = 6, mush: PlayerId[] = ["p0", "p1"]): GameState {
  const s = createGame(makeSeats(seats), noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50, mushCount: mush.length })), 7, Object.fromEntries(mush.map((id) => [id, "mush"])));
  for (const p of s.players) p.room = ROOM;
  return s;
}

const pts = (cause: GloryCause) => DEFAULT_CONFIG.glory[cause].points;
const score = (s: GameState, id: PlayerId) => player(s, id).glory.score;
const tally = (s: GameState, id: PlayerId, cause: GloryCause) => player(s, id).glory.byCause[cause];
/** Contamination one short of conversion. */
const nearlyConverted = (s: GameState, id: PlayerId) => {
  s.contamination[id] = DEFAULT_CONFIG.infection.capacity - 1;
};

describe("glory config (#543)", () => {
  it("pins the decided numbers", () => {
    const g = DEFAULT_CONFIG.glory;
    expect([g.CYCLE_HUMAN.points, g.INFECT.points, g.NEW_MUSH.points, g.HUMAN_DEAD.points, g.CHUN_DEAD.points, g.MUSHICIDE.points, g.MUSH_CURED.points]).toEqual([1, 2, 24, 12, 12, 3, 16]);
    expect([g.INFECT.team, g.NEW_MUSH.team, g.HUMAN_DEAD.team, g.CHUN_DEAD.team, g.MUSHICIDE.team, g.MUSH_CURED.team]).toEqual(["mush", "mush", "mush", "mush", "human", "human"]);
    expect(g.MUSH_CURED.sealed).toBe(true);
  });
});

describe("each cycle", () => {
  it("gives every active living player +1 on both ledgers, whatever the role", () => {
    const s = must(newCycle(ship()));
    for (const p of s.players) expect(p.glory).toMatchObject({ score: pts("CYCLE_HUMAN"), asHuman: pts("CYCLE_HUMAN") });
  });

  it("gives nothing to the dead or the inactive", () => {
    const s = ship();
    player(s, "p2").alive = false;
    player(s, "p3").inactivity = "inactive";
    const after = must(newCycle(s));
    expect([score(after, "p2"), score(after, "p3"), score(after, "p4")]).toEqual([0, 0, pts("CYCLE_HUMAN")]);
  });
});

describe("grantGlorySplit", () => {
  it("splits evenly, gives the leftover to `leftoverTo`, and skips the dead and other teams", () => {
    const s = ship(8, ["p0", "p1", "p2", "p3", "p4"]);
    player(s, "p4").alive = false; // 4 living Mush: 24 / 4 = 6 each
    grantGlorySplit(s, "NEW_MUSH", s.players);
    expect(["p0", "p1", "p2", "p3", "p4", "p5"].map((id) => score(s, id))).toEqual([6, 6, 6, 6, 0, 0]);
    player(s, "p3").alive = false; // 3 living Mush: 12 / 3 = 4 each
    grantGlorySplit(s, "HUMAN_DEAD", s.players, player(s, "p0"));
    expect(["p0", "p1", "p2"].map((id) => tally(s, id, "HUMAN_DEAD")?.points)).toEqual([4, 4, 4]);
  });

  it("an uneven split gives each leftover point to a different Mush, or all of it to `leftoverTo`", () => {
    const s = ship(8, ["p0", "p1", "p2", "p3", "p4"]); // 12 / 5 = 2, 2 left over
    grantGlorySplit(s, "HUMAN_DEAD", s.players);
    const got = ["p0", "p1", "p2", "p3", "p4"].map((id) => score(s, id));
    expect(got.reduce((a, b) => a + b)).toBe(12);
    expect(got.filter((n) => n === 3)).toHaveLength(2);
    expect(got.filter((n) => n === 2)).toHaveLength(3);

    const t = ship(8, ["p0", "p1", "p2", "p3", "p4"]);
    grantGlorySplit(t, "HUMAN_DEAD", t.players, player(t, "p3"));
    expect(["p0", "p1", "p2", "p3", "p4"].map((id) => score(t, id))).toEqual([2, 2, 2, 4, 2]);
  });

  it("is deterministic for a seed", () => {
    const run = () => {
      const s = ship(8, ["p0", "p1", "p2", "p3", "p4"]);
      grantGlorySplit(s, "HUMAN_DEAD", s.players);
      return s.players.map((p) => p.glory.score);
    };
    expect(run()).toEqual(run());
  });
});

describe("spores and conversion", () => {
  it("a spike gives the spiker +2 per spore, Mush score only", () => {
    const s = ship();
    player(s, "p0").spores = 1;
    const after = mustApply(s, "p0", { type: "spike", target: "p2" });
    expect(player(after, "p0").glory).toEqual({ score: pts("INFECT"), asHuman: 0, byCause: { INFECT: { n: 1, points: pts("INFECT") } }, sealed: {} });
    expect(score(after, "p1")).toBe(0);
  });

  it("a converting spike splits +24 among the Mush who were already Mush, the leftover to the spiker", () => {
    const s = ship(8, ["p0", "p1", "p2", "p3", "p4"]); // 5 Mush: 4 each, 4 left over to p0
    player(s, "p0").spores = 1;
    nearlyConverted(s, "p5");
    const after = mustApply(s, "p0", { type: "spike", target: "p5" });
    expect(player(after, "p5").role).toBe("mush");
    expect(score(after, "p5")).toBe(0);
    expect(tally(after, "p0", "NEW_MUSH")?.points).toBe(8);
    expect(["p1", "p2", "p3", "p4"].map((id) => tally(after, id, "NEW_MUSH")?.points)).toEqual([4, 4, 4, 4]);
    expect(score(after, "p0")).toBe(8 + pts("INFECT"));
  });

  it("a convert keeps the glory they earned as a human", () => {
    const s = must(newCycle(ship()));
    nearlyConverted(s, "p2");
    contaminate(s, player(s, "p2"));
    expect(player(s, "p2").glory).toMatchObject({ score: pts("CYCLE_HUMAN"), asHuman: pts("CYCLE_HUMAN") });
  });

  it("a conversion with no known giver splits it all with nobody favoured beyond the leftover", () => {
    const s = ship();
    nearlyConverted(s, "p2");
    contaminate(s, player(s, "p2"));
    expect(score(s, "p0") + score(s, "p1")).toBe(pts("NEW_MUSH"));
    expect([score(s, "p0"), score(s, "p1")]).toEqual([12, 12]);
  });

  it("a trap credits whoever set it", () => {
    const s = ship();
    Object.assign(player(s, "p1"), { mushSkills: ["trapper"], spores: 1 });
    const trapped = mustApply(s, "p1", { type: "trap_room" });
    expect(trapped.trapSetBy[ROOM]).toBe(player(s, "p1").mind);
    triggerRoomTrap(trapped, player(trapped, "p2"), ROOM);
    expect([score(trapped, "p0"), score(trapped, "p1")]).toEqual([0, pts("INFECT")]);
    expect(trapped.trapSetBy[ROOM]).toBeUndefined();
  });

  it("spiked food credits each spore's cook", () => {
    const s = ship();
    s.items.push({ id: "i-banana", type: "fruit_banana", at: { kind: "room", id: ROOM } });
    for (const id of ["p0", "p1"]) Object.assign(player(s, id), { mushSkills: ["fungus_cook"], spores: 2 });
    let t = mustApply(s, "p0", { type: "fungal_cuisine", item: "i-banana" });
    t = mustApply(t, "p1", { type: "fungal_cuisine", item: "i-banana" });
    expect(t.items.find((i) => i.id === "i-banana")?.sporedBy).toEqual([player(s, "p0").mind, player(s, "p1").mind]);
    t = mustApply(t, "p2", { type: "consume", item: "i-banana" });
    expect([score(t, "p0"), score(t, "p1")]).toEqual([pts("INFECT"), pts("INFECT")]);
  });

  it("the infected cat credits whoever infected it", () => {
    const s = createGame(makeSeats(6), noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50, mushCount: 2, schrodinger: { ...DEFAULT_CONFIG.schrodinger, caress: { ...DEFAULT_CONFIG.schrodinger.caress, injuryChance: 1 } } })), 7, { p0: "mush", p1: "mush" });
    for (const p of s.players) p.room = ROOM;
    s.items.push({ id: "cat", type: CAT_ITEM, at: { kind: "player", id: "p1" } });
    player(s, "p1").spores = 1;
    let t = mustApply(s, "p1", { type: "mush_caress", item: "cat" });
    expect(t.items.find((i) => i.id === "cat")?.mushBy).toBe(player(s, "p1").mind);
    t.items.find((i) => i.id === "cat")!.at = { kind: "player", id: "p2" };
    t = mustApply(t, "p2", { type: "caress", item: "cat" });
    expect([score(t, "p0"), score(t, "p1")]).toEqual([0, pts("INFECT")]);
  });

  it("credits the giver's mind after a Transfer, and nobody once the giver is cured or dead", () => {
    const s = ship();
    const giver = player(s, "p0").mind;
    swapMinds(s, player(s, "p0"), player(s, "p5"));
    contaminate(s, player(s, "p2"), 1, [giver]);
    expect([score(s, "p0"), score(s, "p5")]).toEqual([0, pts("INFECT")]);

    player(s, "p5").alive = false;
    contaminate(s, player(s, "p3"), 1, [giver]);
    expect(score(s, "p5")).toBe(pts("INFECT"));
  });

  it("nothing for a spore an immune human shrugs off", () => {
    const s = ship();
    player(s, "p2").immuneUntil = s.cycle + 1;
    contaminate(s, player(s, "p2"), 1, [player(s, "p0").mind]);
    expect(score(s, "p0")).toBe(0);
  });
});

describe("deaths", () => {
  it("a human's death splits +12 among the living Mush, whatever the cause", () => {
    const s = ship();
    killPlayer(s, player(s, "p2"), "starvation");
    expect([score(s, "p0"), score(s, "p1")]).toEqual([6, 6]);
    for (const id of ["p3", "p4", "p5"]) expect(score(s, id)).toBe(0);
  });

  it("Chun's death pays the human death and Chun's on top", () => {
    const s = ship();
    player(s, "p2").character = "chun";
    killPlayer(s, player(s, "p2"), "starvation");
    expect([tally(s, "p0", "HUMAN_DEAD")?.points, tally(s, "p0", "CHUN_DEAD")?.points]).toEqual([6, 6]);
  });

  it("a Mush death pays the Mush nothing; a human's killing blow on a Mush earns them +3", () => {
    const s = ship();
    killPlayer(s, player(s, "p0"), "beaten", player(s, "p2"));
    expect(score(s, "p1")).toBe(0);
    expect(player(s, "p2").glory).toMatchObject({ score: pts("MUSHICIDE"), asHuman: pts("MUSHICIDE") });
    killPlayer(s, player(s, "p3"), "beaten", player(s, "p1"));
    expect(tally(s, "p1", "MUSHICIDE")).toBeUndefined();
  });

  it("Mushicide is sealed when NERON doesn't announce the death, so the score can't reveal the role", () => {
    const s = ship();
    s.bios.death_announcements = false;
    killPlayer(s, player(s, "p0"), "beaten", player(s, "p2"));
    expect(player(s, "p2").glory).toMatchObject({ score: 0, asHuman: 0, sealed: { MUSHICIDE: { n: 1, points: pts("MUSHICIDE") } } });
  });

  it("the last human's death still pays before the game ends, with the Mush victory on top (#546)", () => {
    const s = ship(4);
    killPlayer(s, player(s, "p2"), "starvation");
    killPlayer(s, player(s, "p3"), "starvation");
    expect(s.phase).toBe("ended");
    const each = pts("HUMAN_DEAD") + pts("MUSH_VICTORY");
    expect([score(s, "p0"), score(s, "p1")]).toEqual([each, each]);
  });
});

describe("the serum", () => {
  it("curing a Mush gives the vaccinator +16, sealed until the end", () => {
    const s = ship();
    s.items.push({ id: "serum", type: ANTI_MUSH_SERUM_ITEM, at: { kind: "player", id: "p2" } });
    const after = mustApply(s, "p2", { type: "vaccinate", target: "p0" });
    expect(player(after, "p2").glory).toMatchObject({ score: 0, asHuman: 0, sealed: { MUSH_CURED: { n: 1, points: pts("MUSH_CURED") } } });
    expect(viewFor(after, "p2").you.glory).toEqual({ score: 0, asHuman: 0 });
    endGame(after, "humans", "sol");
    expect(tally(after, "p2", "MUSH_CURED")).toEqual({ n: 1, points: pts("MUSH_CURED"), sealed: pts("MUSH_CURED") });
  });

  it("vaccinating a human earns nothing", () => {
    const s = ship();
    s.items.push({ id: "serum", type: ANTI_MUSH_SERUM_ITEM, at: { kind: "player", id: "p2" } });
    const after = mustApply(s, "p2", { type: "vaccinate", target: "p3" });
    expect(player(after, "p2").glory.sealed).toEqual({});
  });
});
