import { describe, expect, it } from "vitest";
import { addDisease, diseaseTrackerCycleChange, removeDisease } from "../src/diseases.ts";
import { createGame } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

// Owner, 2026-12-02: a disease that wears off naturally can't be caught again for 2 cycles, silently, from any source.
function ship(): GameState {
  return createGame(makeSeats(4), testConfig(), 0);
}

/** Advances the cycle and runs only the disease trackers, so no other cycle-change roll can add or remove a disease. */
function tick(s: GameState): void {
  s.cycle += 1;
  diseaseTrackerCycleChange(s);
}

/** Gives p0 `name` with one cycle left, then ticks so it wears off. */
function wearOff(s: GameState, name: string): void {
  const p = player(s, "p0");
  addDisease(s, p, name);
  p.diseaseTrackers.find((t) => t.name === name)!.duration = 1;
  tick(s);
  expect(p.modifiers).not.toContain(name);
}

describe("immunity after a disease wears off", () => {
  it("lasts 2 cycles", () => {
    expect(testConfig().diseases.cureImmunityCycles).toBe(2);
  });

  it("blocks catching the same disease again for that many cycles, then lets it back", () => {
    const s = ship();
    const p = player(s, "p0");
    wearOff(s, "flu_disease");
    for (let i = 0; i < s.config.diseases.cureImmunityCycles; i++) {
      const logBefore = s.log.length;
      addDisease(s, p, "flu_disease");
      expect(p.modifiers).not.toContain("flu_disease");
      expect(s.log.length).toBe(logBefore);
      if (i < s.config.diseases.cureImmunityCycles - 1) tick(s);
    }
    tick(s);
    expect(p.diseaseImmunity).toBeUndefined();
    addDisease(s, p, "flu_disease");
    expect(p.modifiers).toContain("flu_disease");
  });

  it("only covers the disease that wore off", () => {
    const s = ship();
    wearOff(s, "flu_disease");
    addDisease(s, player(s, "p0"), "cold_disease");
    expect(player(s, "p0").modifiers).toContain("cold_disease");
  });

  it("blocks a delayed fruit disease that lands in the window", () => {
    const s = ship();
    const p = player(s, "p0");
    wearOff(s, "flu_disease");
    p.pendingDiseases = [{ id: "flu_disease", atCycle: s.cycle + 1 }];
    tick(s);
    expect(p.modifiers).not.toContain("flu_disease");
    expect(p.pendingDiseases).toBeUndefined();
  });

  it("is not given by a cure", () => {
    const s = ship();
    const p = player(s, "p0");
    addDisease(s, p, "flu_disease");
    removeDisease(s, p, "flu_disease");
    expect(p.diseaseImmunity).toBeUndefined();
    addDisease(s, p, "flu_disease");
    expect(p.modifiers).toContain("flu_disease");
  });

  it("is not given by an injury that wears off", () => {
    const s = ship();
    wearOff(s, "stiff_neck_injury");
    expect(player(s, "p0").diseaseImmunity).toBeUndefined();
  });
});
