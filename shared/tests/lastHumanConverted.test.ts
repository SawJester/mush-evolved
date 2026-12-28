import { describe, expect, it } from "vitest";
import { contaminate } from "../src/infection.ts";
import { contaminationCapacity } from "../src/modifiers.ts";
import { createGame } from "../src/rules.ts";
import type { GameState } from "../src/types.ts";
import { makeSeats, mustApply, nextCycle, noCharacterModifiers, player, testConfig } from "./support.ts";

const config = noCharacterModifiers(testConfig({ maxAp: 99, startAp: 50 }));

/** p0 Mush beside p1, a human one spore short of converting; p2 is `other`. */
function ship(other: "human" | "mush"): GameState {
  const s = createGame(makeSeats(3), config, 3);
  for (const p of s.players) {
    p.role = p.id === "p1" ? "human" : p.id === "p0" ? "mush" : other;
    p.room = "SICK_BAY";
    p.skills = [];
  }
  player(s, "p0").spores = 2;
  s.contamination.p1 = contaminationCapacity(s, player(s, "p1")) - 1;
  return s;
}
const spikeP1 = (s: GameState) => mustApply(s, "p0", { type: "spike", target: "p1" });

describe("converting the last living human (owner, 2026-12-27)", () => {
  it("ends the game at once as humans_dead, a Mush win, and pays the convert as a Mush", () => {
    const s = spikeP1(ship("mush"));
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "humans_dead"]);
    expect(player(s, "p1")).toMatchObject({ role: "mush", alive: true });
    for (const p of s.players) expect(p.glory.byCause.MUSH_VICTORY?.n).toBe(1);
    expect(s.shipStats.total_conversions).toBe(1);
  });

  it("does not end it while another human lives", () => {
    const s = spikeP1(ship("human"));
    expect(player(s, "p1").role).toBe("mush");
    expect(s.phase).toBe("playing");
  });

  it("a dead human doesn't count as one left", () => {
    const s = ship("human");
    player(s, "p2").alive = false;
    expect(spikeP1(s).ending).toBe("humans_dead");
  });

  it("does not end it when the spore only contaminates", () => {
    const s = ship("mush");
    delete s.contamination.p1;
    expect(spikeP1(s).phase).toBe("playing");
  });

  it("ends it whatever the source of the spore, with nobody credited", () => {
    const s = ship("mush");
    contaminate(s, player(s, "p1"));
    expect(s.ending).toBe("humans_dead");
  });

  it("wins over the Sol ending when it happens in the final cycle", () => {
    const launched = ship("mush");
    launched.launched = { destination: "sol", by: "p0" };
    expect(spikeP1(launched).ending).toBe("humans_dead");
    expect(nextCycle(launched).ending).toBe("sol");
  });

  it("doesn't run a cycle change on the ended game when everyone left was ready", () => {
    const s = ship("mush");
    s.launched = { destination: "sol", by: "p0" };
    for (const p of s.players) p.ready = p.id !== "p0"; // someone ready can't act
    const after = spikeP1(s);
    expect([after.ending, after.cycle]).toEqual(["humans_dead", s.cycle]);
  });
});
