import { describe, expect, it } from "vitest";
import { actionSuccessRate } from "../src/modifiers.ts";
import { createGame } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

// Owner, 2026-11-28: every working wrench and alien bottle opener carried multiplies the odds of the actions Engineer
// points pay for by `repair.wrenchFactor`, stacking with each other.
function ship(...types: string[]): GameState {
  const s = createGame(makeSeats(2, "others"), testConfig(), 3);
  types.forEach((type, n) => s.items.push({ id: `t${n}`, type, at: { kind: "player", id: "p0" } }));
  return s;
}
const rate = (s: GameState, action: Action) => actionSuccessRate(0.2, { state: s, actor: player(s, "p0"), action, tags: [] });

const ENGINEER_ACTIONS: Action[] = [
  { type: "repair", equipment: "x" },
  { type: "dismantle", item: "x" },
  { type: "reinforce", item: "x" },
  { type: "repair_hull", item: "x" },
  { type: "renovate", equipment: "x" },
];

describe("wrench and alien bottle opener", () => {
  it("multiply every Engineer-point action's odds once per tool carried", () => {
    const f = testConfig().repair.wrenchFactor;
    for (const action of ENGINEER_ACTIONS) {
      expect(rate(ship(), action)).toBeCloseTo(0.2);
      expect(rate(ship("wrench"), action)).toBeCloseTo(0.2 * f);
      expect(rate(ship("alien_can_opener"), action)).toBeCloseTo(0.2 * f);
      expect(rate(ship("wrench", "wrench", "alien_can_opener"), action)).toBeCloseTo(0.2 * f ** 3);
    }
  });

  it("don't help other actions, and broken ones or ones on the floor don't count", () => {
    expect(rate(ship("wrench", "alien_can_opener"), { type: "sabotage", equipment: "x" })).toBeCloseTo(0.2);
    const s = ship("wrench", "alien_can_opener");
    s.items[s.items.length - 1]!.broken = true;
    s.items[s.items.length - 2]!.at = { kind: "room", id: player(s, "p0").room };
    expect(rate(s, ENGINEER_ACTIONS[0]!)).toBeCloseTo(0.2);
  });
});
