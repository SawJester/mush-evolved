// The pirate (owner, 2026-12-06): a named hostile that fights with the weapons it holds, in a fixed order of preference.

import { describe, expect, it } from "vitest";
import { HOSTILE_ATTACK, INTRUDER, PIRATE, giveHostileItem, hostileItems, hostileKinds, spawnHostile } from "../src/hostiles.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameConfig, GameState, ItemState } from "../src/types.ts";
import type { DeepPartial } from "./support.ts";
import { makeSeats, mustApply, nextCycle, player, testConfig } from "./support.ts";

const base = testConfig();
const ROOM = Object.keys(base.rooms).find((r) => base.rooms[r]!.length >= 2)!;
const ELSEWHERE = Object.keys(base.rooms).find((r) => r !== ROOM && !base.rooms[ROOM]!.includes(r))!;
const NAMES = ["Steve", "Bob", "Jack", "Butch", "Xor", "G"];

/** Every weapon always hits, with only its plain outcome (no crits, no fumbles). */
const plainHits: DeepPartial<GameConfig> = {
  punch: { successChance: 1, crit: { chance: 0 } },
  weapons: {
    types: Object.fromEntries(
      Object.entries(base.weapons.types).map(([type, w]) => [type, { accuracy: 1, hitOutcomes: [{ ...w.hitOutcomes[0]!, critical: undefined, effects: undefined }] }]),
    ),
  },
};

/** p0 and p1 share ROOM with a pirate (p1 elsewhere when `alone`); p2 is elsewhere. */
function ship(overrides: DeepPartial<GameConfig> = {}, alone = false): { s: GameState; id: string } {
  const s = createGame(makeSeats(3), testConfig(overrides), 7);
  player(s, "p0").room = ROOM;
  player(s, "p1").room = alone ? ELSEWHERE : ROOM;
  player(s, "p2").room = ELSEWHERE;
  for (const p of s.players) p.hp = p.maxHp = 99;
  const id = spawnHostile(s, PIRATE, ROOM).id;
  // Empty-handed, so each test arms it as it needs (its starting Stun Stick has its own test).
  s.items = s.items.filter((i) => i.at.kind !== "hostile");
  return { s, id };
}

const pirate = (s: GameState, id: string) => s.hostiles.find((h) => h.id === id);

/** Hands the pirate a new item of `type`, with its charges (`charges` overrides them). */
function arm(s: GameState, id: string, type: string, charges?: number): ItemState {
  const start = s.config.weapons.types[type]?.charges;
  const item: ItemState = { id: `${type}-${s.nextItemId++}`, type: type as ItemState["type"], at: { kind: "room", id: ROOM }, ...((charges ?? start) !== undefined && { charges: charges ?? start }) };
  s.items.push(item);
  expect(giveHostileItem(s, pirate(s, id)!, item)).toBe(true);
  return item;
}

/** The pirate's log lines since `from`. */
const linesSince = (s: GameState, from: number) => s.log.slice(from).filter((e) => e.params?.hostile === PIRATE);

/** What the pirate did on its next turn: the key and weapon of its first line. */
function turn(s: GameState): { next: GameState; key: string; item: unknown } {
  const from = s.log.length;
  const next = nextCycle(s);
  const line = linesSince(next, from)[0]!;
  return { next, key: line.key, item: line.params?.item };
}

/** Its answer to p0's punch: the first of its lines aimed at p0 (the punch lands, the pirate survives it). */
function answer(s: GameState, id: string): { key: string; item: unknown } | undefined {
  pirate(s, id)!.hp = 99;
  const from = s.log.length;
  const line = linesSince(mustApply(s, "p0", { type: "punch", target: id }), from).find((e) => e.params?.target === player(s, "p0").character && !e.key.startsWith("punch"));
  return line && { key: line.key, item: line.params?.item };
}

describe("pirates", () => {
  it("pins its placeholder numbers and names: the intruder's, with names", () => {
    const { names, ...stats } = base.hostiles.kinds[PIRATE]!;
    expect(names).toEqual(NAMES);
    expect(stats).toEqual(base.hostiles.kinds[INTRUDER]);
  });

  it("spawns with a name from the list, one no living pirate has while any is free", () => {
    const s = createGame(makeSeats(3), testConfig(), 7);
    const spawned = NAMES.map(() => spawnHostile(s, PIRATE, ROOM).name);
    expect([...spawned].sort()).toEqual([...NAMES].sort());
    expect(NAMES).toContain(spawnHostile(s, PIRATE, ROOM).name);
    expect(spawnHostile(s, INTRUDER, ROOM).name).toBeUndefined();
  });

  it("shows its name in its room's view and in its log lines", () => {
    const { s, id } = ship(plainHits);
    const { name } = pirate(s, id)!;
    expect(viewFor(s, "p0").hostiles).toEqual([expect.objectContaining({ id, kind: PIRATE, name })]);
    const from = s.log.length;
    const next = nextCycle(s);
    expect(linesSince(next, from)[0]!.params).toMatchObject({ hostile: PIRATE, hostileName: name });
  });

  describe("fights with its best weapon", () => {
    it("a grenade or rocket launcher first, with two or more players in the room", () => {
      for (const explosive of ["grenade", "missile_launcher"]) {
        const { s, id } = ship(plainHits);
        arm(s, id, "blaster");
        arm(s, id, explosive);
        expect(turn(s).item).toBe(explosive);
      }
    });

    it("not with only one player there: a gun instead", () => {
      const { s, id } = ship(plainHits, true);
      arm(s, id, "grenade");
      arm(s, id, "blaster");
      expect(turn(s)).toMatchObject({ key: "hostileAttackHit", item: "blaster" });
    });

    it("then a gun with a charge left, over the knife", () => {
      const { s, id } = ship(plainHits);
      arm(s, id, "knife");
      arm(s, id, "blaster");
      expect(turn(s).item).toBe("blaster");
    });

    // Guns and the stun stick regain a charge at each cycle change, before its turn: an empty one shows in its answer to a punch.
    it("an empty gun is skipped: the knife, over a charged stun stick", () => {
      const { s, id } = ship(plainHits);
      arm(s, id, "blaster", 0);
      arm(s, id, "stun_stick");
      arm(s, id, "knife");
      expect(answer(s, id)).toMatchObject({ key: "hostileAttackHit", item: "knife" });
    });

    it("then a stun stick with a charge, over a punch", () => {
      const { s, id } = ship(plainHits);
      arm(s, id, "stun_stick");
      expect(turn(s).item).toBe("stun_stick");
    });

    it("a punch with only an empty stun stick", () => {
      const { s, id } = ship(plainHits);
      arm(s, id, "stun_stick", 0);
      expect(answer(s, id)?.key).toBe("hostilePunched");
    });

    it("moves when nobody is in its room", () => {
      const { s, id } = ship(plainHits);
      arm(s, id, "blaster");
      player(s, "p0").room = player(s, "p1").room = ELSEWHERE;
      expect(turn(s).key).toBe("hostileLeft");
    });
  });

  it("a gun hit damages its target, spends a charge and the AP", () => {
    const { s, id } = ship(plainHits, true);
    const gun = arm(s, id, "blaster");
    const before = { hp: player(s, "p0").hp, ap: pirate(s, id)!.ap };
    const { next } = turn(s);
    const [min, max] = s.config.weapons.types.blaster!.damage;
    const lost = before.hp - player(next, "p0").hp;
    expect(lost).toBeGreaterThanOrEqual(min);
    expect(lost).toBeLessThanOrEqual(max);
    expect(next.items.find((i) => i.id === gun.id)!.charges).toBe(gun.charges! - 1);
    // Its regain comes first, then the attack's price.
    expect(pirate(next, id)!.ap).toBe(Math.min(s.config.hostiles.kinds[PIRATE]!.maxAp, before.ap + s.config.hostiles.kinds[PIRATE]!.apPerCycle) - s.config.weapons.cost.ap);
  });

  it("a grenade hits every player in the room and is used up", () => {
    const { s, id } = ship(plainHits);
    s.config = { ...s.config, weapons: { ...s.config.weapons, types: { ...s.config.weapons.types, grenade: { ...s.config.weapons.types.grenade!, damage: [2, 2], selfDamage: undefined } } } };
    const grenade = arm(s, id, "grenade");
    const { next, key } = turn(s);
    expect(key).toBe("hostileAttackArea");
    expect([player(next, "p0").hp, player(next, "p1").hp, player(next, "p2").hp]).toEqual([97, 97, 99]);
    expect(next.items.some((i) => i.id === grenade.id)).toBe(false);
  });

  it("takes a weapon's self-damage, and can die of it, dropping what it holds", () => {
    const { s, id } = ship(plainHits);
    const rocket = arm(s, id, "missile_launcher");
    const knife = arm(s, id, "knife");
    const { selfDamage } = s.config.weapons.types.missile_launcher!;
    pirate(s, id)!.hp = selfDamage![0];
    const { next } = turn(s);
    expect(pirate(next, id)).toBeUndefined();
    expect(next.items.find((i) => i.id === knife.id)!.at).toEqual({ kind: "room", id: ROOM });
    expect(next.items.find((i) => i.id === rocket.id)!.at).toEqual({ kind: "room", id: ROOM });
  });

  it("drops a fumbled weapon on the floor and loses the AP, but takes no injury", () => {
    const fumble = { weight: 1, fumble: true, log: "x", effects: { apLoss: { who: "attacker", amount: 1 }, weaponEffect: "drop", injuries: [{ who: "attacker", injury: "random", chance: 1 }] } };
    const { s, id } = ship({ weapons: { types: { blaster: { accuracy: 0, missOutcomes: [fumble] } } } } as DeepPartial<GameConfig>, true);
    const gun = arm(s, id, "blaster");
    const { next, key } = turn(s);
    expect(key).toBe("hostileAttackMissed");
    expect(next.items.find((i) => i.id === gun.id)!.at).toEqual({ kind: "room", id: ROOM });
    const k = s.config.hostiles.kinds[PIRATE]!;
    expect(pirate(next, id)!.ap).toBe(Math.min(k.maxAp, pirate(s, id)!.ap + k.apPerCycle) - s.config.weapons.cost.ap - 1);
  });

  it("answers a melee attack with its best weapon at the attacker", () => {
    const { s, id } = ship(plainHits);
    arm(s, id, "knife");
    const from = s.log.length;
    const next = mustApply(s, "p0", { type: "punch", target: id });
    const answer = linesSince(next, from).find((e) => e.key.startsWith("hostileAttack"));
    expect(answer?.params).toMatchObject({ target: player(s, "p0").character, item: "knife" });
  });

  it("doesn't fight through a Ceasefire", () => {
    const { s, id } = ship(plainHits);
    arm(s, id, "blaster");
    s.ceasefires[ROOM] = 5;
    expect(turn(s).key).toBe("hostileLeft");
  });

  it("spawns holding a charged Stun Stick", () => {
    const s = createGame(makeSeats(3), testConfig(), 7);
    const pirate = spawnHostile(s, PIRATE, ROOM);
    expect(hostileItems(s, pirate).map((i) => [i.type, i.charges])).toEqual([["stun_stick", s.config.weapons.types.stun_stick!.charges]]);
    expect(hostileItems(s, spawnHostile(s, INTRUDER, ROOM))).toEqual([]);
  });

  describe("picks up items when nobody is in its room", () => {
    /** The pirate alone in ROOM, empty-handed, with `types` on the floor. */
    function alone(...types: string[]) {
      const { s, id } = ship();
      player(s, "p0").room = player(s, "p1").room = ELSEWHERE;
      for (const type of types) s.items.push({ id: `floor-${type}-${s.nextItemId++}`, type: type as ItemState["type"], at: { kind: "room", id: ROOM } });
      return { s, id };
    }
    const held = (s: GameState, id: string) => hostileItems(s, pirate(s, id)!).map((i) => i.type);
    /** What it picked up, in order, from its log lines. */
    const took = (s: GameState) => s.log.filter((e) => e.key === "hostileTook").map((e) => e.params?.item);

    it("one a turn, as its action, by its order: weapons, armor, helmet, lens, other, scrap, consumables", () => {
      let { s, id } = alone("fruit_banana", "metal_scraps", "duct_tape", "ncc_lens", "sniper_helmet", "plastenite_armor", "knife");
      for (let i = 0; i < 3; i++) {
        s = nextCycle(s);
        expect(pirate(s, id)!.room).toBe(ROOM);
      }
      expect(took(s)).toEqual(["knife", "plastenite_armor", "sniper_helmet"]);
    });

    it("logs each pickup publicly in the room, with its name", () => {
      const { s, id } = alone("knife");
      const next = nextCycle(s);
      expect(next.log.at(-1)).toMatchObject({ key: "hostileTook", params: { hostile: PIRATE, hostileName: pirate(s, id)!.name, item: "knife" } });
    });

    it("takes other items, scrap and consumables in that order when it has room", () => {
      let { s, id } = alone("fruit_banana", "metal_scraps", "duct_tape");
      for (let i = 0; i < 3; i++) s = nextCycle(s);
      expect(took(s)).toEqual(["duct_tape", "metal_scraps", "fruit_banana"]);
      expect(held(s, id)).toHaveLength(3);
    });

    it("never takes the Hacker Kit, the Mad Kube, Schrodinger, a drone, a corpse, a hidden or a private item: it moves on", () => {
      const { s, id } = alone("hacker_kit", "mad_kube", "body_cat", "support_drone", "corpse");
      s.items.push({ id: "hid", type: "knife", at: { kind: "room", id: ROOM }, hiddenBy: "p0" });
      s.items.push({ id: "mine", type: "super_talky", at: { kind: "room", id: ROOM }, privateTo: "p0" });
      const next = nextCycle(s);
      expect(held(next, id)).toEqual([]);
      expect(pirate(next, id)!.room).not.toBe(ROOM);
    });

    it("doesn't pick up with a player in the room", () => {
      const { s, id } = alone("duct_tape");
      player(s, "p0").room = ROOM;
      expect(held(nextCycle(s), id)).toEqual([]);
    });

    it("full, drops its lowest item to take a weapon, armor, helmet or lens", () => {
      const { s, id } = alone("ncc_lens");
      for (const type of ["duct_tape", "fruit_banana", "metal_scraps"]) arm(s, id, type);
      const next = nextCycle(s);
      expect(held(next, id).sort()).toEqual(["duct_tape", "metal_scraps", "ncc_lens"]);
      expect(next.items.find((i) => i.type === "fruit_banana")!.at).toEqual({ kind: "room", id: ROOM });
      expect(next.log.slice(-2).map((e) => e.key)).toEqual(["hostileDropped", "hostileTook"]);
    });

    it("full, doesn't swap for an item that isn't kept gear, even a better-ranked one", () => {
      const { s, id } = alone("duct_tape");
      for (const type of ["fruit_banana", "fruit_banana", "metal_scraps"]) arm(s, id, type);
      const next = nextCycle(s);
      expect(held(next, id).sort()).toEqual(["fruit_banana", "fruit_banana", "metal_scraps"]);
      expect(pirate(next, id)!.room).not.toBe(ROOM);
    });

    it("never drops a weapon, armor, helmet or lens, even for a weapon", () => {
      const { s, id } = alone("blaster");
      for (const type of ["ncc_lens", "plastenite_armor", "sniper_helmet"]) arm(s, id, type);
      const next = nextCycle(s);
      expect(held(next, id).sort()).toEqual(["ncc_lens", "plastenite_armor", "sniper_helmet"]);
      expect(pirate(next, id)!.room).not.toBe(ROOM);
    });
  });

  describe("its gear works for it as for a player", () => {
    it("Plastenite Armor takes damage off a punch, but not a crit", () => {
      const fixed = { punch: { successChance: 1, effect: { damage: [3, 3] }, crit: { chance: 0, damage: [3, 3] } } } as DeepPartial<GameConfig>;
      const { s, id } = ship(fixed);
      arm(s, id, "plastenite_armor");
      const start = pirate(s, id)!.hp;
      const hit = mustApply(s, "p0", { type: "punch", target: id });
      expect(start - pirate(hit, id)!.hp).toBe(3 - s.config.plasteniteArmor.absorb);
      const crit = ship({ punch: { successChance: 1, crit: { chance: 1, damage: [3, 3] } } } as DeepPartial<GameConfig>);
      arm(crit.s, crit.id, "plastenite_armor");
      expect(pirate(crit.s, crit.id)!.hp - pirate(mustApply(crit.s, "p0", { type: "punch", target: crit.id }), crit.id)!.hp).toBe(3);
    });

    it("a Sniper Helmet (each) and an NCC Lens (once) raise its gun's odds, capped at 99%; not the knife's", () => {
      const { s, id } = ship({}, true);
      const gun = arm(s, id, "blaster");
      const knife = arm(s, id, "knife");
      const kind = hostileKinds()[PIRATE]!;
      const odds = (weapon: ItemState) => kind.chance(s, pirate(s, id)!, { action: HOSTILE_ATTACK, data: { type: "attack", weapon: weapon.id, target: "p0" } });
      const base = s.config.weapons.types.blaster!.accuracy;
      expect(odds(gun)).toBeCloseTo(base);
      arm(s, id, "sniper_helmet");
      expect(odds(gun)).toBeCloseTo(Math.min(0.99, base * s.config.sniperHelmet.crewAccuracyFactor));
      expect(odds(knife)).toBeCloseTo(s.config.weapons.types.knife!.accuracy);
      s.items = s.items.filter((i) => i.type !== "knife");
      arm(s, id, "ncc_lens");
      expect(odds(gun)).toBeCloseTo(Math.min(0.99, base * s.config.sniperHelmet.crewAccuracyFactor * s.config.nccLens.crewAccuracyFactor));
    });
  });
});
