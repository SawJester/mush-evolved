// Space Rabies' cycle damage and bite (owner, 2026-12-07): 1 HP a cycle, not raised by its own +1; a 50% bite at each
// cycle change, a 75% melee attack on a random other living player or hostile in the room.
import { describe, expect, it } from "vitest";
import { attackWithHeldWeapon } from "../src/actions/attack.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { damage } from "../src/death.ts";
import { addDisease } from "../src/diseases.ts";
import { cycleChanged, enteredRoom } from "../src/modifiers.ts";
import { INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { COLD_BLOODED } from "../src/modifiers/skills/cold_blood.ts";
import { STUNNED } from "../src/modifiers/status/injury/stunned_injury.ts";
import { rabiesBite, SPACE_RABIES } from "../src/rabiesBite.ts";
import { createGame } from "../src/rules.ts";
import type { GameConfig, GameState } from "../src/types.ts";
import { type DeepPartial, makeSeats, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

type Bite = GameConfig["spaceRabies"]["bite"];
/** A bite that always happens and lands as `outcome`. */
const sure = (outcome: "hit" | "crit" | "miss" | "fumble", bite: Partial<Bite> = {}): DeepPartial<GameConfig> => ({
  spaceRabies: {
    biteChance: 1,
    bite: {
      accuracy: outcome === "hit" || outcome === "crit" ? 1 : 0,
      hitWeight: outcome === "hit" ? 1 : 0,
      critWeight: outcome === "crit" ? 1 : 0,
      missWeight: outcome === "miss" ? 1 : 0,
      fumbleWeight: outcome === "fumble" ? 1 : 0,
      ...bite,
    },
  },
});

/** p0 (a human with Space Rabies) and p1 in the sick bay; p2 and p3 in the refectory. */
function ship(overrides: DeepPartial<GameConfig> = {}, seed = 5): GameState {
  const s = withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), seed));
  for (const p of s.players) p.role = "human";
  player(s, "p0").room = player(s, "p1").room = "SICK_BAY";
  player(s, "p2").room = player(s, "p3").room = "REFECTORY";
  player(s, "p0").modifiers.push(SPACE_RABIES);
  return s;
}

const rabid = (s: GameState, id: string) => player(s, id).modifiers.includes(SPACE_RABIES);
const keys = (s: GameState) => s.log.map((e) => e.key);

describe("Space Rabies", () => {
  it("pins the owner's numbers", () => {
    const { cycleDamage, biteChance, bite } = testConfig().spaceRabies;
    expect([cycleDamage, biteChance]).toEqual([1, 0.5]);
    expect(bite).toEqual({ accuracy: 0.75, damage: 2, hitWeight: 90, hitRabiesChance: 0.5, critWeight: 2, critDamageBonus: 2, missWeight: 90, fumbleWeight: 2, fumbleSelfDamage: 1 });
  });

  it("loses exactly cycleDamage at a cycle change, not raised by its own +1, while other losses are", () => {
    const s = ship({ spaceRabies: { biteChance: 0 } });
    const me = player(s, "p0");
    const hp = me.hp;
    damage(s, me, s.config.spaceRabies.cycleDamage, "injury", undefined, { unmodified: true });
    expect(me.hp).toBe(hp - s.config.spaceRabies.cycleDamage);
    damage(s, me, 1, "injury");
    expect(me.hp).toBe(hp - s.config.spaceRabies.cycleDamage - 2);
  });

  it("bites about half the time", () => {
    let bites = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = ship({ spaceRabies: { bite: { accuracy: 1 } } }, seed);
      rabiesBite(s, player(s, "p0"));
      if (keys(s).includes("bites")) bites++;
    }
    expect(bites / 400).toBeGreaterThan(0.4);
    expect(bites / 400).toBeLessThan(0.6);
  });

  it("a normal hit takes bite.damage and gives Space Rabies with hitRabiesChance", () => {
    const s = ship(sure("hit", { hitRabiesChance: 1 }));
    const hp = player(s, "p1").hp;
    rabiesBite(s, player(s, "p0"));
    expect(player(s, "p1").hp).toBe(hp - s.config.spaceRabies.bite.damage);
    expect(rabid(s, "p1")).toBe(true);
    expect(keys(s)).toContain("bites");

    const t = ship(sure("hit", { hitRabiesChance: 0 }));
    rabiesBite(t, player(t, "p0"));
    expect(rabid(t, "p1")).toBe(false);
  });

  it("a critical hit adds critDamageBonus and always gives Space Rabies", () => {
    const s = ship(sure("crit", { hitRabiesChance: 0 }));
    const hp = player(s, "p1").hp;
    rabiesBite(s, player(s, "p0"));
    const { damage: dmg, critDamageBonus } = s.config.spaceRabies.bite;
    expect(player(s, "p1").hp).toBe(hp - dmg - critDamageBonus);
    expect(rabid(s, "p1")).toBe(true);
  });

  it("Plastenite Armor reduces a normal hit but not a critical one", () => {
    const armor = (s: GameState) => s.items.push({ id: "armor", type: "plastenite_armor", at: { kind: "player", id: "p1" } });
    const s = ship(sure("hit", { hitRabiesChance: 0 }));
    armor(s);
    const hp = player(s, "p1").hp;
    rabiesBite(s, player(s, "p0"));
    expect(player(s, "p1").hp).toBeGreaterThan(hp - s.config.spaceRabies.bite.damage);

    const t = ship(sure("crit"));
    armor(t);
    rabiesBite(t, player(t, "p0"));
    const { damage: dmg, critDamageBonus } = t.config.spaceRabies.bite;
    expect(player(t, "p1").hp).toBe(hp - dmg - critDamageBonus);
  });

  it("a miss does nothing but a public line; a fumble hurts the biter, raised by their own Space Rabies", () => {
    const s = ship(sure("miss"));
    const [hp0, hp1] = [player(s, "p0").hp, player(s, "p1").hp];
    rabiesBite(s, player(s, "p0"));
    expect([player(s, "p0").hp, player(s, "p1").hp]).toEqual([hp0, hp1]);
    expect(keys(s)).toContain("biteMissed");

    const t = ship(sure("fumble"));
    rabiesBite(t, player(t, "p0"));
    expect(player(t, "p0").hp).toBe(hp0 - t.config.spaceRabies.bite.fumbleSelfDamage - 1);
    expect(player(t, "p1").hp).toBe(hp1);
    expect(keys(t)).toContain("biteHurtSelf");
  });

  it("doesn't bite alone, while Stunned, or under a Ceasefire", () => {
    const alone = ship(sure("hit"));
    player(alone, "p1").room = "REFECTORY";
    rabiesBite(alone, player(alone, "p0"));
    expect(keys(alone).filter((k) => k.startsWith("bite"))).toEqual([]);

    const stunned = ship(sure("hit"));
    player(stunned, "p0").modifiers.push(STUNNED);
    const hp = player(stunned, "p1").hp;
    rabiesBite(stunned, player(stunned, "p0"));
    expect(player(stunned, "p1").hp).toBe(hp);

    const truce = ship(sure("hit"));
    truce.ceasefires["SICK_BAY"] = 3;
    rabiesBite(truce, player(truce, "p0"));
    expect(player(truce, "p1").hp).toBe(hp);
  });

  it("drags a lying target out of bed (owner, 2026-12-25), and a hit gives the target's Cold Blooded a stack", () => {
    const s = ship(sure("hit", { hitRabiesChance: 0 }));
    player(s, "p1").modifiers.push("lying_down");
    player(s, "p1").skills = ["cold_blood"];
    rabiesBite(s, player(s, "p0"));
    expect(player(s, "p1").modifiers).not.toContain("lying_down");
    expect(s.log.map((e) => e.key)).toEqual(expect.arrayContaining(["bites", "draggedFromBed"]));
    expect(player(s, "p1").statusStacks[COLD_BLOODED]).toBe(1);
  });

  it("Escape lowers the odds of a bite landing", () => {
    let hits = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = ship(sure("hit", { accuracy: 1 }), seed);
      player(s, "p1").skills = ["escape"];
      rabiesBite(s, player(s, "p0"));
      if (keys(s).includes("bites")) hits++;
    }
    expect(hits / 400).toBeGreaterThan(0.65);
    expect(hits / 400).toBeLessThan(0.85);
  });

  it("can bite a hostile in the room, which takes the damage", () => {
    const s = ship(sure("hit"));
    player(s, "p1").room = "REFECTORY";
    const intruder = spawnHostile(s, INTRUDER, "SICK_BAY");
    const hp = intruder.hp;
    rabiesBite(s, player(s, "p0"));
    expect(keys(s)).toContain("bitesHostile");
    const after = s.hostiles.find((h) => h.id === intruder.id);
    if (after) expect(after.hp).toBe(hp - s.config.spaceRabies.bite.damage);
  });

  it("a Mush without bacterial contact doesn't bite", () => {
    const s = ship(sure("hit"));
    player(s, "p0").role = "mush";
    const hp = player(s, "p1").hp;
    rabiesBite(s, player(s, "p0"));
    expect(player(s, "p1").hp).toBe(hp);
  });
});

describe("Space rabies, other effects", () => {
  const config = testConfig();

  it("adds 1 to all damage a human takes, but not a Mush's", () => {
    const state = createGame(makeSeats(4), config, 4);
    const human = state.players.find((p) => p.role === "human")!;
    const mush = state.players.find((p) => p.role === "mush")!;
    for (const p of [human, mush]) addDisease(state, p, SPACE_RABIES);
    const [hh, mh] = [human.hp, mush.hp];
    damage(state, human, 1, "injury");
    damage(state, mush, 1, "injury");
    expect(human.hp).toBe(hh - 2);
    expect(mush.hp).toBe(mh - 1);
  });

  it("at a cycle change, costs exactly cycleDamage and bites through the passed-in rabiesBite", () => {
    const state = createGame(makeSeats(4), testConfig(sure("hit", { hitRabiesChance: 0 })), 4);
    const [sick, victim] = state.players.filter((p) => p.role === "human");
    sick!.room = victim!.room = "BRIDGE";
    for (const p of state.players) if (p !== sick && p !== victim) p.room = "REFECTORY";
    addDisease(state, sick!, SPACE_RABIES);
    const [a, b] = [sick!.hp, victim!.hp];
    cycleChanged(state, { rabiesBite });
    expect(sick!.hp).toBe(a - state.config.spaceRabies.cycleDamage);
    expect(victim!.hp).toBe(b - state.config.spaceRabies.bite.damage);
    expect(state.log.some((e) => e.key === "bites")).toBe(true);
  });

  it("swings a carried weapon at someone in the room", () => {
    const state = createGame(makeSeats(4), config, 4);
    const [sick, victim] = state.players.filter((p) => p.role === "human");
    sick!.room = victim!.room = "BRIDGE";
    state.items.push({ id: "w", type: "knife", at: { kind: "player", id: sick!.id } });
    const knifeHits = new Set(DEFAULT_CONFIG.weapons.types.knife!.hitOutcomes.map((o) => o.log));
    for (let i = 0; i < 20; i++) attackWithHeldWeapon(state, sick!);
    expect(state.log.some((e) => knifeHits.has(e.key))).toBe(true);
    expect(victim!.hp).toBeLessThan(victim!.maxHp);
  });

  it("on entering a room, now and then foams, and strikes someone with a carried weapon", () => {
    const state = createGame(makeSeats(4), config, 4);
    const [sick, victim] = state.players.filter((p) => p.role === "human");
    sick!.room = victim!.room = "BRIDGE";
    state.items.push({ id: "w", type: "knife", at: { kind: "player", id: sick!.id } });
    const knifeLogs = new Set([
      ...DEFAULT_CONFIG.weapons.types.knife!.hitOutcomes.map((o) => o.log),
      ...DEFAULT_CONFIG.weapons.types.knife!.missOutcomes.map((o) => o.log),
    ]);
    addDisease(state, sick!, SPACE_RABIES);
    for (let i = 0; i < 200; i++) enteredRoom(state, sick!, { attackWithHeldWeapon });
    expect(state.log.some((e) => e.key === "foams")).toBe(true);
    expect(state.log.some((e) => knifeLogs.has(e.key))).toBe(true);
  });
});
