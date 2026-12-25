import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { INJURY_UPGRADES } from "../src/diseases.ts";
import { attackWithHeldWeapon } from "../src/actions/attack.ts";
import { INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { carriesHeavy } from "../src/items.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { startCharges } from "../src/charges.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { nextDue } from "../src/queue.ts";
import { applyInput, replayGame, startGame, type GameSetup, type Input } from "../src/replay.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { WeaponStats } from "../src/types/config.ts";
import type { Action, GameConfig, GameState, PlayerId } from "../src/types.ts";
import { forceDismantleOdds, makeSeats, must, noCharacterModifiers, offered, option, player, testConfig, withoutDrugs } from "./support.ts";

const seats = makeSeats(4);
const base = testConfig();
const W = base.weapons.types;

/** The config with one weapon's stats changed (to force a hit or a miss). */
function tuned(type: string, change: Partial<WeaponStats>): GameConfig {
  return { ...base, weapons: { ...base.weapons, types: { ...W, [type]: { ...W[type]!, ...change } } } };
}

/** p0, p1 and p2 share the sick bay; p3 is in the refectory. p0 carries one `weapon` (id "w"), charged full. */
function ship(weapon: string, config: GameConfig = base, seed = 3): GameState {
  const s = withoutDrugs(createGame(seats, config, seed));
  player(s, "p0").skills = ["engineer"];
  for (const id of ["p0", "p1", "p2"]) player(s, id).room = "SICK_BAY";
  player(s, "p3").room = "REFECTORY";
  const charges = startCharges(s.config, weapon);
  s.items.push({ id: "w", type: weapon, at: { kind: "player", id: "p0" }, ...(charges !== undefined && { charges }) });
  return s;
}

const shoot = (target: PlayerId): Action => ({ type: "attack", weapon: "w", target });
const blast: Action = { type: "attack", weapon: "w" };
const hp = (s: GameState, id: PlayerId) => player(s, id).hp;

describe("weapon stats", () => {
  it("are the wiki's, with 12% for its unknown chances", () => {
    const row = (t: string) => [W[t]!.damage, W[t]!.accuracy, W[t]!.expoStrength, W[t]!.charges, W[t]!.repairChance];
    expect(row("knife")).toEqual([[1, 5], 0.6, 1, undefined, 0.12]);
    expect(row("blaster")).toEqual([[2, 3], 0.5, 1, 3, 0.12]);
    expect(row("natamy_riffle")).toEqual([[2, 4], 0.5, 1, 3, 0.12]);
    expect(W.natamy_riffle!.mushDamage).toEqual([6, 13]);
    expect(row("sniper_riffle")).toEqual([[3, 5], 0.99, 1, 1, 0.12]);
    expect(row("machine_gun")).toEqual([[2, 3], 0.5, 2, 12, 0.12]);
    expect(row("missile_launcher")).toEqual([[1, 8], 0.5, 3, 1, 0.12]);
    expect(row("grenade")).toEqual([[0, 10], 1, 3, undefined, null]);
    expect([W.missile_launcher!.area, W.missile_launcher!.selfDamage]).toEqual([undefined, [1, 4]]);
    expect([W.grenade!.area, W.grenade!.selfDamage, W.grenade!.consumed]).toEqual([true, [0, 3], true]);
    expect([W.knife!.dirtyChance, W.blaster!.dirtyChance, base.weapons.cost.ap]).toEqual([0.25, 0, 1]);
  });

  it("populates hitOutcomes and missOutcomes with eMush weights and structured effects", () => {
    const sum = (xs: readonly { weight: number }[]) => xs.reduce((a, b) => a + b.weight, 0);
    const totals = (t: string) => [sum(W[t]!.hitOutcomes), sum(W[t]!.missOutcomes)];
    expect(totals("blaster")).toEqual([84, 83]);
    expect(totals("customized_blaster")).toEqual([84, 83]);
    expect(totals("rebel_blaster")).toEqual([84, 83]);
    expect(totals("knife")).toEqual([94, 87]);
    expect(totals("natamy_riffle")).toEqual([90, 79]);
    expect(totals("sniper_riffle")).toEqual([90, 79]);
    expect(totals("machine_gun")).toEqual([90, 79]);
    expect(totals("missile_launcher")).toEqual([53, 12]);
    expect(totals("grenade")).toEqual([50, 1]);

    for (const stats of Object.values(W)) {
      expect(stats.hitOutcomes.length).toBeGreaterThan(0);
      expect(stats.missOutcomes.length).toBeGreaterThan(0);
      for (const o of [...stats.hitOutcomes, ...stats.missOutcomes]) {
        expect(o.weight).toBeGreaterThan(0);
        expect(o.log.length).toBeGreaterThan(0);
      }
    }

    expect(W.blaster!.hitOutcomes.find((o) => o.log === "BLASTER_TARGET_HEADSHOT")?.effects?.instantKill).toBe("target");
    expect(W.natamy_riffle!.hitOutcomes[0]!.effects?.mushMultiplier).toBe(2);
    expect(W.missile_launcher!.missOutcomes.find((o) => o.log === "ROCKET_LAUNCHER_FUMBLE_6_ITEMS_BACKFIRE_ROCKETTED")?.effects).toEqual({
      breakRandomItems: 6,
      instantKill: "attacker",
    });
    expect(W.grenade!.hitOutcomes[1]!.effects).toEqual({
      weaponEffect: "destroy",
      breakRandomItems: 4,
      injuries: [{ who: "splash", injury: "random", chance: 1, count: 2 }],
    });
  });

  it("dismantle: knife and blaster at 50%, the other weapons at the usual odds; never the grenade", () => {
    expect(ITEM_TYPES.knife!.dismantle!.chance).toBe(0.5);
    expect(option(ship("knife"), "p0", { type: "dismantle", item: "w" })?.chance).toBe(0.5);
    expect(option(ship("machine_gun"), "p0", { type: "dismantle", item: "w" })?.chance).toBe(base.dismantle.successChance);
    expect(option(ship("grenade"), "p0", { type: "dismantle", item: "w" })).toBeUndefined();
  });

  it("dismantling the Lizaro Jungle leaves a metal scrap and a thick tube", () => {
    const restore = forceDismantleOdds(1);
    const s = ship("sniper_riffle");
    const r = must(applyAction(s, "p0", { type: "dismantle", item: "w" }));
    restore();
    expect(r.items.filter((i) => i.at.kind === "room" && i.at.id === "SICK_BAY").map((i) => i.type).sort()).toEqual(["metal_scraps", "thick_tube"]);
  });

  it("Old Faithful is heavy", () => {
    expect(carriesHeavy(ship("machine_gun"), player(ship("machine_gun"), "p0"))).toBe(true);
    expect(carriesHeavy(ship("blaster"), player(ship("blaster"), "p0"))).toBe(false);
  });
});

describe("attack with a single-target weapon", () => {
  it("a hit costs the AP, spends a charge, deals damage in range and is public", () => {
    const blasterHitLogs = new Set(W.blaster!.hitOutcomes.map((o) => o.log));
    const s = ship("blaster", tuned("blaster", { accuracy: 1, hitOutcomes: [{ weight: 1, log: "BLASTER_SUCCESSFUL_SHOT" }] }));
    const r = must(applyAction(s, "p0", shoot("p1")));
    const lost = base.startHp - hp(r, "p1");
    expect(lost).toBeGreaterThanOrEqual(W.blaster!.damage[0]);
    expect(lost).toBeLessThanOrEqual(W.blaster!.damage[1]);
    expect(player(r, "p0").ap).toBe(base.startAp - base.weapons.cost.ap);
    expect(r.items.find((i) => i.id === "w")?.charges).toBe(W.blaster!.charges! - 1);
    expect(viewFor(r, "p2").log.some((e) => blasterHitLogs.has(e.key) && e.params?.item === "blaster")).toBe(true);
    expect(hp(r, "p2")).toBe(base.startHp);
  });

  it("a miss still costs the AP and a charge, deals no damage and is public", () => {
    const s = ship("blaster", tuned("blaster", { accuracy: 0, missOutcomes: [{ weight: 1, log: "BLASTER_FAILED_SHOT" }] }));
    const r = must(applyAction(s, "p0", shoot("p1")));
    expect(hp(r, "p1")).toBe(base.startHp);
    expect(r.items.find((i) => i.id === "w")?.charges).toBe(W.blaster!.charges! - 1);
    expect(viewFor(r, "p1").log.some((e) => e.key === "BLASTER_FAILED_SHOT")).toBe(true);
  });

  it("rolls every damage value in range over many seeds", () => {
    const seen = new Set<number>();
    const cfg = tuned("knife", { accuracy: 1, hitOutcomes: [{ weight: 1, log: "KNIFE_SUCCESSFUL_HIT_10_HAEMORRHAGE" }] });
    for (let seed = 1; seed <= 200; seed++) seen.add(base.startHp - hp(must(applyAction(ship("knife", cfg, seed), "p0", shoot("p1"))), "p1"));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it("the Natamy rifle deals its Mush damage to a Mush", () => {
    const s = ship("natamy_riffle", tuned("natamy_riffle", { accuracy: 1 }));
    player(s, "p1").role = "mush";
    player(s, "p2").role = "human";
    const [lo, hi] = W.natamy_riffle!.mushDamage!;
    const onMush = base.startHp - hp(must(applyAction(s, "p0", shoot("p1"))), "p1");
    expect(onMush).toBeGreaterThanOrEqual(lo);
    expect(onMush).toBeLessThanOrEqual(hi);
    const onHuman = base.startHp - hp(must(applyAction(s, "p0", shoot("p2"))), "p2");
    expect(onHuman).toBeLessThanOrEqual(W.natamy_riffle!.damage[1]);
  });

  it("can kill", () => {
    const s = ship("sniper_riffle", tuned("sniper_riffle", { accuracy: 1 }));
    player(s, "p1").hp = 1;
    expect(player(must(applyAction(s, "p0", shoot("p1"))), "p1").alive).toBe(false);
  });

  it("a Shoot point pays for a gun attack, hit or miss, in place of the AP", () => {
    for (const accuracy of [1, 0]) {
      const s = ship("blaster", tuned("blaster", { accuracy }));
      player(s, "p0").resources.shoot = 2;
      const r = must(applyAction(s, "p0", shoot("p1")));
      expect(player(r, "p0").ap).toBe(base.startAp);
      expect(player(r, "p0").resources.shoot).toBe(1);
    }
  });

  it("a Shoot point never pays for the knife or the grenade", () => {
    for (const [weapon, action] of [["knife", shoot("p1")], ["grenade", blast]] as const) {
      const s = ship(weapon);
      player(s, "p0").resources.shoot = 2;
      const r = must(applyAction(s, "p0", action));
      expect(player(r, "p0").resources.shoot).toBe(2);
      expect(player(r, "p0").ap).toBeLessThanOrEqual(base.startAp - base.weapons.cost.ap);
    }
  });

  it("the knife has no charges and can be used again", () => {
    let s = ship("knife");
    s = must(applyAction(s, "p0", shoot("p1")));
    expect(s.items.find((i) => i.id === "w")?.charges).toBeUndefined();
    expect(offered(s, "p0")).toContainEqual(shoot("p1"));
  });

  it("an empty weapon can't be used", () => {
    const s = ship("sniper_riffle");
    const r = must(applyAction(s, "p0", shoot("p1")));
    expect(r.items.find((i) => i.id === "w")?.charges).toBe(0);
    expect(offered(r, "p0").filter((a) => a.type === "attack")).toEqual([]);
    expect(applyAction(r, "p0", shoot("p1")).ok).toBe(false);
  });

  it("offers one attack per living person in the room, only with a carried weapon; illegal attacks leave state unchanged", () => {
    const s = ship("blaster");
    expect(offered(s, "p0").filter((a) => a.type === "attack")).toEqual([shoot("p1"), shoot("p2")]);
    const before = JSON.stringify(s);
    for (const a of [shoot("p0"), shoot("p3"), blast, { type: "attack", weapon: "nope", target: "p1" } as Action]) expect(applyAction(s, "p0", a).ok).toBe(false);
    s.items[s.items.length - 1]!.at = { kind: "room", id: "SICK_BAY" };
    expect(offered(s, "p0").filter((a) => a.type === "attack")).toEqual([]);
    expect(applyAction(s, "p0", shoot("p1")).ok).toBe(false);
    s.items[s.items.length - 1]!.at = { kind: "player", id: "p0" };
    player(s, "p0").ap = 0;
    expect(applyAction(s, "p0", shoot("p1")).ok).toBe(false);
    player(s, "p0").ap = base.startAp;
    expect(JSON.stringify(s)).toBe(before);
  });

  it("shows the weapon's accuracy as the chance", () => {
    expect(option(ship("sniper_riffle"), "p0", shoot("p1"))?.chance).toBe(W.sniper_riffle!.accuracy);
  });
});

describe("area weapons", () => {
  it("the rocket launcher is aimed at one roommate, hurts the attacker, and spends its charge", () => {
    const s = ship("missile_launcher", tuned("missile_launcher", {
      accuracy: 1,
      hitOutcomes: [{ weight: 1, log: "ROCKET_LAUNCHER_SUCCESSFUL_HIT_2_RANDOM_WOUNDS_4_ITEMS_6_SPLASH" }],
    }));
    expect(offered(s, "p0").filter((a) => a.type === "attack")).toEqual([shoot("p1"), shoot("p2")]);
    const r = must(applyAction(s, "p0", shoot("p1")));
    const lost = base.startHp - hp(r, "p1");
    expect(lost).toBeGreaterThanOrEqual(W.missile_launcher!.damage[0]);
    expect(lost).toBeLessThanOrEqual(W.missile_launcher!.damage[1]);
    expect(hp(r, "p2")).toBe(base.startHp);
    const self = base.startHp - hp(r, "p0");
    expect(self).toBeGreaterThanOrEqual(W.missile_launcher!.selfDamage![0]);
    expect(self).toBeLessThanOrEqual(W.missile_launcher!.selfDamage![1]);
    expect(hp(r, "p3")).toBe(base.startHp);
    expect(r.items.find((i) => i.id === "w")?.charges).toBe(0);
    expect(viewFor(r, "p2").log.some((e) => e.key === "ROCKET_LAUNCHER_SUCCESSFUL_HIT_2_RANDOM_WOUNDS_4_ITEMS_6_SPLASH")).toBe(true);
  });

  it("ROCKETTED kills only the target", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = must(applyAction(ship("missile_launcher", tuned("missile_launcher", {
        accuracy: 1,
        hitOutcomes: W.missile_launcher!.hitOutcomes.filter((o) => o.log === "ROCKET_LAUNCHER_ROCKETTED"),
      }), seed), "p0", shoot("p1")));
      expect(player(r, "p1").alive).toBe(false);
      expect(player(r, "p2").alive).toBe(true);
      expect(hp(r, "p2")).toBe(base.startHp);
    }
  });

  it("wounds go to the target and splash to the whole room", () => {
    const r = must(applyAction(ship("missile_launcher", tuned("missile_launcher", {
      accuracy: 1,
      damage: [0, 0],
      selfDamage: [0, 0],
      hitOutcomes: [{
        weight: 1,
        log: "ROCKET_LAUNCHER_SUCCESSFUL_HIT_2_RANDOM_WOUNDS_4_ITEMS_6_SPLASH",
        effects: { injuries: [{ who: "target", injury: "damaged_ears_injury", chance: 1 }], splashDamage: { amount: 6 } },
      }],
    })), "p0", shoot("p1")));
    expect(player(r, "p1").statuses).toContain("damaged_ears_injury");
    expect(player(r, "p2").statuses).not.toContain("damaged_ears_injury");
    for (const id of ["p1", "p2"]) expect(hp(r, id)).toBe(base.startHp - 6);
    expect(hp(r, "p0")).toBe(base.startHp);
  });

  describe("splash damage reaches hostiles (owner, 2026-12-12)", () => {
    const splashHit = (amount: number, chance?: number) => tuned("missile_launcher", {
      accuracy: 1,
      damage: [2, 2],
      selfDamage: [0, 0],
      hitOutcomes: [{ weight: 1, log: "ROCKET_LAUNCHER_SUCCESSFUL_HIT_2_RANDOM_WOUNDS_4_ITEMS_6_SPLASH", effects: { splashDamage: { amount, ...(chance !== undefined && { chance }) } } }],
    });
    /** `ship` with two intruders at 20 HP in the sick bay and one in the refectory. */
    const withIntruders = (config: GameConfig, seed?: number) => {
      const s = ship("missile_launcher", config, seed);
      s.items = s.items.filter((i) => i.at.kind !== "hostile");
      const ids = ["SICK_BAY", "SICK_BAY", "REFECTORY"].map((room) => {
        const h = spawnHostile(s, INTRUDER, room);
        h.hp = 20;
        return h.id;
      });
      return { s, ids };
    };
    const hostileHp = (s: GameState, id: string) => s.hostiles.find((h) => h.id === id)?.hp;

    it("a rocket aimed at a player splashes every hostile in the room, and none elsewhere", () => {
      const { s, ids: [a, b, away] } = withIntruders(splashHit(6));
      const r = must(applyAction(s, "p0", shoot("p1")));
      expect([hostileHp(r, a!), hostileHp(r, b!), hostileHp(r, away!)]).toEqual([14, 14, 20]);
      expect([hp(r, "p1"), hp(r, "p2")]).toEqual([base.startHp - 8, base.startHp - 6]);
    });

    it("a hostile aimed at takes the splash on top of the hit, as a targeted player does", () => {
      const { s, ids: [a, b] } = withIntruders(splashHit(6));
      const r = must(applyAction(s, "p0", shoot(a!)));
      expect([hostileHp(r, a!), hostileHp(r, b!)]).toEqual([12, 14]);
      for (const id of ["p1", "p2"]) expect(hp(r, id)).toBe(base.startHp - 6);
    });

    it("a hostile the splash kills dies, credited to the shooter", () => {
      const { s, ids: [a, b] } = withIntruders(splashHit(6));
      s.hostiles.find((h) => h.id === b)!.hp = 6;
      const r = must(applyAction(s, "p0", shoot(a!)));
      expect(hostileHp(r, b!)).toBeUndefined();
      expect(r.log.some((e) => e.key === "hostileDied")).toBe(true);
      expect(player(r, "p0").stats.hostiles_killed).toBe(1);
    });

    it("a hostile the hit kills is skipped by the splash", () => {
      const { s, ids: [a, b] } = withIntruders(splashHit(6));
      s.hostiles.find((h) => h.id === a)!.hp = 2;
      const r = must(applyAction(s, "p0", shoot(a!)));
      expect(hostileHp(r, a!)).toBeUndefined();
      expect(hostileHp(r, b!)).toBe(14);
      expect(r.log.filter((e) => e.key === "hostileDied")).toHaveLength(1);
    });

    it("the 50% fumble splash reaches the hostiles when it lands, and nobody when it doesn't", () => {
      const fumble = (seed: number) => withIntruders(tuned("missile_launcher", {
        accuracy: 0,
        missOutcomes: [{ weight: 1, fumble: true, log: "ROCKET_LAUNCHER_FUMBLE_8_SPLASH_50_PERCENT_4_ITEMS", effects: { splashDamage: { amount: 8, chance: 0.5 } } }],
      }), seed);
      const seen = new Set<string>();
      for (let seed = 1; seed <= 20; seed++) {
        const { s, ids: [a, b, away] } = fumble(seed);
        const r = must(applyAction(s, "p0", shoot("p1")));
        const landed = hp(r, "p1") < base.startHp;
        seen.add(String(landed));
        expect([hostileHp(r, a!), hostileHp(r, b!), hostileHp(r, away!)]).toEqual(landed ? [12, 12, 20] : [20, 20, 20]);
      }
      expect(seen).toEqual(new Set(["true", "false"]));
    });
  });

  it("a missed rocket hurts no one on a plain miss", () => {
    const r = must(applyAction(ship("missile_launcher", tuned("missile_launcher", {
      accuracy: 0,
      missOutcomes: [{ weight: 1, log: "ROCKET_LAUNCHER_MISS_10_ITEMS" }],
    })), "p0", shoot("p1")));
    for (const id of ["p0", "p1", "p2"]) expect(hp(r, id)).toBe(base.startHp);
    expect(viewFor(r, "p1").log.some((e) => e.key === "ROCKET_LAUNCHER_MISS_10_ITEMS")).toBe(true);
  });

  it("the grenade is used up and hurts the thrower at most 3", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const r = must(applyAction(ship("grenade", base, seed), "p0", blast));
      expect(r.items.some((i) => i.id === "w")).toBe(false);
      expect(base.startHp - hp(r, "p0")).toBeLessThanOrEqual(3);
      expect(base.startHp - hp(r, "p1")).toBeLessThanOrEqual(10);
    }
  });

  it("is offered once with no target, even alone in the room", () => {
    const s = ship("grenade");
    player(s, "p1").room = player(s, "p2").room = "REFECTORY";
    expect(offered(s, "p0").filter((a) => a.type === "attack")).toEqual([blast]);
  });
});

describe("attack rules", () => {
  it("is aggressive, so Pacifist applies", () => {
    expect(ACTIONS.attack.tags).toEqual(["aggressive"]);
  });

  it("is melee with a knife, and only then; a punch is melee too", () => {
    const tagsOf = (weapon: string) => option(ship(weapon), "p0", (a) => a.type === "attack").tags;
    expect(tagsOf("knife")).toEqual(["aggressive", "melee"]);
    expect(tagsOf("blaster")).toEqual(["aggressive"]);
    expect(ACTIONS.punch.tags).toEqual(["aggressive", "melee"]);
  });

  it("the knife may make you dirty; guns don't", () => {
    const dirtyAfter = (weapon: string) => {
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) if (player(must(applyAction(ship(weapon, base, seed), "p0", shoot("p1"))), "p0").statuses.includes("dirty")) n++;
      return n;
    };
    expect(dirtyAfter("blaster")).toBe(0);
    expect(dirtyAfter("knife")).toBeGreaterThan(0);
  });

  it("is not leaked to other rooms", () => {
    const r = must(applyAction(ship("blaster", tuned("blaster", { accuracy: 1 })), "p0", shoot("p1")));
    expect(JSON.stringify(viewFor(r, "p3").log)).not.toContain("attack");
  });

  it("charged weapons start full, also from a start item", () => {
    const s = createGame(seats, { ...base, startItems: [{ type: "machine_gun", room: "SICK_BAY" }] }, 1);
    expect(s.items.find((i) => i.type === "machine_gun")?.charges).toBe(12);
  });

  it("parses from client input", () => {
    const parse = (action: unknown) => parseGameMessage(JSON.stringify({ type: "action", action }));
    expect(parse(shoot("p1"))).toEqual({ type: "action", action: shoot("p1") });
    expect(parse(blast)).toEqual({ type: "action", action: blast });
    expect(parse({ type: "attack", weapon: "w", target: 3 })).toBeNull();
    expect(parse({ type: "attack" })).toBeNull();
  });
});

describe("combat outcomes", () => {
  it("applies hit instantKill, damageDelta, apLoss, and injuries", () => {
    const killCfg = tuned("blaster", {
      accuracy: 1,
      hitOutcomes: [{ weight: 1, critical: true, log: "BLASTER_TARGET_HEADSHOT", effects: { instantKill: "target" } }],
    });
    const killed = must(applyAction(ship("blaster", killCfg), "p0", shoot("p1")));
    expect(player(killed, "p1").alive).toBe(false);
    expect(viewFor(killed, "p2").log.some((e) => e.key === "BLASTER_TARGET_HEADSHOT")).toBe(true);

    const apInjuryCfg = tuned("blaster", {
      accuracy: 1,
      hitOutcomes: [
        {
          weight: 1,
          critical: true,
          log: "BLASTER_SHOOTER_PLUS_1_DAMAGE_TARGET_REMOVE_2_AP",
          effects: {
            damageDelta: 1,
            apLoss: { who: "target", amount: 2 },
            injuries: [{ who: "target", injury: "damaged_ears_injury", chance: 1 }],
          },
        },
      ],
    });
    const s = ship("blaster", apInjuryCfg);
    const apBefore = player(s, "p1").ap;
    const hit = must(applyAction(s, "p0", shoot("p1")));
    const lost = base.startHp - hp(hit, "p1");
    expect(lost).toBeGreaterThanOrEqual(W.blaster!.damage[0] + 1);
    expect(lost).toBeLessThanOrEqual(W.blaster!.damage[1] + 1);
    expect(player(hit, "p1").ap).toBe(Math.max(0, apBefore - 2));
    expect(player(hit, "p1").statuses).toContain("damaged_ears_injury");
  });

  it("applies random injuries and breakRandomItems on area hits", () => {
    const cfg = tuned("grenade", {
      accuracy: 1,
      hitOutcomes: [
        {
          weight: 1,
          critical: true,
          log: "GRENADE_CRITICAL_THROW_SPLASH_DAMAGE_ALL_BREAK_ITEMS_SPLASH_WOUNDS",
          effects: { weaponEffect: "destroy", breakRandomItems: 2, injuries: [{ who: "splash", injury: "random", chance: 1, count: 2 }] },
        },
      ],
    });
    const s = ship("grenade", cfg);
    s.items.push(
      { id: "b1", type: "blaster", at: { kind: "room", id: "SICK_BAY" } },
      { id: "b2", type: "knife", at: { kind: "room", id: "SICK_BAY" } },
      { id: "b3", type: "extinguisher", at: { kind: "room", id: "SICK_BAY" } },
    );
    const r = must(applyAction(s, "p0", blast));
    expect(r.items.filter((i) => i.at.kind === "room" && i.at.id === "SICK_BAY" && i.broken)).toHaveLength(2);
    expect(player(r, "p1").statuses.some((st) => base.diseases.allInjuries.includes(st))).toBe(true);
    expect(player(r, "p2").statuses.some((st) => base.diseases.allInjuries.includes(st))).toBe(true);
    expect(player(r, "p3").statuses.some((st) => base.diseases.allInjuries.includes(st))).toBe(false);
  });

  describe("breakRandomItems breaks items and equipment from one pool, silently (#238)", () => {
    const blow = (count: number, items: number, equipment: number, seed = 0) => {
      const cfg = tuned("grenade", { accuracy: 1, hitOutcomes: [{ weight: 1, log: "GRENADE_SUCCESSFUL_THROW_SPLASH_DAMAGE_ALL", effects: { weaponEffect: "destroy", breakRandomItems: count } }] });
      const s = ship("grenade", cfg);
      s.rng += seed;
      s.items = s.items.filter((i) => i.at.kind !== "room" || i.at.id !== "SICK_BAY");
      for (let i = 0; i < items; i++) s.items.push({ id: `k${i}`, type: "knife", at: { kind: "room", id: "SICK_BAY" } });
      s.equipment.SICK_BAY = Array.from({ length: equipment }, (_, i) => ({ id: `e${i}`, type: "SHOWER" }));
      s.equipment.SICK_BAY.push({ id: "solid", type: "BED" });
      const next = must(applyAction(s, "p0", blast));
      return {
        s,
        next,
        items: next.items.filter((i) => i.id.startsWith("k") && i.broken).length,
        equipment: next.equipment.SICK_BAY!.filter((e) => e.broken).map((e) => e.id),
      };
    };

    it("breaks `count` things in total, items and equipment alike", () => {
      let items = 0;
      let equipment = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const r = blow(2, 3, 3, seed);
        expect(r.items + r.equipment.length).toBe(2);
        items += r.items;
        equipment += r.equipment.length;
      }
      expect(items).toBeGreaterThan(20);
      expect(equipment).toBeGreaterThan(20);
    });

    it("breaks everything breakable when the count is higher, and never unbreakable equipment", () => {
      const r = blow(10, 1, 2);
      expect([r.items, r.equipment]).toEqual([1, ["e0", "e1"]]);
    });

    it("is not announced, and leaves other rooms alone", () => {
      const r = blow(10, 1, 2);
      expect(r.next.chat).toEqual(r.s.chat);
      for (const [room, list] of Object.entries(r.next.equipment)) if (room !== "SICK_BAY") expect(list).toEqual(r.s.equipment[room]);
    });
  });

  it("applies miss weaponEffect (drop/break), apLoss, self-injury, and backfire instantKill", () => {
    const dropCfg = tuned("blaster", {
      accuracy: 0,
      missOutcomes: [
        {
          weight: 1,
          fumble: true,
          log: "BLASTER_SHOOTER_MINUS_1_AP_SHOOTER_DROP_WEAPON_SHOOTER_RANDOM_INJURY",
          effects: { apLoss: { who: "attacker", amount: 1 }, weaponEffect: "drop", injuries: [{ who: "attacker", injury: "random", chance: 1 }] },
        },
      ],
    });
    const dropped = must(applyAction(ship("blaster", dropCfg), "p0", shoot("p1")));
    expect(dropped.items.find((i) => i.id === "w")?.at).toEqual({ kind: "room", id: "SICK_BAY" });
    expect(player(dropped, "p0").ap).toBe(base.startAp - base.weapons.cost.ap - 1);
    expect(player(dropped, "p0").statuses.some((st) => base.diseases.allInjuries.includes(st))).toBe(true);

    const breakCfg = tuned("knife", {
      accuracy: 0,
      missOutcomes: [
        {
          weight: 1,
          fumble: true,
          log: "KNIFE_BREAK_WEAPON_SHOOTER_TORN_TONGUE",
          effects: { weaponEffect: "break", injuries: [{ who: "attacker", injury: "torn_tongue_injury", chance: 1 }] },
        },
      ],
    });
    const broken = must(applyAction(ship("knife", breakCfg), "p0", shoot("p1")));
    expect(broken.items.find((i) => i.id === "w")?.broken).toBe(true);
    expect(player(broken, "p0").statuses).toContain("torn_tongue_injury");

    const backfireCfg = tuned("missile_launcher", {
      accuracy: 0,
      missOutcomes: [
        { weight: 1, fumble: true, log: "ROCKET_LAUNCHER_FUMBLE_6_ITEMS_BACKFIRE_ROCKETTED", effects: { instantKill: "attacker" } },
      ],
    });
    const backfired = must(applyAction(ship("missile_launcher", backfireCfg), "p0", shoot("p1")));
    expect(player(backfired, "p0").alive).toBe(false);
    expect(player(backfired, "p1").alive).toBe(true);
  });

  it("folds outcome weights through attacker modifiers (gunman increases critical hits)", () => {
    const cfg = tuned("blaster", {
      accuracy: 1,
      hitOutcomes: [
        { weight: 10, log: "BLASTER_SUCCESSFUL_SHOT" },
        { weight: 10, critical: true, log: "BLASTER_TARGET_HEADSHOT", effects: { instantKill: "target" } },
      ],
    });
    let baseCrits = 0;
    let gunmanCrits = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const s1 = ship("blaster", cfg, seed);
      if (!player(must(applyAction(s1, "p0", shoot("p1"))), "p1").alive) baseCrits++;
      const s2 = ship("blaster", cfg, seed);
      player(s2, "p0").skills.push("gunman");
      if (!player(must(applyAction(s2, "p0", shoot("p1"))), "p1").alive) gunmanCrits++;
    }
    expect(gunmanCrits).toBeGreaterThan(baseCrits);
  });

  it("attackWithHeldWeapon delegates to AttackAction outcomes and effects", () => {
    const cfg = tuned("blaster", {
      accuracy: 0,
      missOutcomes: [
        {
          weight: 1,
          fumble: true,
          log: "BLASTER_SHOOTER_DROP_WEAPON",
          effects: { weaponEffect: "drop" },
        },
      ],
    });
    const s = ship("blaster", cfg);
    attackWithHeldWeapon(s, player(s, "p0"));
    expect(s.log.some((e) => e.key === "BLASTER_SHOOTER_DROP_WEAPON")).toBe(true);
    expect(s.items.find((i) => i.id === "w")?.at).toEqual({ kind: "room", id: "SICK_BAY" });
  });

  it("keeps combat injuries private in viewFor while combat log lines stay room-public", () => {
    const cfg = tuned("blaster", {
      accuracy: 1,
      hitOutcomes: [
        {
          weight: 1,
          critical: true,
          log: "BLASTER_SHOOTER_PLUS_1_DAMAGE_TARGET_DAMAGED_EARS",
          effects: { damageDelta: 1, injuries: [{ who: "target", injury: "damaged_ears_injury", chance: 1 }] },
        },
      ],
    });
    const r = must(applyAction(ship("blaster", cfg), "p0", shoot("p1")));
    expect(viewFor(r, "p1").statuses).toContain("damaged_ears_injury");
    expect(viewFor(r, "p2").players.find((o) => o.id === "p1")?.statuses).not.toContain("damaged_ears_injury");
    expect(viewFor(r, "p2").log.some((e) => e.key === "BLASTER_SHOOTER_PLUS_1_DAMAGE_TARGET_DAMAGED_EARS")).toBe(true);
    expect(viewFor(r, "p3").log.some((e) => e.key === "BLASTER_SHOOTER_PLUS_1_DAMAGE_TARGET_DAMAGED_EARS")).toBe(false);
  });

  it("replays combat outcomes deterministically from stored inputs", () => {
    const replaySeats = makeSeats(16);
    const replayConfig = noCharacterModifiers(testConfig({ startInventory: ["knife"] }));
    const setup: GameSetup = { seats: replaySeats, config: replayConfig, seed: 42, rulesVersion: "test" };
    let s = startGame(setup);
    const attackAction = offered(s, "p0").find((a) => a.type === "attack")!;
    expect(attackAction).toBeDefined();
    const inputs: Input[] = [{ by: "p0", type: "action", action: attackAction, at: 1 }];
    s = must(applyInput(s, inputs[0]!));
    const due = nextDue(s);
    if (due !== null) {
      const tickInput: Input = { type: "tick", at: due };
      inputs.push(tickInput);
      s = must(applyInput(s, tickInput));
    }
    const replayed = replayGame(setup, JSON.parse(JSON.stringify(inputs)) as Input[]);
    expect(replayed).toEqual(s);
    expect(replayed.log.length).toBeGreaterThan(0);
  });
});

describe("weapon injury pools", () => {
  it("maps each weapon to its kind of wound", () => {
    const pools = Object.fromEntries(Object.entries(W).map(([type, w]) => [type, w.injuryPool]));
    expect(pools).toEqual({
      knife: "blade",
      stun_stick: "blunt",
      stun_gun: "bullet",
      blaster: "bullet",
      customized_blaster: "bullet",
      rebel_blaster: "bullet",
      natamy_riffle: "bullet",
      sniper_riffle: "bullet",
      machine_gun: "bullet",
      missile_launcher: "explosive",
      grenade: "explosive",
    });
  });

  it("draws a random injury from the weapon's pool", () => {
    const d = base.diseases;
    for (const [weapon, pool] of [["knife", d.bladeInjuries], ["blaster", d.bulletInjuries], ["stun_stick", d.bluntInjuries]] as const) {
      const cfg = tuned(weapon, {
        accuracy: 1,
        hitOutcomes: [{ weight: 1, log: "BLASTER_TARGET_RANDOM_INJURY", effects: { injuries: [{ who: "target", injury: "random", chance: 1 }] } }],
      });
      const seen = new Set<string>();
      for (let seed = 1; seed <= 60; seed++) {
        const r = must(applyAction(ship(weapon, cfg, seed), "p0", shoot("p1")));
        for (const m of player(r, "p1").modifiers) if (m.endsWith("_injury")) seen.add(m);
      }
      expect(seen.size, weapon).toBeGreaterThan(1);
      for (const id of seen) expect([...pool, ...Object.values(INJURY_UPGRADES)], `${weapon} ${id}`).toContain(id);
    }
  });
});
