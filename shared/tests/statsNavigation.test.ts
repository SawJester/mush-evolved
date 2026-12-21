// Wiring tests for the v2 navigation, space combat and expedition stats (#756, part of #562).

import { describe, expect, it } from "vitest";
import { ICARUS_EQUIPMENT } from "../src/actions/icarus_takeoff.ts";
import { SUPER_CALC_EQUIPMENT } from "../src/equipment.ts";
import { expeditionStep } from "../src/expeditions.ts";
import { LIQUID_MAP_ITEM } from "../src/itemIds.ts";
import { swapMinds } from "../src/mind.ts";
import { PATROL_SHIPS, commandId, interfaceId } from "../src/patrol.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { endGame } from "../src/victory.ts";
import type { GameState, ItemState, Planet, PlanetTag, RoomId } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so costs and chances are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function give(s: GameState, id: string, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...extra } as ItemState);
}

function drop(s: GameState, room: RoomId, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "room", id: room }, ...extra } as ItemState);
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

function makePlanet(id: string, tags: PlanetTag[], known = false): Planet {
  return {
    id,
    name: `Planet-${id}`,
    direction: "north",
    distance: 2,
    sectors: tags.map((tag) => ({ tag, known })),
  };
}

describe("Navigation, Space Combat & Expedition stats (v2)", () => {
  it("counts sectors_revealed from analyze_planet and Magellan Liquid Maps on scan_planet", () => {
    let s = ship({ astro: { scan: { chance: 1 } } });
    const astro = findEquip(s, "ASTRO_MODULE");
    player(s, "p1").room = astro.room;
    player(s, "p1").ap = 12;

    // Liquid Map on the Bridge floor reveals 1-2 sectors when scanning.
    drop(s, s.config.liquidMap.room, "lmap1", LIQUID_MAP_ITEM);
    s = mustApply(s, "p1", { type: "scan_planet", equipment: astro.id });
    const scanned = s.planets.p1![0]!;
    const revealedByMap = scanned.sectors.filter((sec) => sec.known).length;
    expect(revealedByMap).toBeGreaterThan(0);
    expect(player(s, "p1").stats.sectors_revealed).toBe(revealedByMap);
    expect(s.shipStats.sectors_revealed).toBe(revealedByMap);

    // Analyzing reveals additional sectors.
    const before = scanned.sectors.filter((sec) => sec.known).length;
    s = mustApply(s, "p1", { type: "analyze_planet", equipment: astro.id, planet: scanned.id });
    const after = s.planets.p1![0]!.sectors.filter((sec) => sec.known).length;
    expect(after).toBeGreaterThan(before);
    expect(player(s, "p1").stats.sectors_revealed).toBe(after);
    expect(s.shipStats.sectors_revealed).toBe(after);
  });

  it("counts planets_deleted on delete_planet", () => {
    let s = ship();
    const astro = findEquip(s, "ASTRO_MODULE");
    player(s, "p1").room = astro.room;
    const planet = makePlanet("pl-del", ["OXYGEN", "FOREST"]);
    s.planets.p1 = [planet];

    s = mustApply(s, "p1", { type: "delete_planet", equipment: astro.id, planet: planet.id });
    expect(player(s, "p1").stats.planets_deleted).toBe(1);
    expect(s.shipStats.planets_deleted).toBe(1);
  });

  it("counts jumps_triggered on travel (with fuel) and leave_orbit (with enough fuel), and ship_turns on turn_ship", () => {
    let s = ship();
    const cmd = findEquip(s, "PILOT_MODULE");
    player(s, "p1").room = cmd.room;
    player(s, "p1").ap = 12;
    s.titles.commander = "p1";

    // Turn ship
    s = mustApply(s, "p1", { type: "turn_ship", equipment: cmd.id, side: "left" });
    expect(player(s, "p1").stats.ship_turns).toBe(1);
    expect(s.shipStats.ship_turns).toBe(1);

    // Travel with empty combustion chamber does not trigger a jump
    s.ship.combustion = 0;
    s = mustApply(s, "p1", { type: "travel", equipment: cmd.id });
    expect(player(s, "p1").stats.jumps_triggered).toBeUndefined();

    // Travel with fuel triggers a jump
    s.ship.combustion = 2;
    s = mustApply(s, "p1", { type: "travel", equipment: cmd.id });
    expect(player(s, "p1").stats.jumps_triggered).toBe(1);
    expect(s.shipStats.jumps_triggered).toBe(1);

    // Leave orbit: insufficient fuel does not trigger a jump
    s.navigation.arriving = null;
    const planet = makePlanet("pl-orb", ["OXYGEN"]);
    s.planets.p1 = [planet];
    s.navigation.orbit = planet.id;
    s.ship.combustion = 0;
    s = mustApply(s, "p1", { type: "leave_orbit", equipment: cmd.id });
    expect(player(s, "p1").stats.jumps_triggered).toBe(1);

    // Leave orbit with enough fuel triggers a jump
    s.ship.combustion = s.config.navigation.leaveOrbit.fuel;
    s = mustApply(s, "p1", { type: "leave_orbit", equipment: cmd.id });
    expect(player(s, "p1").stats.jumps_triggered).toBe(2);
    expect(s.shipStats.jumps_triggered).toBe(2);
  });

  it("counts eden_computations only on success", () => {
    let failState = ship({ eden: { compute: { successChance: 0 } } });
    failState.equipment.COMMAND_CENTER.push({ id: "sc1", type: SUPER_CALC_EQUIPMENT });
    player(failState, "p1").room = "COMMAND_CENTER";
    for (let i = 0; i < failState.config.eden.compute.fragments; i++) drop(failState, "COMMAND_CENTER", `frag_${i}`, failState.config.eden.compute.fragmentItem);
    failState = mustApply(failState, "p1", { type: "compute_eden", equipment: "sc1" });
    expect(player(failState, "p1").stats.eden_computations).toBeUndefined();

    let okState = ship({ eden: { compute: { successChance: 1 } } });
    okState.equipment.COMMAND_CENTER.push({ id: "sc1", type: SUPER_CALC_EQUIPMENT });
    player(okState, "p1").room = "COMMAND_CENTER";
    for (let i = 0; i < okState.config.eden.compute.fragments; i++) drop(okState, "COMMAND_CENTER", `frag_${i}`, okState.config.eden.compute.fragmentItem);
    okState = mustApply(okState, "p1", { type: "compute_eden", equipment: "sc1" });
    expect(player(okState, "p1").stats.eden_computations).toBe(1);
    expect(okState.shipStats.eden_computations).toBe(1);
  });

  it("counts patrol_landings, rough_manoeuvres and patrol_ships_destroyed_by_pilot", () => {
    // Clean pilot: no rough manoeuvres
    let clean = ship();
    const ps = PATROL_SHIPS.find((p) => p.kind === "patrol")!;
    player(clean, "p1").room = ps.bay;
    player(clean, "p1").skills.push("pilot");
    player(clean, "p1").ap = 12;
    clean = mustApply(clean, "p1", { type: "takeoff", equipment: interfaceId(ps) });
    clean = mustApply(clean, "p1", { type: "land", equipment: commandId(ps) });
    expect(player(clean, "p1").stats.patrol_landings).toBe(1);
    expect(clean.shipStats.patrol_landings).toBe(1);
    expect(player(clean, "p1").stats.rough_manoeuvres).toBeUndefined();
    expect(player(clean, "p1").stats.patrol_ships_destroyed_by_pilot).toBeUndefined();

    // Non-pilot with cleanChance 0: rough manoeuvre on takeoff destroys ship at 1 armor
    let rough = ship({ patrol: { cleanChance: 0 } });
    rough.bios.crew_lock = "research";
    player(rough, "p1").room = ps.bay;
    player(rough, "p1").ap = 12;
    rough.patrolShips[ps.id]!.armor = rough.config.patrol.rough.armor;
    rough = mustApply(rough, "p1", { type: "takeoff", equipment: interfaceId(ps) });
    expect(player(rough, "p1").stats.rough_manoeuvres).toBe(1);
    expect(rough.shipStats.rough_manoeuvres).toBe(1);
    expect(player(rough, "p1").stats.patrol_ships_destroyed_by_pilot).toBe(1);
    expect(rough.shipStats.patrol_ships_destroyed_by_pilot).toBe(1);
  });

  it("counts turret_shots_fired and turret_hits on hits and misses", () => {
    const turret = findEquip(ship(), "TURRET_COMMAND");

    let miss = ship({ turrets: { chance: 0 } });
    player(miss, "p1").room = turret.room;
    miss.hunters.list.push({ id: "h1", type: "hunter", hp: 5, target: { kind: "ship" } });
    miss = mustApply(miss, "p1", { type: "turret_attack", equipment: turret.id, hunter: "h1" });
    expect(player(miss, "p1").stats.turret_shots_fired).toBe(1);
    expect(player(miss, "p1").stats.turret_hits).toBeUndefined();

    let hit = ship({ turrets: { chance: 1 } });
    player(hit, "p1").room = turret.room;
    hit.hunters.list.push({ id: "h1", type: "hunter", hp: 5, target: { kind: "ship" } });
    hit = mustApply(hit, "p1", { type: "turret_attack", equipment: turret.id, hunter: "h1" });
    expect(player(hit, "p1").stats.turret_shots_fired).toBe(1);
    expect(player(hit, "p1").stats.turret_hits).toBe(1);
    expect(hit.shipStats.turret_shots_fired).toBe(1);
    expect(hit.shipStats.turret_hits).toBe(1);
  });

  it("counts patrol_shots_fired and patrol_hits on hits and misses", () => {
    const ps = PATROL_SHIPS.find((p) => p.kind === "patrol")!;

    let miss = ship({ patrol: { shot: { chance: 0 } } });
    player(miss, "p1").room = ps.id;
    miss.patrolShips[ps.id]!.out = true;
    miss.hunters.list.push({ id: "h1", type: "hunter", hp: 5, target: { kind: "ship" } });
    miss = mustApply(miss, "p1", { type: "patrol_attack", equipment: commandId(ps), hunter: "h1" });
    expect(player(miss, "p1").stats.patrol_shots_fired).toBe(1);
    expect(player(miss, "p1").stats.patrol_hits).toBeUndefined();

    let hit = ship({ patrol: { shot: { chance: 1 } } });
    player(hit, "p1").room = ps.id;
    hit.patrolShips[ps.id]!.out = true;
    hit.hunters.list.push({ id: "h1", type: "hunter", hp: 5, target: { kind: "ship" } });
    hit = mustApply(hit, "p1", { type: "patrol_attack", equipment: commandId(ps), hunter: "h1" });
    expect(player(hit, "p1").stats.patrol_shots_fired).toBe(1);
    expect(player(hit, "p1").stats.patrol_hits).toBe(1);
    expect(hit.shipStats.patrol_shots_fired).toBe(1);
    expect(hit.shipStats.patrol_hits).toBe(1);
  });

  it("counts u_turns and expeditions_sabotaged during an expedition", () => {
    let s = ship({ instantExpeditions: false });
    const planet = makePlanet("pl-exp", ["OXYGEN", "FOREST", "DESERT", "SWAMP"]);
    s.planets.p1 = [planet];
    s.navigation.orbit = planet.id;
    player(s, "p0").room = s.config.expedition.room;
    player(s, "p0").skills.push("traitor");
    player(s, "p1").room = s.config.expedition.room;
    player(s, "p1").skills.push("pilot", "fast_backward");
    player(s, "p1").ap = 12;

    const icarus = findEquip(s, ICARUS_EQUIPMENT);
    s = mustApply(s, "p0", { type: "board_icarus", equipment: icarus.id });
    s = mustApply(s, "p1", { type: "board_icarus", equipment: icarus.id });
    s = mustApply(s, "p1", { type: "icarus_takeoff" });

    s = mustApply(s, "p0", { type: "sabotage_expedition" });
    expect(player(s, "p0").stats.expeditions_sabotaged).toBe(1);
    expect(s.shipStats.expeditions_sabotaged).toBe(1);

    s = mustApply(s, "p1", { type: "u_turn" });
    expect(player(s, "p1").stats.u_turns).toBe(1);
    expect(s.shipStats.u_turns).toBe(1);
  });

  it("counts expedition_fights_won and loot brought back (total, fruits, artifacts, starmaps) per returning member and once on the ship", () => {
    const customEvents = {
      LANDING: [{ kind: "nothing" as const, weight: 1 }],
      FOREST: [{ kind: "harvest" as const, amount: 2, weight: 1 }],
      RUINS: [{ kind: "artifact" as const, weight: 1 }],
      WRECK: [{ kind: "starmap" as const, weight: 1 }],
      PREDATOR: [{ kind: "fight" as const, creature: "easy_foe", weight: 1 }],
    };
    let s = ship({
      instantExpeditions: true,
      expedition: {
        sectors: 4,
        events: customEvents,
        loot: { artifacts: ["alien_oil"] },
        creatures: { easy_foe: { strength: [1], loot: { provision: 2, artifact: 1, starmap: 1 } } },
      },
    });
    const planet = makePlanet("pl-loot", ["OXYGEN", "FOREST", "RUINS", "WRECK", "PREDATOR"]);
    // Mark OXYGEN explored so the 4 unexplored sectors are exactly FOREST, RUINS, WRECK, PREDATORS.
    planet.sectors[0]!.explored = true;
    s.planets.p1 = [planet];
    s.navigation.orbit = planet.id;
    player(s, "p1").room = s.config.expedition.room;
    player(s, "p1").skills.push("pilot");
    player(s, "p2").room = s.config.expedition.room;

    const icarus = findEquip(s, ICARUS_EQUIPMENT);
    s = mustApply(s, "p1", { type: "board_icarus", equipment: icarus.id });
    s = mustApply(s, "p2", { type: "board_icarus", equipment: icarus.id });
    s = mustApply(s, "p1", { type: "icarus_takeoff" });

    // Fight won: 1 fight, credited to both crew members, counted once on ship
    expect(player(s, "p1").stats.expedition_fights_won).toBe(1);
    expect(player(s, "p2").stats.expedition_fights_won).toBe(1);
    expect(s.shipStats.expedition_fights_won).toBe(1);

    // Loot brought back:
    // FOREST harvest: 2 fruits
    // RUINS artifact: 1 artifact
    // WRECK starmap: 1 starmap
    // PREDATORS fight loot: 2 provisions + 1 artifact + 1 starmap
    // Totals: 8 items, 2 fruits, 2 artifacts, 2 starmaps — each counted once on ship!
    for (const id of ["p1", "p2"]) {
      expect(player(s, id).stats.expedition_loot_brought_back).toBe(8);
      expect(player(s, id).stats.expedition_fruits_brought_back).toBe(2);
      expect(player(s, id).stats.expedition_artifacts_brought_back).toBe(2);
      expect(player(s, id).stats.expedition_starmaps_brought_back).toBe(2);
    }
    expect(s.shipStats.expedition_loot_brought_back).toBe(8);
    expect(s.shipStats.expedition_fruits_brought_back).toBe(2);
    expect(s.shipStats.expedition_artifacts_brought_back).toBe(2);
    expect(s.shipStats.expedition_starmaps_brought_back).toBe(2);
  });

  it("does not count loot brought back when the expedition crew dies on the planet", () => {
    let s = ship({
      instantExpeditions: false,
      expedition: {
        sectors: 2,
        events: {
          LANDING: [{ kind: "nothing", weight: 1 }],
          FOREST: [{ kind: "harvest", amount: 2, weight: 1 }],
          SWAMP: [{ kind: "killAll", weight: 1 }],
        },
      },
    });
    const planet = makePlanet("pl-dead", ["OXYGEN", "FOREST", "SWAMP"]);
    planet.sectors[0]!.explored = true;
    s.planets.p1 = [planet];
    s.navigation.orbit = planet.id;
    player(s, "p1").room = s.config.expedition.room;
    player(s, "p1").skills.push("pilot");

    const icarus = findEquip(s, ICARUS_EQUIPMENT);
    s = mustApply(s, "p1", { type: "board_icarus", equipment: icarus.id });
    s = mustApply(s, "p1", { type: "icarus_takeoff" });
    // Force sector order: FOREST first (harvest), then SWAMP (killAll).
    s.expedition!.sectors = [1, 2];
    expeditionStep(s);
    expeditionStep(s);

    expect(player(s, "p1").alive).toBe(false);
    expect(player(s, "p1").stats.expedition_loot_brought_back).toBeUndefined();
    expect(player(s, "p1").stats.expedition_fruits_brought_back).toBeUndefined();
    expect(s.shipStats.expedition_loot_brought_back).toBeUndefined();
  });

  it("counts expedition_accidents_suffered on the victim, and skips when avoided by a rope", () => {
    const accidentEvents = {
      LANDING: [{ kind: "nothing" as const, weight: 1 }],
      MOUNTAIN: [{ kind: "accident" as const, weight: 1 }],
    };

    // Without rope: accident suffered
    let hurtState = ship({ instantExpeditions: true, expedition: { sectors: 1, events: accidentEvents } });
    const p1 = makePlanet("pl-acc", ["OXYGEN", "MOUNTAIN"]);
    p1.sectors[0]!.explored = true;
    hurtState.planets.p1 = [p1];
    hurtState.navigation.orbit = p1.id;
    player(hurtState, "p1").room = hurtState.config.expedition.room;
    player(hurtState, "p1").skills.push("pilot");
    const icarus1 = findEquip(hurtState, ICARUS_EQUIPMENT);
    hurtState = mustApply(hurtState, "p1", { type: "board_icarus", equipment: icarus1.id });
    hurtState = mustApply(hurtState, "p1", { type: "icarus_takeoff" });
    expect(player(hurtState, "p1").stats.expedition_accidents_suffered).toBe(1);
    expect(hurtState.shipStats.expedition_accidents_suffered).toBe(1);

    // With rope on a rope tag (MOUNTAIN): avoided, not counted
    let safeState = ship({ instantExpeditions: true, expedition: { sectors: 1, events: accidentEvents } });
    const p2 = makePlanet("pl-rope", ["OXYGEN", "MOUNTAIN"]);
    p2.sectors[0]!.explored = true;
    safeState.planets.p1 = [p2];
    safeState.navigation.orbit = p2.id;
    player(safeState, "p1").room = safeState.config.expedition.room;
    player(safeState, "p1").skills.push("pilot");
    give(safeState, "p1", "rope1", safeState.config.expedition.gear.rope.item);
    const icarus2 = findEquip(safeState, ICARUS_EQUIPMENT);
    safeState = mustApply(safeState, "p1", { type: "board_icarus", equipment: icarus2.id });
    safeState = mustApply(safeState, "p1", { type: "icarus_takeoff" });
    expect(player(safeState, "p1").stats.expedition_accidents_suffered).toBeUndefined();
  });

  it("follows Transfer (swapMinds), counts in pre-selection and for Mush, and stays hidden until game end", () => {
    let s = ship({ turrets: { chance: 1 } });
    s.preselection = true;
    const turret = findEquip(s, "TURRET_COMMAND");
    // p0 is Mush
    player(s, "p0").room = turret.room;
    s.hunters.list.push({ id: "h1", type: "hunter", hp: 10, target: { kind: "ship" } });
    s = mustApply(s, "p0", { type: "turret_attack", equipment: turret.id, hunter: "h1" });
    expect(player(s, "p0").stats.turret_shots_fired).toBe(1);
    expect(player(s, "p0").stats.turret_hits).toBe(1);

    // Hidden before game ends
    const midView = viewFor(s, "p0");
    expect(midView.crew).toBeNull();
    expect(midView.shipStats).toBeNull();

    // Transfer: stats follow the mind from p0 to p1
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(player(s, "p0").stats.turret_shots_fired).toBeUndefined();
    expect(player(s, "p1").stats.turret_shots_fired).toBe(1);
    expect(player(s, "p1").stats.turret_hits).toBe(1);

    // Revealed on endGame
    endGame(s, "humans", "sol");
    const endView = viewFor(s, "p1");
    expect(endView.crew?.find((c) => c.id === "p1")?.stats.turret_hits).toBe(1);
    expect(endView.shipStats?.turret_hits).toBe(1);
  });
});
