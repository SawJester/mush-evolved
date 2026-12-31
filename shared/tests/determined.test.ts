// Determined (skill `persistent`), reworked 2026-12-20 (owner): once a day, free and instant, Determination gives the
// private `determination` status; the next action with odds below 99% rolls at 99% and uses it up.

import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { MAX_ROLLED_CHANCE } from "../src/modifiers.ts";
import { nextFloat } from "../src/rng.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, must, nextDay, noCharacterModifiers, offered, option, player, testConfig } from "./support.ts";

const determine: Action = { type: "become_determined" };
const punch: Action = { type: "punch", target: "p1" };

function ship(): GameState {
  const s = createGame(makeSeats(3), noCharacterModifiers(testConfig({ punch: { successChance: 0.4, dirtyChance: 0 } })), 7);
  for (const p of s.players) p.room = "LABORATORY";
  player(s, "p0").skills = ["persistent"];
  return s;
}

/** Sets the state's `rng` so its first `nextFloat` lands in `[lo, hi)`. */
function rollIn(s: GameState, lo: number, hi: number): GameState {
  for (let rng = 1; rng < 50_000; rng++) {
    const [f] = nextFloat(rng);
    if (f >= lo && f < hi) return { ...s, rng };
  }
  throw new Error(`No seed found in [${lo}, ${hi})`);
}

describe("Determination", () => {
  it("is offered only to a Determined player: free, instant and private, giving the determination status", () => {
    const s = ship();
    expect(offered(s, "p0")).toContainEqual(determine);
    expect(offered(s, "p1")).not.toContainEqual(determine);
    expect(applyAction(s, "p1", determine).ok).toBe(false);
    expect(ACTIONS.become_determined.timed).toBe(false);
    const after = must(applyAction(s, "p0", determine));
    expect(player(after, "p0").ap).toBe(player(s, "p0").ap);
    expect(player(after, "p0").statuses).toContain("determination");
    expect(JSON.stringify(viewFor(after, "p0").log)).toContain("becameDetermined");
  });

  it("is once per day, and doesn't stack while the status is unused", () => {
    const s = must(applyAction(ship(), "p0", determine));
    expect(offered(s, "p0")).not.toContainEqual(determine);
    // Next day, still holding it: not offered until it is used.
    const held = nextDay(s);
    expect(offered(held, "p0")).not.toContainEqual(determine);
    const used = nextDay(s);
    player(used, "p0").statuses = player(used, "p0").statuses.filter((x) => x !== "determination");
    expect(offered(used, "p0")).toContainEqual(determine);
  });

  it("lifts the next action's odds to 99% and is used up by a success, counted as a Determination success", () => {
    const s = must(applyAction(ship(), "p0", determine));
    expect(option(s, "p0", punch)!.chance).toBe(MAX_ROLLED_CHANCE);
    const hit = must(applyAction(rollIn(s, 0.5, 0.98), "p0", punch));
    expect(player(hit, "p0").statuses).not.toContain("determination");
    expect(player(hit, "p0").stats.skill_persistent_determined_successes).toBe(1);
    expect(player(hit, "p0").stats.skill_persistent_determined_failures).toBeUndefined();
    expect(player(hit, "p0").stats.rolls_failed_at_99).toBeUndefined();
    expect(option(hit, "p0", punch)!.chance).toBeCloseTo(0.4);
  });

  it("is used up by a failed 99% roll too, counted as a Determination failure and a failed roll at 99%", () => {
    const s = must(applyAction(ship(), "p0", determine));
    const miss = must(applyAction(rollIn(s, 0.99, 1), "p0", punch));
    expect(player(miss, "p0").statuses).not.toContain("determination");
    expect(player(miss, "p0").stats.skill_persistent_determined_failures).toBe(1);
    expect(player(miss, "p0").stats.skill_persistent_determined_successes).toBeUndefined();
    expect(player(miss, "p0").stats.rolls_failed_at_99).toBe(1);
  });

  it("isn't used by a sure action or one already at 99%, and a failed 99% roll counts without it", () => {
    const s = must(applyAction(ship(), "p0", determine));
    const moved = must(applyAction(s, "p0", { type: "move", to: s.config.rooms.LABORATORY![0]! }));
    expect(player(moved, "p0").statuses).toContain("determination");

    s.failureStreaks.p0 = { punch: 10 }; // the streak alone caps the punch at 99%
    const miss = must(applyAction(rollIn(s, 0.99, 1), "p0", punch));
    expect(player(miss, "p0").statuses).toContain("determination");
    expect(player(miss, "p0").stats.rolls_failed_at_99).toBe(1);
    expect(player(miss, "p0").stats.skill_persistent_determined_failures).toBeUndefined();

    // Skill agnostic: a player without the skill failing a 99% roll is counted.
    const other = ship();
    player(other, "p0").skills = [];
    other.failureStreaks.p0 = { punch: 10 };
    expect(player(must(applyAction(rollIn(other, 0.99, 1), "p0", punch)), "p0").stats.rolls_failed_at_99).toBe(1);
  });

  it("doesn't apply to contacting Sol, whose odds rise by a flat ship-wide step, and isn't used by it", () => {
    const s = must(applyAction(ship(), "p0", determine));
    player(s, "p0").room = "COMMAND_CENTER";
    const contactSol: Action = { type: "contact_sol", equipment: "COMMAND_CENTER:COM_CENTER" };
    const shipOdds = s.comms.solChance / 100;
    expect(option(s, "p0", contactSol)!.chance).toBeCloseTo(shipOdds);

    const miss = must(applyAction(rollIn(s, 0.5, 0.98), "p0", contactSol));
    expect(miss.comms.linked).toBe(false);
    const linked = must(applyAction(rollIn(s, 0, shipOdds), "p0", contactSol));
    expect(linked.comms.linked).toBe(true);
    for (const after of [miss, linked]) {
      const actor = player(after, "p0");
      expect(actor.statuses).toContain("determination");
      expect(actor.stats.skill_persistent_determined_successes).toBeUndefined();
      expect(actor.stats.skill_persistent_determined_failures).toBeUndefined();
    }
  });

  it("covers every other rolled action, whatever its own multiplier", () => {
    const exempt = Object.entries(ACTIONS).filter(([, def]) => !def.usesFailureStreak).map(([type]) => type);
    expect(exempt).toEqual(["contact_sol"]);
  });

  it("is private to its holder", () => {
    const s = must(applyAction(ship(), "p0", determine));
    expect(viewFor(s, "p0").statuses).toContain("determination");
    expect(viewFor(s, "p1").players.find((p) => p.id === "p0")?.statuses).not.toContain("determination");
    const seen = JSON.stringify(viewFor(s, "p1"));
    expect(seen).not.toContain("determinedToday");
    expect(seen).not.toContain("becameDetermined");
  });

  it("doesn't change state when refused", () => {
    const s = must(applyAction(ship(), "p0", determine));
    const before = JSON.stringify(s);
    expect(applyAction(s, "p0", determine).ok).toBe(false);
    expect(JSON.stringify(s)).toBe(before);
  });
});
