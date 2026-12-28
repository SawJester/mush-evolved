import { describe, expect, it } from "vitest";
import { makeHuman } from "../src/cheats.ts";
import { CLEAN_EXTRACTION, cleanExtractionTotal } from "../src/cleanExtraction.ts";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { contaminate, cure } from "../src/infection.ts";
import { joinShip } from "../src/preselection.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { stacksOf } from "../src/statuses.ts";
import type { Action, GameState, PlayerState } from "../src/types.ts";
import { makeSeats, must, mustApply, noAlternates, player, testConfig } from "./support.ts";

// Owner, 2026-12-27 (#917): the alpha Mush share stacks that each make one spore extraction clean. Nobody starts
// contaminated any more.
const extract: Action = { type: "extract_spore" };
const { cleanExtraction } = DEFAULT_CONFIG.spores;
const config = testConfig({ spores: { cleanExtraction } });

/** `n` players, `mush` of them Mush, launched without pre-selection. */
const launch = (n: number, mush: number, seed = 3): GameState => createGame(makeSeats(n), { ...config, mushCount: mush }, seed);

/** The same through pre-selection: `n` players join a ship of `n` seats. */
function preselected(n: number, mush: number, seed = 3): GameState {
  let s = createGame([], noAlternates({ ...config, preselection: { ...PRESELECTION, seats: n, mushCount: mush } }), seed);
  for (const seat of makeSeats(n)) s = must(joinShip(s, seat));
  expect(s.preselection).toBe(false);
  return s;
}

const stacks = (p: PlayerState) => stacksOf(p, CLEAN_EXTRACTION);
/** Each alpha's stacks, most first; nobody else may have any. */
function shares(s: GameState): number[] {
  for (const p of s.players) if (!p.alpha) expect(stacks(p)).toBe(0);
  return s.players.filter((p) => p.alpha).map(stacks).sort((a, b) => b - a);
}

/** p0 is the only Mush, with `n` stacks, in a room with p1. */
function mushWith(n: number): GameState {
  const s = createGame(makeSeats(4), config, 5, { p0: "mush" });
  for (const p of s.players) Object.assign(p, { room: "LABORATORY", modifiers: [] });
  if (n > 0) player(s, "p0").statusStacks[CLEAN_EXTRACTION] = n;
  return s;
}

describe("Clean extraction stacks at Mush selection", () => {
  it("are 1 from 5.5 humans per Mush and 2 from 7", () => {
    expect(cleanExtraction).toEqual([{ humansPerMush: 5.5, stacks: 1 }, { humansPerMush: 7, stacks: 2 }]);
  });

  it("total what the table says for each number of players", () => {
    const total = (players: number, mush: number) => cleanExtractionTotal(config, players - mush, mush);
    expect([10, 11, 12, 13, 14, 15, 16].map((n) => total(n, 2))).toEqual([0, 0, 0, 1, 1, 1, 2]);
    expect([5, 6, 7, 8, 16].map((n) => total(n, 1))).toEqual([0, 0, 1, 2, 2]);
    expect(total(5, 0)).toBe(0);
  });

  for (const [label, start] of [["at launch without pre-selection", launch], ["when pre-selection ends", preselected]] as const) {
    it(`are shared between the alpha Mush, ${label}`, () => {
      expect(shares(start(12, 2))).toEqual([0, 0]);
      expect(shares(start(13, 2))).toEqual([1, 0]);
      expect(shares(start(16, 2))).toEqual([1, 1]);
      expect(shares(start(7, 1))).toEqual([1]);
      expect(shares(start(8, 1))).toEqual([2]);
      expect(shares(start(16, 1))).toEqual([2]);
    });

    it(`leave every human at contamination 0, ${label}`, () => {
      for (let seed = 1; seed <= 10; seed++) expect(start(16, 2, seed).contamination).toEqual({});
    });
  }

  it("give the odd one to either alpha, at random", () => {
    const lucky = new Set<boolean>();
    for (let seed = 1; seed <= 30; seed++) {
      const [first] = launch(13, 2, seed).players.filter((p) => p.alpha);
      lucky.add(stacks(first!) === 1);
    }
    expect(lucky.size).toBe(2);
  });

  it("move no other roll and write no line", () => {
    const quiet = testConfig({ mushCount: 2 });
    const a = createGame(makeSeats(13), { ...config, mushCount: 2 }, 5);
    const b = createGame(makeSeats(13), quiet, 5);
    for (const p of a.players) p.statusStacks = {};
    expect({ ...a, config: null }).toEqual({ ...b, config: null });
  });

  it("don't count unclaimed bodies", () => {
    let s = createGame([], noAlternates({ ...config, preselection: { ...PRESELECTION, seats: 16, mushCount: 2 } }), 3);
    const seats = makeSeats(16);
    for (const seat of seats.slice(0, 15)) s = must(joinShip(s, seat));
    // Three left: 13 players once the last one joins and fills the ship.
    s.config = { ...s.config, preselection: { ...s.config.preselection!, seats: 13 } };
    for (const id of ["p12", "p13", "p14"]) player(s, id).unclaimed = true;
    s = must(joinShip(s, seats[15]!));
    expect(s.preselection).toBe(false);
    expect(shares(s)).toEqual([1, 0]);
  });
});

describe("Extracting with a Clean extraction stack", () => {
  it("uses one stack and stays clean, then gets dirty once they are gone", () => {
    let s = mustApply(mushWith(1), "p0", extract);
    expect([player(s, "p0").spores, stacks(player(s, "p0")), player(s, "p0").statuses]).toEqual([1, 0, []]);
    s = mustApply(s, "p0", extract);
    expect([player(s, "p0").spores, player(s, "p0").statuses]).toEqual([2, ["dirty"]]);
  });

  it("uses one while already dirty, and stays dirty", () => {
    const s = mushWith(2);
    player(s, "p0").statuses.push("dirty");
    const after = mustApply(s, "p0", extract);
    expect([stacks(player(after, "p0")), player(after, "p0").statuses]).toEqual([1, ["dirty"]]);
  });

  it("doesn't kill a Mush whose injury kills on getting dirty", () => {
    for (const [n, alive] of [[1, true], [0, false]] as const) {
      const s = mushWith(n);
      player(s, "p0").modifiers.push("third_degree_90_injury");
      expect(player(mustApply(s, "p0", extract), "p0").alive).toBe(alive);
    }
  });

  it("is witnessed as before, with a line of its own", () => {
    const seen = (n: number) => viewFor(mustApply(mushWith(n), "p0", extract), "p1").log.map((l) => l.key).filter((k) => k.startsWith("sporeExtracted"));
    expect([seen(1), seen(0)]).toEqual([["sporeExtractedClean"], ["sporeExtracted"]]);
  });
});

describe("Keeping and losing Clean extraction stacks", () => {
  it("a Transfer moves them with the mind; the body's other stacks stay", () => {
    const s = mushWith(2);
    player(s, "p0").mushSkills.push("transfert");
    player(s, "p0").statusStacks.cold_blooded = 3;
    s.contamination.p1 = 1;
    const after = mustApply(s, "p0", { type: "body_transfer", target: "p1" });
    expect(player(after, "p0").statusStacks).toEqual({ cold_blooded: 3 });
    expect(player(after, "p1").statusStacks).toEqual({ [CLEAN_EXTRACTION]: 2 });
  });

  it("a cure ends them, and converting again gives none back", () => {
    const s = mushWith(2);
    const p = player(s, "p0");
    cure(s, p);
    expect(p.statusStacks).toEqual({});
    contaminate(s, p, s.config.infection.capacity);
    expect([p.role, p.statusStacks]).toEqual(["mush", {}]);
  });

  it("the cheat that makes a Mush human ends them too", () => {
    const p = player(mushWith(2), "p0");
    makeHuman(p, 1);
    expect(p.statusStacks).toEqual({});
  });

  it("a human converted during the game gets none", () => {
    const s = mushWith(0);
    contaminate(s, player(s, "p1"), s.config.infection.capacity);
    expect([player(s, "p1").role, player(s, "p1").statusStacks]).toEqual(["mush", {}]);
  });
});

describe("Who sees Clean extraction stacks", () => {
  it("only their holder, other Mush in the room included", () => {
    const s = mushWith(2);
    player(s, "p2").role = "mush";
    const own = viewFor(s, "p0");
    expect(own.statuses).toContain(CLEAN_EXTRACTION);
    expect(own.statusCounts[CLEAN_EXTRACTION]).toEqual({ kind: "stacks", count: 2 });
    const bare = mushWith(0);
    player(bare, "p2").role = "mush";
    for (const id of ["p1", "p2", "p3"]) expect(viewFor(s, id)).toEqual(viewFor(bare, id));
    expect(viewFor(mustApply(mustApply(s, "p0", extract), "p0", extract), "p0").statuses).not.toContain(CLEAN_EXTRACTION);
  });
});
