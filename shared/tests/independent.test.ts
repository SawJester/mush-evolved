import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { INDEPENDENT } from "../src/modifiers/skills/unconcerned.ts";
import { stacksOf } from "../src/statuses.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, must, nextCycle, noCharacterModifiers, option, pickSkill, player, testConfig, withoutDrugs } from "./support.ts";

const base = noCharacterModifiers(testConfig());
const NEXT = DEFAULT_CONFIG.rooms.SICK_BAY![0]!;
const repair: Action = { type: "repair", equipment: "SICK_BAY:SHOWER" };
const toNext: Action = { type: "move", to: NEXT };
const toSickBay: Action = { type: "move", to: "SICK_BAY" };

/** p0 (Independent) alone in the sick bay with a broken shower; p1 in the room next door; p2, p3 in the refectory. */
function ship(): GameState {
  let s = withoutDrugs(createGame(makeSeats(4), base, 5));
  player(s, "p0").room = "SICK_BAY";
  player(s, "p1").room = NEXT;
  for (const id of ["p2", "p3"]) player(s, id).room = "REFECTORY";
  s = pickSkill(s, "p0", "unconcerned");
  s.equipment.SICK_BAY!.push({ id: "SICK_BAY:SHOWER", type: "SHOWER", broken: true });
  for (const id of ["p0", "p1"]) Object.assign(player(s, id), { ap: player(s, id).maxAp, mp: player(s, id).maxMp });
  return s;
}

const stacks = (s: GameState) => stacksOf(player(s, "p0"), INDEPENDENT);
const repairChance = (s: GameState) => option(s, "p0", repair)!.chance!;
const fixed = (s: GameState) => !s.equipment.SICK_BAY!.find((e) => e.id === "SICK_BAY:SHOWER")!.broken;

/** p0's repair with the first RNG seed that gives the wanted outcome. */
function repairUntil(s: GameState, success: boolean): GameState {
  for (let seed = 1; seed < 500; seed++) {
    const tried = structuredClone(s);
    tried.rng = seed;
    const next = must(applyAction(tried, "p0", repair));
    if (fixed(next) === success) return next;
  }
  throw new Error("no seed gave that outcome");
}

describe("Independent (unconcerned)", () => {
  it("pins the owner's number", () => {
    expect(base.independent.successFactor).toBe(1.25);
  });

  it("a cycle alone gives a private stack that multiplies the odds, compounded", () => {
    const s0 = ship();
    const odds = repairChance(s0);
    const s1 = nextCycle(s0);
    expect(stacks(s1)).toBe(1);
    expect(repairChance(s1)).toBeCloseTo(odds * 1.25);
    const s2 = nextCycle(s1);
    expect(stacks(s2)).toBe(2);
    expect(repairChance(s2)).toBeCloseTo(Math.min(0.99, odds * 1.25 ** 2));
    expect(viewFor(s2, "p0").statuses).toContain(INDEPENDENT);
    expect(viewFor(s2, "p0").statusCounts[INDEPENDENT]).toEqual({ kind: "stacks", count: 2 });
  });

  it("is private: nobody else sees the status or the stacks", () => {
    const s = nextCycle(nextCycle(ship()));
    for (const viewer of ["p1", "p2"]) {
      const text = JSON.stringify(viewFor(s, viewer));
      expect(text).not.toContain(INDEPENDENT);
    }
  });

  it("someone else gains nothing without the skill", () => {
    const s = nextCycle(ship());
    expect(stacksOf(player(s, "p1"), INDEPENDENT)).toBe(0);
  });

  it("someone entering the room ends every stack, and blocks the next one even after they leave", () => {
    const s = nextCycle(nextCycle(ship()));
    const met = must(applyAction(s, "p1", toSickBay));
    expect(stacks(met)).toBe(0);
    expect(viewFor(met, "p0").statuses).not.toContain(INDEPENDENT);
    const left = must(applyAction(met, "p1", toNext));
    expect(stacks(nextCycle(left))).toBe(0);
    // A full cycle alone after that gives a stack again.
    expect(stacks(nextCycle(nextCycle(left)))).toBe(1);
  });

  it("entering an occupied room ends every stack", () => {
    const s = nextCycle(ship());
    expect(stacks(must(applyAction(s, "p0", toNext)))).toBe(0);
  });

  it("sharing a room at the cycle change gives no stack", () => {
    const s = ship();
    player(s, "p1").room = "SICK_BAY";
    expect(stacks(nextCycle(s))).toBe(0);
    expect(stacks(nextCycle(nextCycle(s)))).toBe(0);
  });

  it("a dead body in the room doesn't count as company", () => {
    const s = ship();
    player(s, "p1").room = "SICK_BAY";
    killPlayer(s, player(s, "p1"), "assassinated");
    expect(stacks(nextCycle(s))).toBe(1);
  });

  it("a success at odds uses up every stack; a failure keeps them", () => {
    const s = nextCycle(nextCycle(ship()));
    expect(stacks(repairUntil(s, true))).toBe(0);
    expect(stacks(repairUntil(s, false))).toBe(2);
  });

  it("a sure action keeps the stacks: moving into an empty room", () => {
    const s = ship();
    player(s, "p1").room = "REFECTORY";
    const s1 = nextCycle(s);
    expect(option(s1, "p0", toNext)?.chance ?? 1).toBe(1);
    expect(stacks(must(applyAction(s1, "p0", toNext)))).toBe(1);
  });
});
