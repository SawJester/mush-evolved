import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { affordable, applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameConfig, GameState, PlayerId } from "../src/types.ts";
import { makeSeats, offered, option, player, testConfig } from "./support.ts";

const seats = makeSeats(3);
const base = testConfig();
const punch = (target: PlayerId): Action => ({ type: "punch", target });

/** p0 and p1 share a room; p2 is elsewhere. */
function ship(config: GameConfig = base, seed = 3): GameState {
  const s = createGame(seats, config, seed);
  player(s, "p0").room = player(s, "p1").room = "SICK_BAY";
  player(s, "p2").room = "REFECTORY";
  return s;
}

describe("punch", () => {
  it("defaults to 1 AP, 1 to 2 damage and a 40% miss chance", () => {
    expect([base.punch.cost.ap, base.punch.effect.damage, base.punch.successChance]).toEqual([1, [1, 2], 0.6]);
    expect(base.punch.crit).toEqual({ chance: 0.2, damage: [2, 3] });
    expect([base.punch.nose, base.punch.fumbleChance]).toEqual([{ chance: 0.2, injuryChance: 0.1 }, 0.25]);
  });

  it("a plain hit deals 1 or 2 damage", () => {
    const dealt = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const r = applyAction(ship({ ...base, punch: { ...base.punch, successChance: 1, crit: { chance: 0, damage: [2, 3] }, nose: { ...base.punch.nose, chance: 0 } } }, seed), "p0", punch("p1"));
      if (!r.ok) throw new Error(r.error);
      dealt.add(base.startHp - player(r.state, "p1").hp);
    }
    expect([...dealt].sort()).toEqual([1, 2]);
  });

  it("a critical hit deals 2 or 3 damage and logs punchCrit instead of punched", () => {
    const dealt = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const r = applyAction(ship({ ...base, punch: { ...base.punch, successChance: 1, crit: { chance: 1, damage: [2, 3] } } }, seed), "p0", punch("p1"));
      if (!r.ok) throw new Error(r.error);
      dealt.add(base.startHp - player(r.state, "p1").hp);
      const keys = viewFor(r.state, "p1").log.map((e) => e.key);
      expect(keys).toContain("punchCrit");
      expect(keys).not.toContain("punched");
    }
    expect([...dealt].sort()).toEqual([2, 3]);
  });

  it("about 20% of hits are critical", () => {
    let crits = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const r = applyAction(ship({ ...base, punch: { ...base.punch, successChance: 1 } }, seed), "p0", punch("p1"));
      if (r.ok && viewFor(r.state, "p1").log.some((e) => e.key === "punchCrit")) crits++;
    }
    expect(crits / 300).toBeGreaterThan(0.13);
    expect(crits / 300).toBeLessThan(0.27);
  });

  it("a hit costs 1 AP and is public", () => {
    const s = ship({ ...base, punch: { ...base.punch, successChance: 1, crit: { chance: 0, damage: [2, 3] }, nose: { ...base.punch.nose, chance: 0 } } });
    const r = applyAction(s, "p0", punch("p1"));
    if (!r.ok) throw new Error(r.error);
    expect(player(r.state, "p1").hp).toBeLessThan(base.startHp);
    expect(player(r.state, "p0").ap).toBe(base.startAp - base.punch.cost.ap);
    expect(viewFor(r.state, "p1").log.some((e) => e.key === "punched")).toBe(true);
  });

  it("a miss still costs the AP, deals no damage and is public", () => {
    const s = ship({ ...base, punch: { ...base.punch, successChance: 0, fumbleChance: 0 } });
    const r = applyAction(s, "p0", punch("p1"));
    if (!r.ok) throw new Error(r.error);
    expect(player(r.state, "p1").hp).toBe(base.startHp);
    expect(player(r.state, "p0").ap).toBe(base.startAp - base.punch.cost.ap);
    expect(viewFor(r.state, "p1").log.some((e) => e.key === "punchMissed")).toBe(true);
  });

  it("misses about 40% of the time", () => {
    let misses = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const r = applyAction(ship(base, seed), "p0", punch("p1"));
      if (r.ok && player(r.state, "p1").hp === base.startHp) misses++;
    }
    expect(misses / 300).toBeGreaterThan(0.3);
    expect(misses / 300).toBeLessThan(0.5);
  });

  it("a hit to 0 HP kills", () => {
    const s = ship({ ...base, punch: { ...base.punch, successChance: 1 } });
    player(s, "p1").hp = 1;
    const r = applyAction(s, "p0", punch("p1"));
    if (!r.ok) throw new Error(r.error);
    expect(player(r.state, "p1").hp).toBe(0);
    expect(player(r.state, "p1").alive).toBe(false);
  });

  it("only targets living others in your room; illegal punches leave state unchanged", () => {
    const s = ship();
    const v = offered(s, "p0").filter((a) => a.type === "punch");
    expect(v).toEqual([punch("p1")]);
    for (const t of ["p0", "p2"]) expect(applyAction(s, "p0", punch(t)).ok).toBe(false);
    player(s, "p1").alive = false;
    expect(applyAction(s, "p0", punch("p1")).ok).toBe(false);
    player(s, "p1").alive = true;
    player(s, "p0").ap = 0;
    expect(applyAction(s, "p0", punch("p1")).ok).toBe(false);
    expect(player(s, "p1").hp).toBe(base.startHp);
  });

  it("is not leaked to other rooms", () => {
    const s = ship({ ...base, punch: { ...base.punch, successChance: 1 } });
    const r = applyAction(s, "p0", punch("p1"));
    if (!r.ok) throw new Error(r.error);
    expect(JSON.stringify(viewFor(r.state, "p2"))).not.toContain("punch");
  });

  it("parses from client input", () => {
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { type: "punch", target: "p1" } }))).toEqual({ type: "action", action: punch("p1") });
  });
});

describe("unaffordable actions in the view", () => {
  it("lists a punch you only lack the AP for, with its cost, and not as legal", () => {
    const s = ship();
    player(s, "p0").ap = 0;
    expect(offered(s, "p0")).not.toContainEqual(punch("p1"));
    expect(option(s, "p0", punch("p1"))).toMatchObject({ cost: { ap: base.punch.cost.ap, mp: 0 }, lacks: ["ap"] });
  });

  it("does not list actions blocked by anything else, such as a target in another room", () => {
    const s = ship();
    player(s, "p0").ap = 0;
    expect(option(s, "p0", punch("p2"))).toBeUndefined();
  });

  it("lacks nothing when you can afford everything", () => {
    expect(viewFor(ship(), "p0").actions.filter((o) => o.action.type === "punch" && !affordable(o))).toEqual([]);
  });
});

describe("chances in the view", () => {
  it("gives each offered action's chance of success, so the player sees the odds", () => {
    const s = ship();
    expect(option(s, "p0", punch("p1"))?.chance).toBe(base.punch.successChance);
    expect(option(s, "p0", { type: "bond" })?.chance).toBe(1);
  });
});

describe("punch tags", () => {
  it("is aggressive and melee, and the view says so", () => {
    expect(ACTIONS.punch.tags).toEqual(["aggressive", "melee"]);
    expect(option(ship(), "p0", { type: "punch" })?.tags).toEqual(["aggressive", "melee"]);
  });
});

describe("nose criticals and fumbles (#238)", () => {
  /** Every hit is a nose critical, breaking the nose at `injuryChance`. */
  const nose = (injuryChance: number): GameConfig => ({
    ...base,
    punch: { ...base.punch, successChance: 1, crit: { ...base.punch.crit, chance: 0 }, nose: { chance: 1, injuryChance } },
  });
  const BROKEN = "broken_nose_injury";
  const hit = (s: GameState): GameState => {
    const r = applyAction(s, "p0", punch("p1"));
    if (!r.ok) throw new Error(r.error);
    return r.state;
  };
  const keys = (s: GameState) => s.log.map((e) => e.key);

  it("deals plain damage, breaks the nose, and logs punchNose", () => {
    const dealt = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = ship(nose(1), seed);
      player(s, "p1").hp = 8; // Below the max HP a broken nose leaves, so only the punch's damage shows.
      const next = hit(s);
      dealt.add(8 - player(next, "p1").hp);
      expect(player(next, "p1").statuses).toContain(BROKEN);
      expect(player(next, "p0").statuses).not.toContain(BROKEN);
      expect(keys(next)).toContain("punchNose");
      expect(keys(next)).not.toContain("punched");
    }
    expect([...dealt].sort()).toEqual([1, 2]);
  });

  it("logs the same public line without the injury, and doesn't injure a victim it kills", () => {
    const spared = hit(ship(nose(0)));
    expect(player(spared, "p1").statuses).not.toContain(BROKEN);
    expect(keys(spared)).toContain("punchNose");
    const s = ship(nose(1));
    player(s, "p1").hp = 1;
    const dead = hit(s);
    expect(player(dead, "p1").alive).toBe(false);
    expect(player(dead, "p1").statuses).not.toContain(BROKEN);
  });

  it("the broken nose is private: neither the puncher nor another room is told", () => {
    const next = hit(ship(nose(1)));
    expect(JSON.stringify(viewFor(next, "p1").you)).toContain(BROKEN);
    // The public config names every injury, so look at the parts that are about people and events.
    for (const id of ["p0", "p2"]) {
      const v = viewFor(next, id);
      expect(JSON.stringify([v.you, v.players, v.log, v.chat])).not.toContain(BROKEN);
    }
  });

  it("a missed punch can be a fumble: its own public line, no effect, and a fumble in the stats", () => {
    const next = hit(ship({ ...base, punch: { ...base.punch, successChance: 0, fumbleChance: 1 } }));
    expect(player(next, "p1").hp).toBe(base.startHp);
    expect(player(next, "p0").hp).toBe(base.startHp);
    expect(viewFor(next, "p1").log.map((e) => e.key)).toContain("punchFumbled");
    expect(keys(next)).not.toContain("punchMissed");
    expect(player(next, "p0").stats.critical_failures).toBe(1);
  });

  it("counts both kinds of critical in the stats, and no plain hit", () => {
    const punchOf = (crit: number, nose: number) => ({ ...base, punch: { ...base.punch, successChance: 1, crit: { ...base.punch.crit, chance: crit }, nose: { ...base.punch.nose, chance: nose } } });
    expect(player(hit(ship(punchOf(1, 0))), "p0").stats.critical_successes).toBe(1);
    expect(player(hit(ship(punchOf(0, 1))), "p0").stats.critical_successes).toBe(1);
    expect(player(hit(ship(punchOf(0, 0))), "p0").stats.critical_successes ?? 0).toBe(0);
  });

  it("splits hits into about 60% plain, 20% critical and 20% nose, and misses into about 25% fumbles", () => {
    const count: Record<string, number> = {};
    const N = 400;
    for (let seed = 1; seed <= N; seed++) {
      for (const successChance of [0, 1]) {
        const next = hit(ship({ ...base, punch: { ...base.punch, successChance } }, seed));
        for (const k of keys(next).filter((key) => key.startsWith("punch"))) count[k] = (count[k] ?? 0) + 1;
      }
    }
    for (const [key, share] of [["punched", 0.6], ["punchCrit", 0.2], ["punchNose", 0.2], ["punchMissed", 0.75], ["punchFumbled", 0.25]] as const) {
      expect(Math.abs(count[key]! / N - share), key).toBeLessThan(0.08);
    }
  });
});
