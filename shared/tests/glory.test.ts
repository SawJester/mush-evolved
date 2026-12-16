// Glory's ledger (#542; rules-design.md "Glory"): grantGlory's two ledgers, sealed gains, settlement at the end, and
// what reaches the views.

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { manoeuvre } from "../src/actions/takeoff.ts";
import { fireCycle } from "../src/fire.ts";
import { emptyGlory, grantGlory, grantGlorySplit, settleGlory } from "../src/glory.ts";
import { INVERTEBRATE_SHELL_ITEM } from "../src/itemIds.ts";
import { launchShip } from "../src/launch.ts";
import { swapMinds } from "../src/mind.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { lostPlace, patrolShip } from "../src/patrol.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameConfig, GameState, GloryCause } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, player, testConfig } from "./support.ts";

// Test-only causes, spread over the real config: one of each team, a sealed one and a character-limited one.
const HUMAN = "TEST_HUMAN" as GloryCause;
const MUSH = "TEST_MUSH" as GloryCause;
const BOTH = "CYCLE_HUMAN" as GloryCause;
const SEALED = "TEST_SEALED" as GloryCause;
const CHUN = "TEST_CHUN" as GloryCause;
const glory = {
  ...DEFAULT_CONFIG.glory,
  [HUMAN]: { points: 2, team: "human", scope: "perso" },
  [MUSH]: { points: 3, team: "mush", scope: "perso" },
  [SEALED]: { points: 16, team: "human", scope: "perso", sealed: true },
  [CHUN]: { points: 5, team: "human", scope: "all", character: "chun" },
} as GameConfig["glory"];

/** p0 Mush, p1–p3 human. */
function ship(): GameState {
  return createGame(makeSeats(4), testConfig({ glory }), 1, { p0: "mush" });
}

const pts = (s: GameState, cause: GloryCause) => s.config.glory[cause].points;

/** Ends the game with no glory of the ending's own (#546, gloryEnding.test.ts): a human win can't pay `MUSH_VICTORY`. */
const endWithoutEndingGlory = (s: GameState) => endGame(s, "humans", "humans_dead");

describe("glory config", () => {
  it("has CYCLE_HUMAN at +1 for both teams", () => {
    expect(DEFAULT_CONFIG.glory.CYCLE_HUMAN).toEqual({ points: 1, team: "both", scope: "all" });
  });
});

describe("grantGlory", () => {
  it("starts everyone at nothing", () => {
    for (const p of ship().players) expect(p.glory).toEqual(emptyGlory());
  });

  it("a human cause to a human raises both ledgers and its tally", () => {
    const s = ship();
    grantGlory(s, HUMAN, "p1");
    grantGlory(s, HUMAN, "p1");
    expect(player(s, "p1").glory).toEqual({ score: 2 * pts(s, HUMAN), asHuman: 2 * pts(s, HUMAN), byCause: { [HUMAN]: { n: 2, points: 2 * pts(s, HUMAN) } }, sealed: {} });
  });

  it("a human cause to a Mush reaches only their human ledger, with no byCause entry", () => {
    const s = ship();
    grantGlory(s, HUMAN, "p0");
    expect(player(s, "p0").glory).toEqual({ score: 0, asHuman: pts(s, HUMAN), byCause: {}, sealed: {} });
  });

  it("a `humans` grant reaches living Mush on their human ledger only, even for a both cause", () => {
    const s = ship();
    grantGlory(s, BOTH, "humans");
    expect(player(s, "p0").glory).toEqual({ score: 0, asHuman: pts(s, BOTH), byCause: {}, sealed: {} });
    for (const id of ["p1", "p2", "p3"]) expect(player(s, id).glory.score).toBe(pts(s, BOTH));
  });

  it("a both cause to `all` raises everyone's score and human ledger", () => {
    const s = ship();
    grantGlory(s, BOTH, "all");
    for (const p of s.players) expect(p.glory).toEqual({ score: pts(s, BOTH), asHuman: pts(s, BOTH), byCause: { [BOTH]: { n: 1, points: pts(s, BOTH) } }, sealed: {} });
  });

  it("a Mush cause reaches the Mush's score only, never a human ledger, and nothing for a human", () => {
    const s = ship();
    grantGlory(s, MUSH, "mush");
    grantGlory(s, MUSH, "p1");
    expect(player(s, "p0").glory).toEqual({ score: pts(s, MUSH), asHuman: 0, byCause: { [MUSH]: { n: 1, points: pts(s, MUSH) } }, sealed: {} });
    expect(player(s, "p1").glory).toEqual(emptyGlory());
  });

  it("the dead and unclaimed bodies get nothing", () => {
    const s = ship();
    player(s, "p1").alive = false;
    player(s, "p2").unclaimed = true;
    grantGlory(s, BOTH, "all");
    grantGlory(s, HUMAN, "p1");
    expect(player(s, "p1").glory).toEqual(emptyGlory());
    expect(player(s, "p2").glory).toEqual(emptyGlory());
    expect(player(s, "p3").glory.score).toBe(pts(s, BOTH));
  });

  it("a character cause reaches only that character", () => {
    const s = ship();
    player(s, "p1").character = "chun";
    grantGlory(s, CHUN, "all");
    expect(player(s, "p1").glory.score).toBe(pts(s, CHUN));
    for (const id of ["p0", "p2", "p3"]) expect(player(s, id).glory).toEqual(emptyGlory());
  });

  it("does nothing in pre-selection or once ended", () => {
    const pre = ship();
    pre.preselection = true;
    grantGlory(pre, BOTH, "all");
    const ended = ship();
    endWithoutEndingGlory(ended);
    grantGlory(ended, BOTH, "all");
    for (const s of [pre, ended]) for (const p of s.players) expect(p.glory).toEqual(emptyGlory());
  });

  it("a single-player game earns glory like any other", () => {
    const s = createGame(makeSeats(4, "others"), testConfig({ glory, mushCount: 1 }), 1, { p1: "mush" });
    grantGlory(s, BOTH, "p0");
    expect(player(s, "p0").glory.score).toBe(pts(s, BOTH));
  });
});

describe("sealed glory", () => {
  it("stays out of the score, the human ledger and every view until the end", () => {
    const s = ship();
    grantGlory(s, SEALED, "p1");
    grantGlory(s, HUMAN, "p1", { sealed: true });
    const p1 = player(s, "p1");
    expect([p1.glory.score, p1.glory.asHuman, p1.glory.byCause]).toEqual([0, 0, {}]);
    expect(p1.glory.sealed).toEqual({ [SEALED]: { n: 1, points: pts(s, SEALED) }, [HUMAN]: { n: 1, points: pts(s, HUMAN) } });
    expect(viewFor(s, "p1").you.glory).toEqual({ score: 0, asHuman: 0 });
    expect(viewFor(s, "p1").crew).toBeNull();
  });

  it("is folded into score and byCause, marked, by endGame, and shown in crew", () => {
    const s = ship();
    grantGlory(s, HUMAN, "p1");
    grantGlory(s, HUMAN, "p1", { sealed: true });
    grantGlory(s, SEALED, "p1");
    endWithoutEndingGlory(s);
    const p1 = player(s, "p1").glory;
    const total = 2 * pts(s, HUMAN) + pts(s, SEALED);
    expect(p1).toEqual({
      score: total,
      asHuman: pts(s, HUMAN),
      byCause: { [HUMAN]: { n: 2, points: 2 * pts(s, HUMAN), sealed: pts(s, HUMAN) }, [SEALED]: { n: 1, points: pts(s, SEALED), sealed: pts(s, SEALED) } },
      sealed: {},
    });
    for (const id of ["p0", "p2"]) expect(viewFor(s, id).crew!.find((c) => c.id === "p1")!.glory).toEqual({ score: total, byCause: p1.byCause });
  });

  it("settling twice changes nothing", () => {
    const s = ship();
    grantGlory(s, SEALED, "p1");
    settleGlory(s);
    const once = structuredClone(player(s, "p1").glory);
    settleGlory(s);
    expect(player(s, "p1").glory).toEqual(once);
  });
});

describe("launch abandoning the last human", () => {
  // Before the fix, the last death ended it as humans_dead and launchShip called endGame again to overwrite that.
  it("ends the game once, as ship_destroyed, and settles glory", () => {
    const s = ship();
    for (const id of ["p1", "p2", "p3"]) player(s, id).room = lostPlace(id);
    grantGlory(s, MUSH, "p0", { sealed: true });
    launchShip(s, player(s, "p0"), "sol");
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
    expect(player(s, "p0").glory.byCause[MUSH]).toEqual({ n: 1, points: pts(s, MUSH), sealed: pts(s, MUSH) });
    expect(player(s, "p0").glory.sealed).toEqual({});
    expect(() => endGame(s, "mush", "ship_destroyed")).toThrow();
  });

  it("a rough manoeuvre that wrecks both the patrol ship and the hull ends the game once as ship_destroyed", () => {
    const s = createGame(makeSeats(2), testConfig({ glory, patrol: { ...DEFAULT_CONFIG.patrol, cleanChance: 0 } }), 1, { p0: "mush" });
    s.ship.hull = 1;
    s.patrolShips.PATROL_SHIP_A_0!.armor = 1;
    player(s, "p1").room = "PATROL_SHIP_A_0";
    manoeuvre(s, player(s, "p1"), patrolShip("PATROL_SHIP_A_0")!);
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
  });

  it("a fire breaking an invertebrate shell that kills the last human stops before rolling hull destruction", () => {
    const s = createGame(
      makeSeats(2),
      testConfig({
        glory,
        fire: { ...DEFAULT_CONFIG.fire, spreadChance: 0, breakChance: 1, hullChance: 1, hullDamage: [10, 10] },
      }),
      1,
      { p0: "mush" },
    );
    s.ship.hull = 1;
    s.fires.push("LABORATORY");
    player(s, "p0").room = "BRIDGE";
    player(s, "p1").room = "LABORATORY";
    player(s, "p1").hp = 1;
    s.items.push({ id: "shell-1", type: INVERTEBRATE_SHELL_ITEM, at: { kind: "room", id: "LABORATORY" } });
    fireCycle(s, false);
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "humans_dead"]);
  });
});

describe("glory while comatose (blind)", () => {
  it("hides `you.glory` while comatose during play, and shows it again once awake or ended", () => {
    const s = ship();
    grantGlory(s, HUMAN, "p1");
    player(s, "p1").comaUntil = s.cycle + 2;
    expect(viewFor(s, "p1").you.glory).toBeNull();
    expect(JSON.stringify(viewFor(s, "p1"))).not.toContain(`"asHuman"`);

    endWithoutEndingGlory(s);
    expect(viewFor(s, "p1").you.glory).toEqual({ score: pts(s, HUMAN), asHuman: pts(s, HUMAN) });
    expect(viewFor(s, "p1").crew!.find((c) => c.id === "p1")!.glory.score).toBe(pts(s, HUMAN));
  });
});

describe("glory per mind", () => {
  it("follows the player through a Transfer", () => {
    const s = ship();
    grantGlory(s, MUSH, "p0");
    grantGlory(s, HUMAN, "p1");
    const [g0, g1] = [structuredClone(player(s, "p0").glory), structuredClone(player(s, "p1").glory)];
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p1").glory).toEqual(g0);
    expect(player(s, "p0").glory).toEqual(g1);
  });

  it("an old snapshot without glory loads with everyone at nothing", () => {
    const s = ship();
    const { config: _config, ...raw } = structuredClone(s);
    for (const p of raw.players) delete (p as Partial<typeof p>).glory;
    expect(normalizeGame(raw, {}).players.map((p) => p.glory)).toEqual(s.players.map(() => emptyGlory()));
  });
});

describe("glory gain log lines (#549)", () => {
  const gloryLines = (s: GameState, id: string) => viewFor(s, id).log.filter((e) => e.key === "gloryGained");

  it("logs a private line for each unsealed real-score gain, visible only to its receiver", () => {
    const s = ship();
    for (const p of s.players) p.room = "REFECTORY";
    grantGlory(s, HUMAN, "p1");
    const p1Lines = gloryLines(s, "p1");
    expect(p1Lines).toHaveLength(1);
    expect(p1Lines[0]!.kind).toBe("private");
    expect(p1Lines[0]!.params).toEqual({ gloryCause: HUMAN, points: pts(s, HUMAN) });
    for (const id of ["p0", "p2", "p3"]) expect(gloryLines(s, id)).toEqual([]);
  });

  it("logs each receiver's split share on grantGlorySplit", () => {
    const s = createGame(makeSeats(4), testConfig({ glory, mushCount: 2 }), 1, { p0: "mush", p1: "mush" });
    grantGlorySplit(s, "HULL_LOST", s.players.filter((p) => p.role === "mush"));
    expect(gloryLines(s, "p0").map((e) => e.params)).toEqual([{ gloryCause: "HULL_LOST", points: 3 }]);
    expect(gloryLines(s, "p1").map((e) => e.params)).toEqual([{ gloryCause: "HULL_LOST", points: 3 }]);
    for (const id of ["p2", "p3"]) expect(gloryLines(s, id)).toEqual([]);
  });

  it("logs CYCLE_HUMAN too, to each receiver, when stat lines are on (owner, 2026-12-15)", () => {
    const s = ship();
    s.config = { ...s.config, statLogs: true };
    grantGlory(s, "CYCLE_HUMAN", "all");
    const lines = s.log.filter((e) => e.key === "gloryGained");
    expect(lines).toHaveLength(s.players.length);
    for (const e of lines) expect(e.params).toEqual({ gloryCause: "CYCLE_HUMAN", points: 1 });
  });

  it("logs nothing for human-ledger-only gains on a Mush", () => {
    const s = ship();
    grantGlory(s, HUMAN, "humans");
    grantGlory(s, HUMAN, "p0");
    expect(gloryLines(s, "p0")).toEqual([]);
    for (const id of ["p1", "p2", "p3"]) expect(gloryLines(s, id)).toHaveLength(1);
  });

  it("logs nothing for sealed gains, neither on grant nor on settlement", () => {
    const s = ship();
    grantGlory(s, SEALED, "p1");
    grantGlory(s, HUMAN, "p1", { sealed: true });
    expect(s.log.filter((e) => e.key === "gloryGained")).toEqual([]);
    endWithoutEndingGlory(s);
    expect(s.log.filter((e) => e.key === "gloryGained")).toEqual([]);
  });
});
