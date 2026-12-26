import { describe, expect, it } from "vitest";
import { contaminate } from "../src/infection.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { addStatus } from "../src/statuses.ts";
import type { Action, GameState } from "../src/types.ts";
import { makeSeats, nextCycle, noCharacterModifiers, player, testConfig } from "./support.ts";

const seats = makeSeats(4);
// No character traits: seat p1 is Chun, who is immune.
const config = noCharacterModifiers(testConfig({ maxAp: 99, startAp: 10 }));
const shower: Action = { type: "shower", equipment: "BEDROOM_A:SHOWER" };

/** p0 is Mush, the rest human; everyone in Bedroom Alpha; p1 has the skill and is dirty. */
function ship(skills: string[] = ["antic_perfume"]): GameState {
  const s = createGame(seats, config, 3);
  s.players.forEach((p, i) => {
    p.role = i === 0 ? "mush" : "human";
    p.room = "BEDROOM_A";
  });
  player(s, "p1").skills = skills;
  addStatus(player(s, "p1"), "dirty");
  return s;
}

function showered(s: GameState): GameState {
  const r = applyAction(s, "p1", shower);
  if (!r.ok) throw new Error(r.error);
  return r.state;
}

describe("antic_perfume", () => {
  it("blocks contamination for 2 cycles after a shower, silently, then wears off", () => {
    let s = showered(ship());
    contaminate(s, player(s, "p1"));
    expect(s.contamination["p1"]).toBeUndefined();
    s = nextCycle(s);
    contaminate(s, player(s, "p1"));
    expect(s.contamination["p1"]).toBeUndefined();
    s = nextCycle(s);
    contaminate(s, player(s, "p1"));
    expect(s.contamination["p1"]).toBe(1);
  });

  it("does nothing without the skill", () => {
    const s = showered(ship([]));
    contaminate(s, player(s, "p1"));
    expect(s.contamination["p1"]).toBe(1);
  });

  it("resets on a new shower instead of stacking, and never shortens a longer immunity", () => {
    let s = showered(ship());
    s = nextCycle(s);
    expect(player(s, "p1").statusCycles.immune).toBe(1);
    addStatus(player(s, "p1"), "dirty");
    s = showered(s);
    expect(player(s, "p1").statusCycles.immune).toBe(2);

    // A 4-cycle Resistance buff is not downgraded to 2 cycles by showering.
    player(s, "p1").statusCycles.immune = 4;
    addStatus(player(s, "p1"), "dirty");
    s = showered(s);
    expect(player(s, "p1").statusCycles.immune).toBe(4);
  });

  it("shows the immune status to its owner only", () => {
    const s = showered(ship());
    expect(viewFor(s, "p1").statuses).toContain("immune");
    expect(JSON.stringify(viewFor(s, "p2"))).not.toContain("immune");
    expect(JSON.stringify(viewFor(s, "p0"))).not.toContain("immune");
  });

  const lines = (s: GameState, key: string) => s.log.filter((e) => e.key === key).map((e) => e.visibleTo);

  it("tells only its owner when the immunity is gained and lost (#868)", () => {
    let s = showered(ship());
    expect(lines(s, "anticPerfumeImmune")).toEqual([["p1"]]);
    // A second shower that adds nothing isn't told again.
    s = showered(s);
    expect(lines(s, "anticPerfumeImmune")).toHaveLength(1);
    s = nextCycle(s);
    expect(lines(s, "immunityLost")).toEqual([]);
    s = nextCycle(s);
    expect(lines(s, "immunityLost")).toEqual([["p1"]]);
  });

  it("says nothing to someone with the Immunity trait, who is immune all along (#868)", () => {
    let s = ship();
    player(s, "p1").modifiers.push("immunity");
    s = nextCycle(nextCycle(showered(s)));
    expect(player(s, "p1").statusCycles.immune).toBeUndefined();
    expect([...lines(s, "anticPerfumeImmune"), ...lines(s, "immunityLost")]).toEqual([]);
  });
});
