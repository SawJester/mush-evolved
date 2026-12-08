// Per-mind gameplay statistics ledger (#565, part of #562): sparse map, single writer (`recordStat`),
// Transfer behavior, normalizer default, and endgame-only visibility.

import { describe, expect, it } from "vitest";
import { swapMinds, swapSeats } from "../src/mind.ts";
import { normalizeGame } from "../src/normalizeState.ts";
import { createGame, seatViewFor, viewFor } from "../src/rules.ts";
import { recordStat } from "../src/stats.ts";
import type { GameState, StatId } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, player, testConfig } from "./support.ts";

const STAT: StatId = "placeholder";
const OTHER = "other_stat" as StatId;

/** p0 Mush, p1–p3 human. */
function ship(): GameState {
  return createGame(makeSeats(4), testConfig(), 1, { p0: "mush" });
}

describe("recordStat", () => {
  it("starts everyone with an empty sparse map", () => {
    for (const p of ship().players) expect(p.stats).toEqual({});
  });

  it("increments by 1 by default or by custom n, keeping untouched keys omitted", () => {
    const s = ship();
    const p1 = player(s, "p1");
    recordStat(s, p1, STAT);
    recordStat(s, p1, STAT, 3);
    for (const bad of [0, -1, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      recordStat(s, p1, OTHER, bad);
      recordStat(s, p1, STAT, bad);
    }
    expect(p1.stats).toEqual({ [STAT]: 4 });
    expect(Object.keys(p1.stats)).toEqual([STAT]);
  });

  it("counts across both roles (human and Mush)", () => {
    const s = ship();
    recordStat(s, player(s, "p0"), STAT, 2);
    recordStat(s, player(s, "p1"), STAT, 5);
    expect(player(s, "p0").stats).toEqual({ [STAT]: 2 });
    expect(player(s, "p1").stats).toEqual({ [STAT]: 5 });
  });

  it("counts in single-player games", () => {
    const s = createGame(makeSeats(4, "others"), testConfig({ mushCount: 1 }), 1, { p1: "mush" });
    recordStat(s, player(s, "p0"), STAT, 3);
    recordStat(s, player(s, "p1"), STAT, 1);
    expect(player(s, "p0").stats).toEqual({ [STAT]: 3 });
    expect(player(s, "p1").stats).toEqual({ [STAT]: 1 });
  });

  it("counts during pre-selection", () => {
    const s = ship();
    s.preselection = true;
    recordStat(s, player(s, "p1"), STAT, 2);
    expect(player(s, "p1").stats).toEqual({ [STAT]: 2 });
  });

  it("is a no-op once the game has ended", () => {
    const s = ship();
    recordStat(s, player(s, "p1"), STAT, 2);
    endGame(s, "humans", "humans_dead");
    recordStat(s, player(s, "p1"), STAT, 5);
    recordStat(s, player(s, "p2"), STAT);
    expect(player(s, "p1").stats).toEqual({ [STAT]: 2 });
    expect(player(s, "p2").stats).toEqual({});
  });

  it("is a no-op on an unclaimed body (#529)", () => {
    const s = ship();
    player(s, "p2").unclaimed = true;
    recordStat(s, player(s, "p2"), STAT, 4);
    expect(player(s, "p2").stats).toEqual({});
  });
});

describe("Transfer and seat swaps", () => {
  it("follows the mind through a Transfer (swapMinds)", () => {
    const s = ship();
    recordStat(s, player(s, "p0"), STAT, 7);
    recordStat(s, player(s, "p1"), STAT, 2);
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p0").stats).toEqual({ [STAT]: 2 });
    expect(player(s, "p1").stats).toEqual({ [STAT]: 7 });
  });

  it("stays with the character on swapSeats (SEAT_FIELDS unchanged)", () => {
    const s = ship();
    recordStat(s, player(s, "p0"), STAT, 7);
    recordStat(s, player(s, "p1"), STAT, 2);
    swapSeats(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p0").stats).toEqual({ [STAT]: 7 });
    expect(player(s, "p1").stats).toEqual({ [STAT]: 2 });
  });
});

describe("normalizer", () => {
  it("defaults missing stats to {} and preserves existing stats", () => {
    const s = ship();
    recordStat(s, player(s, "p1"), STAT, 6);
    const raw = JSON.parse(JSON.stringify(s));
    delete raw.players[0].stats;
    const normalized = normalizeGame(raw, {});
    expect(normalized.players[0]!.stats).toEqual({});
    expect(normalized.players[1]!.stats).toEqual({ [STAT]: 6 });
  });
});

describe("visibility", () => {
  it("is absent from every view before the game ends (own view and others)", () => {
    const s = ship();
    recordStat(s, player(s, "p0"), STAT, 111_111);
    recordStat(s, player(s, "p1"), STAT, 222_222);
    for (const p of s.players) {
      const v = viewFor(s, p.id);
      const sv = seatViewFor(s, p.id);
      expect("stats" in v.you).toBe(false);
      expect("stats" in sv.you).toBe(false);
      expect(v.crew).toBeNull();
      for (const other of v.players) expect("stats" in other).toBe(false);
      const json = JSON.stringify(v);
      expect(json).not.toContain("111111");
      expect(json).not.toContain("222222");
    }
  });

  it("is revealed on every crew entry once the game has ended, and never on you or players", () => {
    const s = ship();
    recordStat(s, player(s, "p0"), STAT, 3);
    recordStat(s, player(s, "p1"), STAT, 8);
    endGame(s, "humans", "humans_dead");
    for (const viewer of s.players) {
      const v = viewFor(s, viewer.id);
      expect("stats" in v.you).toBe(false);
      for (const other of v.players) expect("stats" in other).toBe(false);
      expect(v.crew).not.toBeNull();
      expect(v.crew!.find((c) => c.id === "p0")?.stats).toEqual({ [STAT]: 3 });
      expect(v.crew!.find((c) => c.id === "p1")?.stats).toEqual({ [STAT]: 8 });
      expect(v.crew!.find((c) => c.id === "p2")?.stats).toEqual({});
    }
  });
});
