// The pirate (owner, 2026-12-06): a named hostile that fights with the weapons it holds, in a fixed order of preference.

import { describe, expect, it } from "vitest";
import { HOSTILE_ATTACK, INTRUDER, PIRATE, giveHostileItem, hostileItems, hostileKinds, spawnHostile } from "../src/hostiles.ts";
import { damageHunter, newHunter } from "../src/hunters.ts";
import { breakDoor, doorId } from "../src/doors.ts";
import { shortestPath } from "../src/paths.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameConfig, GameState, ItemState } from "../src/types.ts";
import type { DeepPartial } from "./support.ts";
import { makeSeats, mustApply, nextCycle, player, testConfig } from "./support.ts";

const base = testConfig();
const ROOM = Object.keys(base.rooms).find((r) => base.rooms[r]!.length >= 2)!;
const ELSEWHERE = Object.keys(base.rooms).find((r) => r !== ROOM && !base.rooms[ROOM]!.includes(r))!;
const NAMES = ["Steven", "Bob", "Jack", "Butch", "Xor", "G", "Arthur", "Argos", "Baxter", "Balquix", "Cobalt", "Celery", "Dex", "Dax", "Euler", "Entrax", "Flynt", "Fault", "Graves", "Gloom", "Gold", "Hollows", "Hector", "Iggy", "Jollybeard", "Krill", "Lax", "Logos", "Malcolm", "Malice", "Nitro", "Octo", "Pepper", "Pi", "Quarters", "Qu", "Roaster", "Red", "Starlight", "Splinters", "Torm", "Tricky", "Uni", "Underbite", "Vin", "Vengeance", "Ward", "Watch", "Wiggles", "X-Ray", "Xylo", "Yeller", "Yield", "Zorg", "Zeta"];

/** Every weapon always hits, with only its plain outcome (no crits, no fumbles). */
const plainHits: DeepPartial<GameConfig> = {
  punch: { successChance: 1, crit: { chance: 0 }, nose: { chance: 0 } },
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
  // Empty-handed, so each test arms it as it needs (its starting weapon has its own tests).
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
  it("pins its numbers and names: 10 HP (owner, 2026-12-09), moves for 1 MP (owner, 2026-12-11), the rest the intruder's placeholders, with names", () => {
    const { names, depart, startWeapons: _startWeapons, guards: _guards, hp, move, ...stats } = base.hostiles.kinds[PIRATE]!;
    const { hp: _intruderHp, move: _intruderMove, ...intruder } = base.hostiles.kinds[INTRUDER]!;
    expect(hp).toBe(10);
    expect(move).toEqual({ cost: { ap: 0, mp: 1 } });
    expect(names).toEqual(NAMES);
    expect(depart).toEqual({ cost: { ap: 2 } });
    expect(stats).toEqual(intruder);
  });

  it("spawns with a name from the list, one no living pirate has while any is free", () => {
    const s = createGame(makeSeats(3), testConfig(), 7);
    const spawned = NAMES.map(() => spawnHostile(s, PIRATE, ROOM).name);
    expect([...spawned].sort()).toEqual([...NAMES].sort());
    expect(NAMES).toContain(spawnHostile(s, PIRATE, ROOM).name);
    expect(spawnHostile(s, INTRUDER, ROOM).name).toBeUndefined();
  });

  it("shows the guardian status over its head in its room's view, as it holds players back; an intruder shows none", () => {
    const { s, id } = ship(plainHits);
    const intruder = spawnHostile(s, INTRUDER, pirate(s, id)!.room);
    const hostiles = viewFor(s, "p0").hostiles;
    expect(hostiles.find((h) => h.id === id)?.statuses).toEqual(["guardian"]);
    expect(hostiles.find((h) => h.id === intruder.id)?.statuses).toBeUndefined();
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

  it("its rocket's splash hits the players and the other hostiles in the room, not itself (owner, 2026-12-12)", () => {
    const { s, id } = ship({ weapons: { types: { missile_launcher: {
      accuracy: 1,
      damage: [2, 2],
      selfDamage: [0, 0],
      hitOutcomes: [{ weight: 1, log: "x", effects: { splashDamage: { amount: 6 } } }],
    } } } } as DeepPartial<GameConfig>);
    const rocket = arm(s, id, "missile_launcher");
    const other = spawnHostile(s, INTRUDER, ROOM);
    const away = spawnHostile(s, INTRUDER, ELSEWHERE);
    for (const h of [pirate(s, id)!, other, away]) h.hp = 20;
    HOSTILE_ATTACK.apply(s, pirate(s, id)!, { type: "attack", weapon: rocket.id, target: "p0" });
    expect([pirate(s, id)!.hp, other.hp, away.hp]).toEqual([20, 14, 20]);
    expect([player(s, "p0").hp, player(s, "p1").hp, player(s, "p2").hp]).toEqual([91, 93, 99]);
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

  describe("its starting weapon (owner, 2026-12-07)", () => {
    /** A ship on `day` whose pirates draw only from `weapons` (all of them when omitted). */
    function onDay(day: number, weapons?: NonNullable<GameConfig["hostiles"]["kinds"][string]["startWeapons"]>, seed = 7) {
      const cfg = testConfig();
      const stats = cfg.hostiles.kinds[PIRATE]!;
      const config = weapons ? { ...cfg, hostiles: { kinds: { ...cfg.hostiles.kinds, [PIRATE]: { ...stats, startWeapons: weapons } } } } : cfg;
      const s = createGame(makeSeats(3), config, seed);
      s.cycle = (day - 1) * config.cyclesPerDay + 1;
      return s;
    }
    const drawn = (s: GameState) => hostileItems(s, spawnHostile(s, PIRATE, ROOM)).map((i) => [i.type, i.charges]);

    it("pins the owner's weights: Stun Stick 70, Stun Gun 30, Knife 5 from day 10", () => {
      expect(base.hostiles.kinds[PIRATE]!.startWeapons).toEqual([
        { item: "stun_stick", weight: 70, fromDay: 1 },
        { item: "stun_gun", weight: 30, fromDay: 1 },
        { item: "knife", weight: 5, fromDay: 10 },
      ]);
    });

    it("spawns holding exactly one, charged as a fresh one would be; an intruder spawns with none", () => {
      const s = onDay(1);
      expect([["stun_stick", s.config.weapons.types.stun_stick!.charges], ["stun_gun", s.config.weapons.types.stun_gun!.charges]]).toContainEqual(drawn(s)[0]);
      expect(drawn(onDay(1, [{ item: "stun_gun", weight: 1, fromDay: 1 }]))).toEqual([["stun_gun", base.weapons.types.stun_gun!.charges]]);
      expect(hostileItems(s, spawnHostile(s, INTRUDER, ROOM))).toEqual([]);
    });

    it("draws the Knife only once its day has come", () => {
      const knifeFirst = [{ item: "knife" as const, weight: 1, fromDay: 10 }, { item: "stun_stick" as const, weight: 0.000001, fromDay: 1 }];
      expect(drawn(onDay(9, knifeFirst))[0]![0]).toBe("stun_stick");
      expect(drawn(onDay(10, knifeFirst))[0]![0]).toBe("knife");
    });

    it("draws all three in proportion over many spawns from day 10, none of them the Knife before", () => {
      const count = (day: number) => {
        const s = onDay(day);
        const tally: Record<string, number> = {};
        for (let i = 0; i < 2000; i++) {
          const type = drawn(s)[0]![0] as string;
          tally[type] = (tally[type] ?? 0) + 1;
        }
        return tally;
      };
      const early = count(9);
      expect(early.knife).toBeUndefined();
      expect(early.stun_stick! / 2000).toBeCloseTo(0.7, 1);
      const late = count(10);
      expect(late.knife! / 2000).toBeCloseTo(5 / 105, 1);
      expect(late.stun_gun! / 2000).toBeCloseTo(30 / 105, 1);
    });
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

    it("never takes the Hacker Kit, the Mad Kube, Schrodinger, a drone, a corpse, or a hidden item: it moves on", () => {
      const { s, id } = alone("hacker_kit", "mad_kube", "body_cat", "support_drone", "corpse");
      s.items.push({ id: "hid", type: "knife", at: { kind: "room", id: ROOM }, hiddenBy: "p0" });
      const next = nextCycle(s);
      expect(held(next, id)).toEqual([]);
      expect(pirate(next, id)!.room).not.toBe(ROOM);
    });

    it("takes a dropped iTrackie like any item, naming it by its owner (#916)", () => {
      const { s, id } = alone();
      s.items.push({ id: "theirs", type: "super_talky", at: { kind: "room", id: ROOM }, owner: "p0" });
      const next = nextCycle(s);
      expect(held(next, id)).toEqual(["super_talky"]);
      expect(next.log.find((e) => e.key === "hostileTook")!.params).toMatchObject({ item: "super_talky", owner: player(s, "p0").character });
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
      const fixed = { punch: { successChance: 1, effect: { damage: [3, 3] }, crit: { chance: 0, damage: [3, 3] }, nose: { chance: 0 } } } as DeepPartial<GameConfig>;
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

describe("departing aboard a pirate ship (owner, 2026-12-06)", () => {
  const BAY = "SPACESHIP_BAY_B";

  /** A pirate in Bravo Bay with p0 beside it, holding `items` items (3 fills it), and a pirate ship out there unless `noShip`. */
  function bay(items: number, noShip = false): { s: GameState; id: string } {
    const { s, id } = ship();
    pirate(s, id)!.room = BAY;
    player(s, "p0").room = BAY;
    for (let i = 0; i < items; i++) arm(s, id, "knife");
    if (!noShip) s.hunters.list.push(newHunter(s, "pirate_ship"));
    return { s, id };
  }

  it("full, in a bay, with a pirate ship out there, it leaves with what it holds for 2 AP, before fighting anyone", () => {
    const { s, id } = bay(3);
    const held = hostileItems(s, pirate(s, id)!).map((i) => i.id);
    const from = s.log.length;
    const next = nextCycle(s);
    expect(pirate(next, id)).toBeUndefined();
    expect(next.items.filter((i) => held.includes(i.id))).toEqual([]);
    expect(next.log.slice(from).filter((e) => e.params?.hostile === PIRATE).map((e) => [e.key, e.room])).toEqual([["hostileDeparted", BAY]]);
    expect(player(next, "p0").hp).toBe(99);
  });

  it("stays without a full inventory, a pirate ship, a bay or 2 AP", () => {
    const cases: Array<(s: GameState, id: string) => void> = [
      (s, id) => void s.items.splice(s.items.findIndex((i) => i.at.kind === "hostile" && i.at.id === id), 1),
      (s) => void (s.hunters.list = []),
      (s, id) => void (pirate(s, id)!.room = ROOM),
      // It gets back 1 AP at the cycle change: short of the 2.
      (s, id) => void (pirate(s, id)!.ap = 0),
    ];
    for (const change of cases) {
      const { s, id } = bay(3);
      change(s, id);
      expect(pirate(nextCycle(s), id)).toBeDefined();
    }
  });

  it("any pirate ship will do, also one still counting down", () => {
    const { s, id } = bay(3);
    expect(s.hunters.list[0]!.countdown).toBe(2);
    expect(pirate(nextCycle(s), id)).toBeUndefined();
  });

  it("its loot goes aboard the oldest pirate ship, a growing plant as an empty hydropot, and nobody is sent it", () => {
    const { s, id } = bay(2);
    const pot: ItemState = { id: `tree_pot-${s.nextItemId++}`, type: "tree_pot", at: { kind: "room", id: BAY }, plant: { species: "fruit_banana", age: null, thirst: 0, sick: false } };
    s.items.push(pot);
    expect(giveHostileItem(s, pirate(s, id)!, pot)).toBe(true);
    s.hunters.list.push(newHunter(s, "pirate_ship"));
    const [oldest, newest] = s.hunters.list.map((h) => h.id);
    const next = nextCycle(s);
    const ship = (hid: string) => next.hunters.list.find((h) => h.id === hid)!;
    expect(ship(oldest!).loot!.map((i) => i.type).sort()).toEqual(["knife", "knife", "tree_pot"]);
    expect(ship(oldest!).loot!.find((i) => i.type === "tree_pot")).toEqual({ id: pot.id, type: "tree_pot" });
    expect(ship(newest!).loot).toBeUndefined();
    for (const p of ["p0", "p1", "p2"]) expect(JSON.stringify(viewFor(next, p))).not.toContain(pot.id);
  });

  it("shot down, a pirate ship leaves its loot in space with its usual debris, for scrapping", () => {
    const { s } = bay(3);
    const next = nextCycle(s);
    const ship = next.hunters.list[0]!;
    const loot = ship.loot!;
    expect(loot).toHaveLength(3);
    expect(damageHunter(next, ship.id, 100)).toBe(true);
    expect(next.space.slice(-3)).toEqual(loot);
    const debris = Object.keys(next.config.hunters.types.pirate_ship.debris.types);
    for (const d of next.space.slice(0, -3)) expect(debris).toContain(d.type);
  });

  it("a pirate ship that has boarded leaves at the cycle change once no pirate is aboard, and NERON says so", () => {
    const { s, id } = bay(0);
    s.hunters.list[0]!.countdown = null;
    let next = nextCycle(s);
    expect(next.hunters.list.map((h) => h.type)).toEqual(["pirate_ship"]);
    next.hostiles = next.hostiles.filter((h) => h.id !== id);
    next = nextCycle(next);
    expect(next.hunters.list).toEqual([]);
    expect(next.space).toEqual([]);
    expect(next.chat.filter((m) => m.channel === "announcements" && m.system?.key === "pirateShipLeft")).toHaveLength(1);
  });

  it("how many hostiles are aboard goes to everyone, the dead included; never where", () => {
    const { s, id } = bay(0);
    spawnHostile(s, INTRUDER, ROOM);
    player(s, "p2").alive = false;
    for (const p of ["p0", "p1", "p2"]) expect(viewFor(s, p).hunters.hostilesAboard).toBe(2);
    expect(viewFor(s, "p1").hostiles.map((h) => h.id)).not.toContain(id);
  });

  it("a pirate ship still counting down doesn't leave, though no pirate is aboard yet", () => {
    const { s, id } = bay(0);
    s.hostiles = s.hostiles.filter((h) => h.id !== id);
    expect(nextCycle(s).hunters.list.map((h) => [h.type, h.countdown])).toEqual([["pirate_ship", 1]]);
  });
});

describe("full, with a pirate ship out there, it heads for the closest bay and waits there (owner, 2026-12-11)", () => {
  const BAYS = new Set(base.hunters.types.pirate_ship.boarding!.rooms);
  const toBay = (room: string) => shortestPath(base.rooms, room, (r) => BAYS.has(r))?.length ?? Infinity;
  // A room two or more doors from every bay, with an exit that doesn't lead closer.
  const FAR = Object.keys(base.rooms).find((r) => toBay(r) >= 2 && toBay(r) < Infinity && base.rooms[r]!.some((n) => toBay(n) >= toBay(r)))!;

  /**
   * A pirate alone in `room` (FAR by default) holding `items` knives (3 fills it), with a pirate ship out there unless
   * `noShip`. It has been everywhere closer to a bay, so a random move would take it away from them.
   */
  function far(seed: number, items: number, noShip = false, room = FAR): { s: GameState; id: string } {
    const s = createGame(makeSeats(3), testConfig(), seed);
    const away = Object.keys(base.rooms).find((r) => r !== room && !base.rooms[room]!.includes(r))!;
    for (const p of s.players) p.room = away;
    const id = spawnHostile(s, PIRATE, room).id;
    s.items = s.items.filter((i) => i.at.kind !== "hostile");
    for (let i = 0; i < items; i++) {
      const item: ItemState = { id: `knife-${s.nextItemId++}`, type: "knife", at: { kind: "room", id: room } };
      s.items.push(item);
      giveHostileItem(s, pirate(s, id)!, item);
    }
    if (!noShip) s.hunters.list.push(newHunter(s, "pirate_ship"));
    pirate(s, id)!.visited = Object.keys(base.rooms).filter((r) => toBay(r) < toBay(room));
    return { s, id };
  }

  it("moves one door closer to a bay, whatever the roll, for 1 MP and no AP", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { s, id } = far(seed, 3);
      const before = { ...pirate(s, id)! };
      const after = pirate(nextCycle(s), id)!;
      expect(toBay(after.room)).toBe(toBay(FAR) - 1);
      const k = base.hostiles.kinds[PIRATE]!;
      expect([after.ap, after.mp]).toEqual([Math.min(k.maxAp, before.ap + k.apPerCycle), Math.min(k.maxMp, before.mp + k.mpPerCycle) - 1]);
    }
  });

  it("with no pirate ship out there, it moves as usual: to a room it hasn't been in", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { s, id } = far(seed, 3, true);
      expect(toBay(pirate(nextCycle(s), id)!.room)).toBeGreaterThanOrEqual(toBay(FAR));
    }
  });

  it("not full, it moves as usual", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { s, id } = far(seed, 2);
      expect(toBay(pirate(nextCycle(s), id)!.room)).toBeGreaterThanOrEqual(toBay(FAR));
    }
  });

  it("in a bay, short of the AP to depart, it waits there; with no pirate ship out there it moves on", () => {
    const BAY = "SPACESHIP_BAY_B";
    for (let seed = 1; seed <= 6; seed++) {
      const waiting = far(seed, 3, false, BAY);
      pirate(waiting.s, waiting.id)!.ap = 0;
      const from = waiting.s.log.length;
      const next = nextCycle(waiting.s);
      expect(pirate(next, waiting.id)!.room).toBe(BAY);
      expect(linesSince(next, from)).toEqual([]);
      const free = far(seed, 3, true, BAY);
      expect(pirate(nextCycle(free.s), free.id)!.room).not.toBe(BAY);
    }
  });

  it("goes round a broken door if there is another way", () => {
    const { s, id } = far(1, 3);
    const closer = base.rooms[FAR]!.filter((n) => toBay(n) < toBay(FAR));
    const open = (from: string, to: string) => !(from === FAR && to === closer[0]) && !(to === FAR && from === closer[0]);
    breakDoor(s, doorId(FAR, closer[0]!));
    const path = shortestPath(base.rooms, FAR, (r) => BAYS.has(r), open);
    const next = pirate(nextCycle(s), id)!.room;
    expect(next).not.toBe(closer[0]);
    if (path) expect(shortestPath(base.rooms, next, (r) => BAYS.has(r), open)!.length).toBe(path.length - 1);
  });
});

describe("pirates in a fire (owner, 2026-12-09)", () => {
  const act = (s: GameState, id: string) => hostileKinds()[PIRATE]!.turn(s, id);

  it("moves out before fighting, to a room not on fire when there is one", () => {
    const { s, id } = ship();
    arm(s, id, "knife");
    const [first] = s.config.rooms[ROOM]!;
    s.fires = [ROOM, first!];
    act(s, id);
    const room = pirate(s, id)!.room;
    expect(room).not.toBe(ROOM);
    expect(s.fires).not.toContain(room);
    expect([player(s, "p0").hp, player(s, "p1").hp]).toEqual([99, 99]);
  });

  it("unable to move (held by a guardian, having spawned here), it acts as usual: it fights", () => {
    const { s, id } = ship();
    arm(s, id, "knife");
    player(s, "p1").statuses.push("guardian");
    s.fires = [ROOM];
    act(s, id);
    expect(pirate(s, id)!.room).toBe(ROOM);
    expect(s.log.some((e) => e.params?.hostile === PIRATE && e.key.startsWith("hostileAttack"))).toBe(true);
  });

  it("in a burning bay, departing still comes first", () => {
    const { s, id } = ship();
    pirate(s, id)!.room = "SPACESHIP_BAY_B";
    for (let i = 0; i < 3; i++) arm(s, id, "knife");
    s.hunters.list.push(newHunter(s, "pirate_ship"));
    s.fires = ["SPACESHIP_BAY_B"];
    act(s, id);
    expect(pirate(s, id)).toBeUndefined();
    expect(s.log.some((e) => e.key === "hostileDeparted")).toBe(true);
  });
});

