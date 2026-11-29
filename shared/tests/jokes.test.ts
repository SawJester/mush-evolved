import { describe, expect, it } from "vitest";
import { addDisease } from "../src/diseases.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState, PlayerId } from "../src/types.ts";
import { clone, costOf, makeSeats, mustApply, noCharacterModifiers, nextDay, offered, option, pickSkill, player, testConfig } from "./support.ts";

// The Optimist (skill id `optimistic`; owner, 2026-11-28): Tell joke (2 AP, once a day) gives the
// listener 1-3 morale and calms their disorders for 2-4 cycles; each listener may retell it once (1 AP) to someone who
// hasn't heard it, until the day ends.
const config = noCharacterModifiers(testConfig({ mushCount: 0 }));
const DEPRESSION = "depression_disorder";
const SECRET = "Why did the Mush cross the airlock?";

/** p0 is the Optimist; p0, p1, p2 in the refectory, p3 in the laboratory. p1 is depressed. */
function ship(): GameState {
  let s = createGame(makeSeats(4), config, 5);
  for (const p of s.players) p.room = p.id === "p3" ? "LABORATORY" : "REFECTORY";
  s = pickSkill(s, "p0", "optimistic");
  for (const p of s.players) {
    p.ap = 8;
    p.morale = 3;
  }
  addDisease(s, player(s, "p1"), DEPRESSION);
  return s;
}

const tell = (target: PlayerId, text = SECRET): Action => ({ type: "tell_joke", target, text });
const retell = (s: GameState, target: PlayerId): Action => ({ type: "retell_joke", target, joke: s.jokes[0]!.id });
const tracker = (s: GameState, id: PlayerId) => player(s, id).diseaseTrackers.find((t) => t.name === DEPRESSION)!;

describe("Optimist: Tell joke", () => {
  it("pins the confirmed numbers", () => {
    expect([config.tellJoke.cost.ap, config.tellJoke.retellCost.ap]).toEqual([2, 1]);
    expect(config.tellJoke.morale).toEqual({ min: 1, max: 3 });
    expect(config.tellJoke.disorderPauseCycles).toEqual({ min: 2, max: 4 });
  });

  it("is offered to every roommate, only to a Optimist, at its cost", () => {
    const s = ship();
    const jokes = offered(s, "p0").filter((a) => a.type === "tell_joke");
    expect(jokes.map((a) => a.type === "tell_joke" && a.target).sort()).toEqual(["p1", "p2"]);
    expect(costOf(s, "p0", { type: "tell_joke", target: "p1" })).toEqual({ ap: config.tellJoke.cost.ap, mp: 0 });
    expect(offered(s, "p1").some((a) => a.type === "tell_joke")).toBe(false);
    expect(applyAction(s, "p1", tell("p0")).ok).toBe(false);
  });

  it("gives the listener 1-3 morale and calms their disorder for 2-4 cycles", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const s = clone(ship());
      s.rng = seed * 7919;
      const after = mustApply(s, "p0", tell("p1"));
      const gained = player(after, "p1").morale - player(s, "p1").morale;
      expect(gained).toBeGreaterThanOrEqual(config.tellJoke.morale.min);
      expect(gained).toBeLessThanOrEqual(config.tellJoke.morale.max);
      const calm = tracker(after, "p1").disabledFor!;
      expect(calm).toBeGreaterThanOrEqual(config.tellJoke.disorderPauseCycles.min);
      expect(calm).toBeLessThanOrEqual(config.tellJoke.disorderPauseCycles.max);
      expect(player(after, "p0").ap).toBe(8 - config.tellJoke.cost.ap);
    }
  });

  it("sends the text to the listener only; the room sees that a joke was told", () => {
    const after = mustApply(ship(), "p0", tell("p1"));
    expect(viewFor(after, "p1").log.find((e) => e.key === "heardJoke")?.params?.text).toBe(SECRET);
    for (const id of ["p0", "p2", "p3"]) expect(JSON.stringify(viewFor(after, id))).not.toContain(SECRET);
    expect(viewFor(after, "p2").log.some((e) => e.key === "toldJoke")).toBe(true);
    expect(viewFor(after, "p3").log.some((e) => e.key === "toldJoke")).toBe(false);
  });

  it("is once a day, shown disabled once used, and back the next day", () => {
    const after = mustApply(ship(), "p0", tell("p1"));
    expect(applyAction(after, "p0", tell("p2")).ok).toBe(false);
    expect(option(after, "p0", { type: "tell_joke", target: "p2" })?.lacks).toEqual(["capacity"]);
    const tomorrow = nextDay(after);
    for (const p of tomorrow.players) p.ap = 8;
    expect(applyAction(tomorrow, "p0", tell("p2")).ok).toBe(true);
  });

  it("refuses a joke longer than the cap, leaving the state unchanged", () => {
    const s = ship();
    const result = applyAction(s, "p0", tell("p1", "x".repeat(301)));
    expect(result.ok).toBe(false);
    expect(s.jokes).toEqual([]);
  });
});

describe("Retelling a joke", () => {
  it("lets each listener retell once, to someone who hasn't heard it, with the same effect, along a chain", () => {
    let s = mustApply(ship(), "p0", tell("p1"));
    // Only p2 hasn't heard it: the Optimist heard it as they told it.
    expect(offered(s, "p1").filter((a) => a.type === "retell_joke").map((a) => a.type === "retell_joke" && a.target)).toEqual(["p2"]);
    expect(costOf(s, "p1", { type: "retell_joke", target: "p2" })).toEqual({ ap: config.tellJoke.retellCost.ap, mp: 0 });
    expect(viewFor(s, "p1").jokes).toEqual([{ id: s.jokes[0]!.id, text: SECRET }]);
    const before = player(s, "p2").morale;
    s = mustApply(s, "p1", retell(s, "p2"));
    expect(player(s, "p2").morale).toBeGreaterThan(before);
    expect(viewFor(s, "p2").log.find((e) => e.key === "heardJoke")?.params).toEqual({ name: player(s, "p1").character, text: SECRET });
    // p1 has used their retell; p2 can pass it on to p3, who hasn't heard it.
    expect(viewFor(s, "p1").jokes).toEqual([]);
    expect(offered(s, "p2").some((a) => a.type === "retell_joke")).toBe(false); // p3 is elsewhere
    player(s, "p3").room = "REFECTORY";
    expect(offered(s, "p2").filter((a) => a.type === "retell_joke").map((a) => a.type === "retell_joke" && a.target)).toEqual(["p3"]);
  });

  it("refuses a listener who has heard it, or a second retell", () => {
    let s = mustApply(ship(), "p0", tell("p1"));
    expect(applyAction(s, "p1", retell(s, "p0")).ok).toBe(false);
    s = mustApply(s, "p1", retell(s, "p2"));
    player(s, "p3").room = "REFECTORY";
    expect(applyAction(s, "p1", retell(s, "p3")).ok).toBe(false);
  });

  it("ends at the next day", () => {
    const s = mustApply(ship(), "p0", tell("p1"));
    const id = s.jokes[0]!.id;
    const tomorrow = nextDay(s);
    for (const p of tomorrow.players) p.ap = 8;
    expect(tomorrow.jokes).toEqual([]);
    expect(viewFor(tomorrow, "p1").jokes).toEqual([]);
    expect(applyAction(tomorrow, "p1", { type: "retell_joke", target: "p2", joke: id }).ok).toBe(false);
  });
});
