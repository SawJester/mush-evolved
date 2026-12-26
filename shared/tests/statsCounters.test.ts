// End-to-end wiring tests for v1 Core per-mind and ship-wide stat counters (#564, #566, part of #562).

import { describe, expect, it } from "vitest";
import { sendChat } from "../src/chat.ts";
import { damage } from "../src/death.ts";
import { addDisease, treatDisease } from "../src/diseases.ts";
import { runExpedition, expeditionStep, strandExpedition } from "../src/expeditions.ts";
import { startFire } from "../src/fire.ts";
import { applyFruit } from "../src/fruits.ts";
import { spawnHostile } from "../src/hostiles.ts";
import { huntersFollow, newHunter } from "../src/hunters.ts";
import { cure } from "../src/infection.ts";
import { produceItem, spawnInRoom } from "../src/items.ts";
import { swapMinds } from "../src/mind.ts";
import { arriveShip } from "../src/navigation.ts";
import { interfaceId, PATROL_SHIPS } from "../src/patrol.ts";
import { RESEARCH_IDS, RESEARCH_REQUIRES } from "../src/research.ts";
import { createGame } from "../src/rules.ts";
import { burnOxygen, damageShip } from "../src/ship.ts";
import type { GameState, RoomId } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { giveITrackies, makeSeats, must, mustApply, nextCycle, nextDay, noCharacterModifiers, player, testConfig, mustWork } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so costs/chances are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" });
}

/** Finds the first piece of equipment of `type` anywhere on the ship and returns its room and id. */
function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

describe("Movement, Time & Resources stats", () => {
  it("tracks rooms_moved, ap_spent, mp_spent, actions_performed, actions_failed, cycles_survived, and cycles_slept", () => {
    let s = ship({ manualCycles: true, repair: { chance: { COFFEE_DISPENSER: 0 } } });
    const p1 = player(s, "p1");
    p1.room = "LABORATORY";
    p1.mp = 0; // force AP -> MP conversion on move
    p1.ap = 6;
    const to = s.config.rooms.LABORATORY![0]!;
    s = mustApply(s, "p1", { type: "move", to });
    expect(player(s, "p1").stats.rooms_moved).toBe(1);
    expect(player(s, "p1").stats.ap_spent).toBe(s.config.movement.apPerConversion);
    expect(player(s, "p1").stats.mp_spent).toBe(s.config.movement.mpPerMove);
    expect(player(s, "p1").stats.actions_performed).toBe(1);
    expect(s.shipStats.rooms_moved).toBe(1);

    // Trigger a failed rolled action (0% repair chance on broken COFFEE_DISPENSER)
    const dispenser = findEquip(s, "COFFEE_DISPENSER");
    player(s, "p1").room = dispenser.room;
    s.equipment[dispenser.room]!.find((e) => e.id === dispenser.id)!.broken = true;
    s = mustApply(s, "p1", { type: "repair", equipment: dispenser.id });
    expect(player(s, "p1").stats.actions_performed).toBe(2);
    expect(player(s, "p1").stats.actions_failed).toBe(1);
    expect(player(s, "p1").stats.repairs_completed).toBeUndefined();

    // `access` and `ready` do not count toward actions_performed (`ready` also advances the cycle here)
    const astro = findEquip(s, "ASTRO_MODULE");
    player(s, "p1").room = astro.room;
    s = mustApply(s, "p1", { type: "access", equipment: astro.id });
    s = mustApply(s, "p1", { type: "ready" });
    expect(player(s, "p1").stats.actions_performed).toBe(2);

    // Lie down and advance cycle -> cycles_survived (2 total) and cycles_slept (1)
    const bed = findEquip(s, "BED");
    player(s, "p1").room = bed.room;
    s = mustApply(s, "p1", { type: "lie_down", equipment: bed.id });
    s = nextCycle(s);
    expect(player(s, "p1").stats.cycles_survived).toBe(2);
    expect(player(s, "p1").stats.cycles_slept).toBe(1);
    expect(player(s, "p0").stats.cycles_survived).toBe(2);
    expect(player(s, "p0").stats.cycles_slept).toBeUndefined();
    expect(s.shipStats.cycles_survived).toBe(8);
    expect(s.shipStats.cycles_slept).toBe(1);
  });
});

describe("Food, Drink & Hygiene stats", () => {
  it("tracks rations_eaten, coffees_drunk, meals_cooked, showers_taken, and spiked_food_eaten for both roles", () => {
    let s = ship();
    for (const id of ["p0", "p1"] as const) {
      player(s, id).room = "REFECTORY";
      player(s, id).ap = 12;
    }
    const { item: raw } = produceItem(s, player(s, "p1"), "uncooked_ration");
    s = mustApply(s, "p1", { type: "cook", item: raw.id });
    expect(player(s, "p1").stats.meals_cooked).toBe(1);

    // Spike the cooked ration and have p1 eat it
    const cooked = s.items.find((i) => i.id === raw.id)!;
    cooked.spores = 1;
    cooked.sporedBy = ["p0"];
    s = mustApply(s, "p1", { type: "consume", item: cooked.id });
    expect(player(s, "p1").stats.rations_eaten).toBe(1);
    expect(player(s, "p1").stats.spiked_food_eaten).toBe(1);

    // Mush p0 drinks coffee and takes a shower
    const { item: coffee } = produceItem(s, player(s, "p0"), "coffee");
    s = mustApply(s, "p0", { type: "consume", item: coffee.id });
    expect(player(s, "p0").stats.coffees_drunk).toBe(1);

    const shower = findEquip(s, "SHOWER");
    player(s, "p0").room = shower.room;
    s = mustApply(s, "p0", { type: "shower", equipment: shower.id });
    expect(player(s, "p0").stats.showers_taken).toBe(1);
    expect(s.shipStats.showers_taken).toBe(1);
    expect(s.shipStats.coffees_drunk).toBe(1);
  });
});

describe("Health & Medical stats", () => {
  it("tracks hp_lost, hp_healed, heals_given, diseases_treated, surgeries_performed, diseases_caught, injuries_sustained, disorders_gained", () => {
    let s = ship({ surgery: { successChance: 1 } });
    const pod = findEquip(s, "SURGERY_POD");
    for (const id of ["p1", "p2"] as const) {
      player(s, id).room = pod.room;
      player(s, id).ap = 12;
    }
    produceItem(s, player(s, "p1"), "medikit");
    damage(s, player(s, "p2"), 4, "injury");
    expect(player(s, "p2").stats.hp_lost).toBe(4);

    s = mustApply(s, "p1", { type: "heal", target: "p2" });
    expect(player(s, "p1").stats.heals_given).toBe(1);
    expect(player(s, "p2").stats.hp_healed).toBe(s.config.heal.effect.hp);

    const disease = s.config.diseases.allDiseases[0]!;
    const injury = s.config.diseases.allInjuries[0]!;
    const disorder = s.config.diseases.allDisorders[0]!;
    addDisease(s, player(s, "p2"), disease);
    addDisease(s, player(s, "p2"), injury);
    addDisease(s, player(s, "p2"), disorder);
    expect(player(s, "p2").stats.diseases_caught).toBe(1);
    expect(player(s, "p2").stats.injuries_sustained).toBe(1);
    expect(player(s, "p2").stats.disorders_gained).toBe(1);

    treatDisease(s, player(s, "p2"), disease);
    treatDisease(s, player(s, "p2"), disease); // idempotent
    expect(player(s, "p2").stats.diseases_treated).toBe(1);

    // Alien fruit with treat_disease buff also contributes to diseases_treated (once while buff wasn't already active)
    s.fruits.fruit01 = { ap: 0, morale: 0, hp: 0, buffs: ["treat_disease"], diseases: [] };
    applyFruit(s, player(s, "p2"), "fruit01");
    applyFruit(s, player(s, "p2"), "fruit01"); // buff already active -> no double-count
    expect(player(s, "p2").stats.diseases_treated).toBe(2);

    s = mustApply(s, "p1", { type: "surgery", target: "p2" });
    expect(player(s, "p1").stats.surgeries_performed).toBe(1);
  });
});

describe("Engineering, Maintenance & Fire stats", () => {
  it("tracks repairs_completed, hull_repaired, fires_extinguished, fires_started, fuel_injected", () => {
    let s = ship({
      repair: { chance: { COFFEE_DISPENSER: 1 } },
      hullRepair: { chance: 1 },
      extinguish: { chance: 1 },
    });
    const dispenser = findEquip(s, "COFFEE_DISPENSER");
    player(s, "p1").room = dispenser.room;
    player(s, "p1").ap = 12;
    s.equipment[dispenser.room]!.find((e) => e.id === dispenser.id)!.broken = true;
    s = mustApply(s, "p1", { type: "repair", equipment: dispenser.id });
    expect(player(s, "p1").stats.repairs_completed).toBe(1);

    // Hull repair
    s.ship.hull = 80;
    const { item: scrap } = produceItem(s, player(s, "p1"), "metal_scraps");
    s = mustApply(s, "p1", { type: "repair_hull", item: scrap.id });
    expect(player(s, "p1").stats.hull_repaired).toBe(s.config.hullRepair.amount);

    // Extinguish fire
    startFire(s, dispenser.room);
    const { item: ext } = produceItem(s, player(s, "p1"), "extinguisher");
    s = mustApply(s, "p1", { type: "extinguish", item: ext.id });
    expect(player(s, "p1").stats.fires_extinguished).toBe(1);

    // Ignite fire
    player(s, "p0").room = "LABORATORY";
    player(s, "p0").skills.push("pyromane");
    player(s, "p0").ap = 12;
    s = mustApply(s, "p0", { type: "ignite" });
    expect(player(s, "p0").stats.fires_started).toBe(1);

    // Load fuel into combustion chamber
    const chamber = findEquip(s, "COMBUSTION_CHAMBER_ACCESS");
    player(s, "p1").room = chamber.room;
    player(s, "p1").ap = 12;
    produceItem(s, player(s, "p1"), "fuel_capsule");
    s = mustApply(s, "p1", { type: "load_fuel", equipment: chamber.id });
    expect(player(s, "p1").stats.fuel_injected).toBe(1);
  });
});

describe("Science, Research, Projects, PILGRED & Botany stats", () => {
  it("tracks research, projects, pilgred, plants_watered, and fruits_harvested", () => {
    let s = ship({ research: { dirtyChance: 0 } });
    const lab = findEquip(s, "RESEARCH_LAB");
    player(s, "p1").room = lab.room;
    player(s, "p1").ap = 12;
    player(s, "p1").statuses.push("genius");
    const freeResearch = RESEARCH_IDS.find((id) => !RESEARCH_REQUIRES[id])!;
    s = mustApply(s, "p1", { type: "research", equipment: lab.id, research: freeResearch });
    expect(player(s, "p1").stats.research_progress_added).toBe(100);
    expect(player(s, "p1").stats.research_completed).toBe(1);

    // Project
    const core = findEquip(s, "NERON_CORE");
    player(s, "p1").room = core.room;
    player(s, "p1").ap = 12;
    player(s, "p1").statuses.push("genius");
    s.titles.neron_admin = "p1";
    const proj = s.projectDeck[0]!;
    s = mustWork(s, "p1", { type: "project", equipment: core.id, project: proj });
    expect(player(s, "p1").stats.projects_progress_added).toBe(100);
    expect(player(s, "p1").stats.projects_completed).toBe(1);

    // PILGRED
    const pilgredTerm = findEquip(s, "PILGRED");
    player(s, "p1").room = pilgredTerm.room;
    player(s, "p1").ap = 12;
    s = mustApply(s, "p1", { type: "repair_pilgred", equipment: pilgredTerm.id });
    expect(player(s, "p1").stats.pilgred_progress_added).toBeGreaterThan(0);

    // Botany: water plant & harvest fruit at day start
    const garden = s.config.botany.gardenRoom;
    player(s, "p1").room = garden;
    player(s, "p1").ap = 12;
    spawnInRoom(s, garden, "tree_pot", 1, {
      plant: { species: "fruit_banana", age: null, thirst: 1, sick: false },
    });
    const pot = s.items.at(-1)!;
    s = mustApply(s, "p1", { type: "water", item: pot.id });
    expect(player(s, "p1").stats.plants_watered).toBe(1);
    s = nextDay(s);
    expect(s.shipStats.fruits_harvested).toBeGreaterThanOrEqual(1);
    expect("fruits_harvested" in player(s, "p1").stats).toBe(false);
  });
});

describe("Navigation, Space Combat & Expeditions stats", () => {
  it("tracks planets_scanned, planets_analyzed, hunters_killed, patrol_takeoffs, expeditions, sectors, and ship-wide counterparts", () => {
    let s = ship({
      astro: { scan: { chance: 1 } },
      turrets: { chance: 1, damage: [10, 10] },
      patrol: { takeoff: { cleanChance: 1 } },
    });
    const astro = findEquip(s, "ASTRO_MODULE");
    player(s, "p1").room = astro.room;
    player(s, "p1").ap = 12;
    s = mustApply(s, "p1", { type: "scan_planet", equipment: astro.id });
    expect(player(s, "p1").stats.planets_scanned).toBe(1);

    const planet = s.planets.p1![0]!;
    s = mustApply(s, "p1", { type: "analyze_planet", equipment: astro.id, planet: planet.id });
    expect(player(s, "p1").stats.planets_analyzed).toBe(1);

    // Arrive in orbit around the planet
    s.navigation.arriving = { planet: planet.id };
    arriveShip(s);
    expect(s.shipStats.jumps_completed).toBe(1);
    expect(s.shipStats.planets_orbited).toBe(1);

    // Launch a 2-person expedition and resolve 1 sector
    for (const id of ["p1", "p2"] as const) {
      player(s, id).room = s.config.expedition.room;
      produceItem(s, player(s, id), "space_suit");
    }
    player(s, "p2").boardedIcarus = true;
    runExpedition(s, player(s, "p1"));
    expect(player(s, "p1").stats.expeditions_joined).toBe(1);
    expect(player(s, "p2").stats.expeditions_joined).toBe(1);
    expect(s.shipStats.expeditions_launched).toBe(1);
    expect("expeditions_joined" in s.shipStats).toBe(false);

    expeditionStep(s);
    expect(player(s, "p1").stats.sectors_explored).toBe(1);
    expect(player(s, "p2").stats.sectors_explored).toBe(1);
    expect(s.shipStats.ship_sectors_explored).toBe(1);
    expect("sectors_explored" in s.shipStats).toBe(false);

    // Strand the expedition -> expeditions_lost_or_stranded + icarus_lost
    if (s.expedition) {
      strandExpedition(s);
      expect(s.shipStats.expeditions_lost_or_stranded).toBe(1);
      expect(s.shipStats.icarus_lost).toBe(1);
    }

    // Turret kill (hunter vs asteroid) + asteroid escape + patrol takeoff
    const turret = findEquip(s, "TURRET_COMMAND");
    player(s, "p3").room = turret.room;
    player(s, "p3").ap = 12;
    const hunter = newHunter(s, "hunter");
    s.hunters.list.push(hunter);
    s = mustApply(s, "p3", { type: "turret_attack", equipment: turret.id, hunter: hunter.id });
    expect(player(s, "p3").stats.hunters_killed).toBe(1);
    expect(s.shipStats.hunters_destroyed).toBe(1);
    expect(player(s, "p3").stats.asteroids_destroyed).toBeUndefined();

    const asteroid = newHunter(s, "asteroid");
    asteroid.hp = 5;
    s.hunters.list.push(asteroid);
    s = mustApply(s, "p3", { type: "turret_attack", equipment: turret.id, hunter: asteroid.id });
    expect(player(s, "p3").stats.asteroids_destroyed).toBe(1);
    expect(s.shipStats.asteroids_destroyed).toBe(1);
    expect(player(s, "p3").stats.hunters_killed).toBe(1);
    expect(s.shipStats.hunters_destroyed).toBe(1);

    // Asteroid left behind on jump counts under asteroids_escaped, not hunters_escaped
    s.hunters.list.push(newHunter(s, "asteroid"));
    huntersFollow(s);
    expect(s.shipStats.asteroids_escaped).toBe(1);
    expect(s.shipStats.hunters_escaped).toBeUndefined();

    const patrol = PATROL_SHIPS[0]!;
    player(s, "p3").room = patrol.bay;
    player(s, "p3").skills.push("pilot");
    player(s, "p3").ap = 12;
    s = mustApply(s, "p3", { type: "takeoff", equipment: interfaceId(patrol) });
    expect(player(s, "p3").stats.patrol_takeoffs).toBe(1);
  });
});

describe("Social, Chat, Combat & Security stats", () => {
  it("tracks chat_messages_total, jokes_told, comforts_given, damage_dealt_to_crew, humans_killed, mush_killed, hostiles_killed", () => {
    let s = ship({ punch: { successChance: 1, effect: { damage: [20, 20] }, crit: { chance: 0 }, nose: { chance: 0 } } });
    giveITrackies(s);
    const before = s;
    s = must(sendChat(s, "p1", "global", "Hello crew"));
    expect(player(s, "p1").stats.chat_messages_total).toBe(1);
    expect(s.shipStats.chat_messages_total).toBe(1);
    // Input state was not mutated by sendChat's shallow clone
    expect(player(before, "p1").stats.chat_messages_total).toBeUndefined();
    expect(before.shipStats.chat_messages_total).toBeUndefined();

    // Tell joke & Comfort
    for (const id of ["p0", "p1", "p2", "p3"] as const) {
      player(s, id).room = "LABORATORY";
      player(s, id).ap = 12;
    }
    player(s, "p1").skills.push("optimistic", "shrink");
    s = mustApply(s, "p1", { type: "tell_joke", target: "p2", text: "Why did the Mush cross the bay?" });
    s = mustApply(s, "p1", { type: "comfort", target: "p2" });
    expect(player(s, "p1").stats.jokes_told).toBe(1);
    expect(player(s, "p1").stats.comforts_given).toBe(1);

    // Kill a hostile
    const hostile = spawnHostile(s, "vermin", "LABORATORY");
    hostile.hp = 1;
    s = mustApply(s, "p1", { type: "punch", target: hostile.id });
    expect(player(s, "p1").stats.hostiles_killed).toBe(1);

    // Kill Mush p0 and human p2
    const p0Hp = player(s, "p0").hp;
    s = mustApply(s, "p1", { type: "punch", target: "p0" });
    expect(player(s, "p1").stats.damage_dealt_to_crew).toBe(p0Hp);
    expect(player(s, "p1").stats.mush_killed).toBe(1);
    expect(s.shipStats.total_deaths).toBe(1);

    const p2Hp = player(s, "p2").hp;
    s = mustApply(s, "p1", { type: "punch", target: "p2" });
    expect(player(s, "p1").stats.damage_dealt_to_crew).toBe(p0Hp + p2Hp);
    expect(player(s, "p1").stats.humans_killed).toBe(1);
    expect(s.shipStats.total_deaths).toBe(2);
  });
});

describe("Mush & Ship-wide stats", () => {
  it("tracks spores_extracted, spores_placed, conversions, sabotages, secret_actions_leaked, total_conversions, total_mush_cured", () => {
    let s = ship({ sabotage: { defaultChance: 1 }, repair: { chance: { COFFEE_DISPENSER: 1 } } });
    const dispenser = findEquip(s, "COFFEE_DISPENSER");
    player(s, "p0").room = dispenser.room;
    player(s, "p1").room = dispenser.room; // witness!
    player(s, "p0").ap = 12;

    // Extract spore with a witness in the room -> spores_extracted + secret_actions_leaked
    s = mustApply(s, "p0", { type: "extract_spore" });
    expect(player(s, "p0").stats.spores_extracted).toBe(1);
    expect(player(s, "p0").stats.secret_actions_leaked).toBe(1);

    // Spike p1 enough to convert -> spores_placed, conversions, total_conversions
    s.contamination.p1 = s.config.infection.capacity - 1;
    s = mustApply(s, "p0", { type: "spike", target: "p1" });
    expect(player(s, "p0").stats.spores_placed).toBe(1);
    expect(player(s, "p0").stats.conversions).toBe(1);
    expect(s.shipStats.total_conversions).toBe(1);

    // Trap room -> also counts toward spores_placed
    player(s, "p0").mushSkills.push("trapper");
    player(s, "p0").spores = 1;
    s = mustApply(s, "p0", { type: "trap_room" });
    expect(player(s, "p0").stats.spores_placed).toBe(2);

    // Cure p1 -> total_mush_cured
    expect(cure(s, player(s, "p1"))).toBe(true);
    expect(s.shipStats.total_mush_cured).toBe(1);

    // Sabotage equipment
    s = mustApply(s, "p0", { type: "sabotage", equipment: dispenser.id });
    expect(player(s, "p0").stats.sabotages).toBe(1);

    // Hull loss & zero oxygen cycle
    s.ship.plasmaShield = 0;
    damageShip(s, 15);
    expect(s.shipStats.hull_lost_total).toBe(15);
    expect(s.shipStats.lowest_hull_reached).toBe(s.ship.hull);

    s.ship.oxygen = 0;
    burnOxygen(s, true);
    expect(s.shipStats.cycles_at_zero_oxygen).toBe(1);
  });

  it("counts across Transfers, pre-selection, and single player", () => {
    // Pre-selection
    let pre = ship();
    pre.preselection = true;
    player(pre, "p1").room = "LABORATORY";
    pre = mustApply(pre, "p1", { type: "move", to: pre.config.rooms.LABORATORY![0]! });
    expect(player(pre, "p1").stats.rooms_moved).toBe(1);

    // Transfer follows the mind
    swapMinds(pre, player(pre, "p0"), player(pre, "p1"));
    expect(player(pre, "p0").stats.rooms_moved).toBe(1);
    expect(player(pre, "p1").stats.rooms_moved).toBeUndefined();

    // Single player (bot seats)
    let sp = createGame(makeSeats(4, "others"), noCharacterModifiers(testConfig()), 1, { p1: "mush" });
    player(sp, "p0").room = "LABORATORY";
    player(sp, "p1").room = "LABORATORY";
    sp = mustApply(sp, "p0", { type: "move", to: sp.config.rooms.LABORATORY![0]! });
    sp = mustApply(sp, "p1", { type: "move", to: sp.config.rooms.LABORATORY![0]! });
    expect(player(sp, "p0").stats.rooms_moved).toBe(1);
    expect(player(sp, "p1").stats.rooms_moved).toBe(1);
    expect(sp.shipStats.rooms_moved).toBe(2);

    // End game finalizes ship snapshots
    endGame(sp, "humans", "sol");
    expect(sp.shipStats.total_cycles).toBe(sp.cycle);
    expect(sp.shipStats.total_days).toBe(1);
    expect(sp.shipStats.humans_survived).toBe(3);
    expect(sp.shipStats.mush_survived).toBe(1);
  });
});
