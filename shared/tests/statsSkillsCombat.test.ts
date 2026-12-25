// Skill stats for combat, expeditions and salvage (#762, part of #562 / #685).
// Each counts only what the skill caused, for the player whose skill it is.

import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { CUSTOMIZED_BLASTER_ITEM, REBEL_BLASTER_ITEM } from "../src/itemIds.ts";
import { swapMinds } from "../src/mind.ts";
import { lostPlace } from "../src/patrol.ts";
import { PLANET_TAG_IDS } from "../src/planets.ts";
import { applyAction, createGame } from "../src/rules.ts";
import { arriveMerchant } from "../src/merchants.ts";
import type { Action, ExpeditionEventRule, GameConfig, GameState, Planet, PlayerId, RoomId } from "../src/types.ts";
import { makeSeats, must, mustApply, noCharacterModifiers, nextCycle, noHunters, noIncidents, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, clean slate without character modifiers. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

const give = (s: GameState, id: PlayerId, type: string, extra: { charges?: number; owner?: string } = {}): string => {
  const itemId = `item-test-${s.items.length}`;
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...extra });
  return itemId;
};

describe("extra damage", () => {
  it("credits Gunner the turret damage over what the shot would do without it, not a non-holder", () => {
    const shoot = (skills: string[]) => {
      let s = ship({ turrets: { chance: 1, damage: [2, 2] } });
      const turret = findEquip(s, "TURRET_COMMAND");
      player(s, "p1").room = turret.room;
      player(s, "p1").skills.push(...skills);
      s.hunters.list.push({ id: "h1", type: "hunter", hp: 10, target: { kind: "ship" } });
      s = mustApply(s, "p1", { type: "turret_attack", equipment: turret.id, hunter: "h1" });
      return player(s, "p1").stats.skill_gunner_damage_extra;
    };
    expect(shoot(["gunner"])).toBe(2 * DEFAULT_CONFIG.gunner.damageFactor - 2);
    expect(shoot([])).toBeUndefined();
  });

  it("caps Gunner's extra damage at the hunter's remaining HP", () => {
    let s = ship({ turrets: { chance: 1, damage: [2, 2] } });
    const turret = findEquip(s, "TURRET_COMMAND");
    player(s, "p1").room = turret.room;
    player(s, "p1").skills.push("gunner");
    s.hunters.list.push({ id: "h1", type: "hunter", hp: 3, target: { kind: "ship" } });
    s = mustApply(s, "p1", { type: "turret_attack", equipment: turret.id, hunter: "h1" });
    expect(player(s, "p1").stats.skill_gunner_damage_extra).toBe(1);
  });

  it("credits Solid and Wrestler each the punch damage it added; a Wrestler's Solid adds nothing", () => {
    const punch = (skills: string[], hp = 14) => {
      let s = ship({ punch: { successChance: 1, effect: { damage: [1, 1] }, crit: { chance: 0 }, nose: { chance: 0 }, dirtyChance: 0 } });
      player(s, "p2").room = player(s, "p1").room;
      player(s, "p2").hp = hp;
      player(s, "p1").skills.push(...skills);
      s = mustApply(s, "p1", { type: "punch", target: "p2" });
      return player(s, "p1").stats;
    };
    expect(punch(["sturdy"]).skill_sturdy_damage_extra).toBe(1);
    expect(punch(["wrestler"]).skill_wrestler_damage_extra).toBe(2);
    const both = punch(["sturdy", "wrestler"]);
    expect(both.skill_sturdy_damage_extra).toBeUndefined();
    expect(both.skill_wrestler_damage_extra).toBe(1);
    // At most what the target had left.
    expect(punch(["wrestler"], 2).skill_wrestler_damage_extra).toBe(1);
    expect(punch([]).skill_sturdy_damage_extra).toBeUndefined();
  });
});

describe("Elusive", () => {
  it("counts a guard slipped past, not a move with no guard in the way", () => {
    let s = ship();
    const room = player(s, "p1").room;
    const to = s.config.rooms[room]![0]!;
    player(s, "p2").room = room;
    player(s, "p2").statuses.push("guardian");
    player(s, "p1").enteredFrom = s.config.rooms[room]!.find((r) => r !== to);
    player(s, "p1").skills.push("escape");
    s = mustApply(s, "p1", { type: "move", to });
    expect(player(s, "p1").stats.skill_escape_guards_slipped).toBe(1);
    s = mustApply(s, "p1", { type: "move", to: room });
    expect(player(s, "p1").stats.skill_escape_guards_slipped).toBe(1);
  });

  it("counts an attack dodged only when the same roll would have hit without the skill", () => {
    const punchAt = (rng: number, elusive: boolean) => {
      const s = ship({ punch: { successChance: 0.6, dirtyChance: 0 } });
      player(s, "p2").room = player(s, "p1").room;
      if (elusive) player(s, "p2").skills.push("escape");
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "punch", target: "p2" }));
    };
    const landed = (s: GameState) => player(s, "p1").stats.punches_landed === 1;
    let dodged = false;
    let missed = false;
    for (let rng = 1; rng < 400 && !(dodged && missed); rng++) {
      const elusive = punchAt(rng, true);
      if (landed(elusive)) {
        expect(player(elusive, "p2").stats.skill_escape_attacks_dodged).toBeUndefined();
        continue;
      }
      const plain = landed(punchAt(rng, false));
      expect(player(elusive, "p2").stats.skill_escape_attacks_dodged, `rng ${rng}`).toBe(plain ? 1 : undefined);
      if (plain) dodged = true;
      else missed = true;
    }
    expect(dodged && missed).toBe(true);
  });
});

describe("Strateguru", () => {
  it("credits each living holder the hunters a shrunk wave left out", () => {
    const wave = (holders: boolean): GameState => {
      const s = createGame(makeSeats(4), noCharacterModifiers(testConfig({ hunters: { waveChance: 1 }, spaceTactics: { chance: 1, shrink: 0.33 } })), 3);
      if (holders) for (const id of ["p1", "p2", "p3"] as const) player(s, id).skills.push("space_tactics");
      return nextCycle(s);
    };
    const full = wave(false).hunters.list.length;
    const s = wave(true);
    const avoided = full - s.hunters.list.length;
    expect(avoided).toBeGreaterThan(0);
    for (const id of ["p1", "p2", "p3"] as const) expect(player(s, id).stats.skill_space_tactics_hunters_avoided).toBe(avoided);
    expect(player(s, "p0").stats.skill_space_tactics_hunters_avoided).toBeUndefined();
  });
});

describe("weapons, fire and salvage", () => {
  it("counts the owner's customised and rebel blaster shots, hit or miss, and Rebel's diversions", () => {
    let s = ship({ weapons: { cost: { ap: 0 } } });
    player(s, "p2").room = player(s, "p1").room;
    player(s, "p1").skills.push("infantryman", "rebel");
    const custom = give(s, "p1", CUSTOMIZED_BLASTER_ITEM, { charges: 3, owner: "p1" });
    const rebel = give(s, "p1", REBEL_BLASTER_ITEM, { charges: 3, owner: "p1" });
    const plain = give(s, "p1", "blaster", { charges: 3 });
    s = mustApply(s, "p1", { type: "attack", weapon: custom, target: "p2" });
    s = mustApply(s, "p1", { type: "attack", weapon: rebel, target: "p2" });
    s = mustApply(s, "p1", { type: "attack", weapon: plain, target: "p2" });
    expect(player(s, "p1").stats.skill_infantryman_blaster_uses).toBe(1);
    expect(player(s, "p1").stats.skill_rebel_blaster_uses).toBe(1);
  });

  it("counts Firefighter's fires put out with an extinguisher, not a non-holder's", () => {
    const putOut = (skills: string[]) => {
      let s = ship({ extinguish: { chance: 1, dirtyChance: 0, injuryChance: 0 } });
      const room = player(s, "p1").room;
      s.fires = [room];
      player(s, "p1").skills.push(...skills);
      const item = give(s, "p1", "extinguisher");
      s = mustApply(s, "p1", { type: "extinguish", item });
      return player(s, "p1").stats.skill_fireman_fires_extinguished;
    };
    expect(putOut(["fireman"])).toBe(1);
    expect(putOut([])).toBeUndefined();
  });

  it("counts each item Scrapper's Snoop finds under its own stat", () => {
    let s = ship({ snoop: { dirtyChance: 0, injuryChance: 0, items: { metal_scraps: 0, plastic_scraps: 1, uncooked_ration: 0, fuel_capsule: 0, oxy_capsule: 0 } } });
    player(s, "p1").room = s.config.snoop.rooms[0]! as RoomId;
    player(s, "p1").skills.push("metaliciste");
    s = mustApply(s, "p1", { type: "snoop" });
    expect(player(s, "p1").stats.skill_metaliciste_plastic_scraps_gained).toBe(1);
    expect(player(s, "p1").stats.skill_metaliciste_metal_scraps_gained).toBeUndefined();
  });

  it("credits each Diplomat and Polyvalent in the officer's room a trade that needed a Diplomat", () => {
    let s = ship();
    const com = findEquip(s, "COM_CENTER");
    for (const id of ["p1", "p2", "p3"] as const) player(s, id).room = com.room;
    player(s, "p1").ap = 12;
    s.titles.comms_officer = "p1";
    player(s, "p2").skills.push("diplomacy");
    player(s, "p3").skills.push("skilful");
    const m = arriveMerchant(s, "transport");
    m.merchant!.deals = [{ give: [{ kind: "oxygen", count: 1 }], receive: [{ kind: "fuel", count: 1 }], skill: "diplomacy" }];
    s = mustApply(s, "p1", { type: "contact_signal", equipment: com.id, signal: m.id });
    s = mustApply(s, "p1", { type: "close_deal", equipment: com.id, signal: m.id, deal: 0 });
    expect(player(s, "p2").stats.skill_diplomacy_trades_completed).toBe(1);
    expect(player(s, "p3").stats.skill_skilful_trades_completed).toBe(1);
    expect(player(s, "p1").stats.skill_diplomacy_trades_completed).toBeUndefined();
  });
});

// Expeditions: p0 (a Pilot), p1, p2 and p3 in the Icarus Bay, p4 and p5 in the laboratory; p5 found the planet.
const ICARUS = "ICARUS";
const boardIcarus: Action = { type: "board_icarus", equipment: "ICARUS:ICARUS_COMMAND" };

function game(opts: { events: Record<string, ExpeditionEventRule[]>; tags: Planet["sectors"][number]["tag"][]; config?: Partial<GameConfig["expedition"]> }): GameState {
  const config = noIncidents(noHunters(structuredClone(DEFAULT_CONFIG)));
  config.startItems = [];
  config.instantExpeditions = true;
  config.expedition = { ...config.expedition, injuryChance: 0, ...opts.config, events: { ...config.expedition.events, ...opts.events } };
  const s = createGame(makeSeats(6), config, 11);
  for (const p of s.players) {
    p.role = "human";
    p.room = ["p0", "p1", "p2", "p3"].includes(p.id) ? ICARUS : "LABORATORY";
    s.items.push({ id: `item-suit-${p.id}`, type: "space_suit", at: { kind: "player", id: p.id } });
  }
  player(s, "p0").skills.push("pilot");
  s.planets.p5 = [{ id: "planet-1", name: "Fugunys", direction: "north", distance: 3, sectors: opts.tags.map((tag) => ({ tag, known: false })) }];
  s.navigation.orbit = "planet-1";
  return s;
}

const only = (rule: ExpeditionEventRule): Record<string, ExpeditionEventRule[]> => ({
  LANDING: [{ kind: "nothing", weight: 1 }],
  ...Object.fromEntries(PLANET_TAG_IDS.map((tag) => [tag, [rule]])),
});

function go(s: GameState): GameState {
  let t = must(applyAction(s, "p0", boardIcarus));
  for (const id of ["p1", "p2", "p3"]) {
    const r = applyAction(t, id, boardIcarus);
    if (r.ok) t = r.state;
  }
  return must(applyAction(t, "p0", { type: "icarus_takeoff" }));
}

describe("expeditions", () => {
  const { expedition } = DEFAULT_CONFIG;

  it("credits each Botanist and Polyvalent with the crew the extra fruit, and each Survivalist an extra steak", () => {
    let s = game({ tags: ["FOREST"], events: only({ kind: "harvest", amount: 2, weight: 1 }) });
    player(s, "p1").skills.push("botanic");
    player(s, "p2").skills.push("botanic", "skilful");
    s = go(s);
    expect(player(s, "p1").stats.skill_botanic_fruit_extra).toBe(expedition.botanistBonus);
    expect(player(s, "p2").stats.skill_botanic_fruit_extra).toBe(expedition.botanistBonus);
    expect(player(s, "p2").stats.skill_skilful_fruit_extra).toBe(expedition.botanistBonus);
    expect(player(s, "p3").stats.skill_botanic_fruit_extra).toBeUndefined();

    let p = game({ tags: ["FOREST"], events: only({ kind: "provision", amount: 1, weight: 1 }) });
    player(p, "p1").skills.push("survival");
    player(p, "p2").skills.push("survival");
    p = go(p);
    expect(player(p, "p1").stats.skill_survival_steaks_extra).toBe(expedition.survivalProvision);
    expect(player(p, "p2").stats.skill_survival_steaks_extra).toBe(expedition.survivalProvision);
    expect(player(p, "p3").stats.skill_survival_steaks_extra).toBeUndefined();
  });

  it("credits Survivalist the HP it kept off, not a non-holder", () => {
    let s = game({ tags: ["FOREST"], events: only({ kind: "fatigue", weight: 1 }) });
    player(s, "p1").skills.push("survival");
    s = go(s);
    expect(player(s, "p1").stats.skill_survival_hp_blocked).toBe(expedition.survivalReduction);
    expect(player(s, "p2").stats.skill_survival_hp_blocked).toBeUndefined();
  });

  it("credits each Diplomat and Polyvalent a fight pacified, unless a white flag would have done it", () => {
    const fight = only({ kind: "fight", weight: 1, creature: "TEST" });
    const config = { creatures: { ...expedition.creatures, TEST: { strength: [1], loot: {} } } };
    let s = game({ tags: ["RUINS"], events: fight, config });
    player(s, "p1").skills.push("diplomacy");
    player(s, "p2").skills.push("skilful");
    s = go(s);
    expect(player(s, "p1").stats.skill_diplomacy_combats_prevented).toBe(1);
    expect(player(s, "p2").stats.skill_skilful_combats_prevented).toBe(1);
    expect(player(s, "p3").stats.skill_diplomacy_combats_prevented).toBeUndefined();

    let flag = game({ tags: [expedition.gear.whiteFlag.tag], events: fight, config });
    player(flag, "p1").skills.push("diplomacy");
    give(flag, "p2", expedition.gear.whiteFlag.item);
    flag = go(flag);
    expect(player(flag, "p1").stats.skill_diplomacy_combats_prevented).toBeUndefined();
  });

  it("credits each Shooter with a gun its strength, and a skill's blaster's owner a use, whoever carries it", () => {
    const config = { creatures: { ...expedition.creatures, TEST: { strength: [1], loot: {} } } };
    let s = game({ tags: ["PREDATOR"], events: only({ kind: "fight", weight: 1, creature: "TEST" }), config });
    player(s, "p1").skills.push("gunman");
    give(s, "p1", "blaster", { charges: 3 });
    player(s, "p2").skills.push("gunman"); // no gun
    player(s, "p4").skills.push("infantryman"); // stays aboard the Daedalus
    give(s, "p3", CUSTOMIZED_BLASTER_ITEM, { charges: 3, owner: "p4" });
    s = go(s);
    expect(player(s, "p1").stats.skill_gunman_expedition_strength).toBe(expedition.shooterBonus);
    expect(player(s, "p2").stats.skill_gunman_expedition_strength).toBeUndefined();
    expect(player(s, "p4").stats.skill_infantryman_blaster_uses).toBe(1);
    expect(player(s, "p3").stats.skill_infantryman_blaster_uses).toBeUndefined();
  });

  it("credits each Tracker with the crew a lost crewmate found alive", () => {
    let s = game({ tags: ["LOST"], events: { LANDING: [{ kind: "nothing", weight: 1 }], LOST: [{ kind: "found", weight: 1 }] } });
    player(s, "p3").room = lostPlace("p3");
    s.planets.p5![0]!.sectors[0]!.known = true;
    player(s, "p1").skills.push("hunt");
    player(s, "p4").skills.push("hunt"); // not on the expedition
    s = go(s);
    expect(player(s, "p3").alive).toBe(true);
    expect(player(s, "p1").stats.skill_hunt_players_found).toBe(1);
    expect(player(s, "p4").stats.skill_hunt_players_found).toBeUndefined();
  });
});

describe("per mind", () => {
  it("follows the mind on Transfer, and never reaches the ship-wide ledger", () => {
    let s = ship({ punch: { successChance: 1, effect: { damage: [1, 1] }, crit: { chance: 0 }, nose: { chance: 0 }, dirtyChance: 0 } });
    player(s, "p2").room = player(s, "p1").room;
    player(s, "p1").skills.push("sturdy");
    s = mustApply(s, "p1", { type: "punch", target: "p2" });
    expect(player(s, "p1").stats.skill_sturdy_damage_extra).toBe(1);
    expect((s.shipStats as Record<string, number>).skill_sturdy_damage_extra).toBeUndefined();
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p0").stats.skill_sturdy_damage_extra).toBe(1);
    expect(player(s, "p1").stats.skill_sturdy_damage_extra).toBeUndefined();
  });
});
