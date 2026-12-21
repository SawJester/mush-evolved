// Wiring tests for the v2 pure ship-wide stats (#759, part of #562).

import { describe, expect, it } from "vitest";
import { botanyDay } from "../src/botany.ts";
import { neronAnnounce } from "../src/chat.ts";
import { damage, killPlayer } from "../src/death.ts";
import { newDrone, supportDrone } from "../src/drones.ts";
import { fireCycle, startFire } from "../src/fire.ts";
import { boardingCycle } from "../src/hostiles.ts";
import { huntersCycle, newHunter } from "../src/hunters.ts";
import { incidentsCycle } from "../src/incidents.ts";
import { CAT_ITEM, SUPPORT_DRONE_ITEM, TREE_POT_ITEM } from "../src/itemIds.ts";
import { swapMinds } from "../src/mind.ts";
import { completeProject } from "../src/projectEffects.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { schrodinger } from "../src/schrodinger.ts";
import { spoilFood } from "../src/spoilage.ts";
import { endGame } from "../src/victory.ts";
import type { GameState, ItemState } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so chances and costs are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

describe("Pure ship-wide stats (v2, #759)", () => {
  it("tracks peak_simultaneous_fires, cycles_with_active_fires, fires_spread and hull_lost_to_fires", () => {
    const s = ship({
      fire: {
        spreadChance: 1,
        maxSpreads: 1,
        breakChance: 0,
        hullChance: 1,
        hullDamage: [4, 4],
        damage: 0,
      },
    });
    startFire(s, "BRIDGE");
    startFire(s, "LABORATORY");
    expect(s.shipStats.peak_simultaneous_fires).toBe(2);

    // First cycle: 1 fire spreads (BRIDGE -> neighbour, bringing simultaneous fires to 3), 2nd fire damages hull by 4.
    fireCycle(s);
    expect(s.shipStats.cycles_with_active_fires).toBe(1);
    expect(s.shipStats.fires_spread).toBe(1);
    expect(s.shipStats.peak_simultaneous_fires).toBe(3);
    expect(s.shipStats.hull_lost_to_fires).toBe(4);
    expect(s.shipStats.hull_lost_total).toBe(4);

    // Extinguish all fires: peak stays at 3, next cycle with no fires doesn't increment cycles_with_active_fires.
    s.fires = [];
    fireCycle(s);
    expect(s.shipStats.cycles_with_active_fires).toBe(1);
    expect(s.shipStats.peak_simultaneous_fires).toBe(3);
    for (const p of s.players) {
      expect(Object.keys(p.stats)).toEqual([]);
    }
  });

  it("tracks hull_lost_to_hunters and hull_lost_to_asteroids separately from total hull lost", () => {
    const s = ship({
      hunters: { waveChance: 0, openingWave: 0 },
      ship: { plasmaShield: { start: 0, max: 100, regen: 0, absorbPercent: 0, projectAbsorbPercent: 0 } },
    });
    s.bios.plasma_shield = false;
    s.hunters.since = 1;

    // A plain hunter aimed at the ship with 100% hit chance
    const h = newHunter(s, "hunter");
    h.target = { kind: "ship" };
    h.hitChance = 1;
    s.hunters.list = [h];
    const hullBeforeHunter = s.ship.hull;
    huntersCycle(s, 1);
    const hunterLoss = hullBeforeHunter - s.ship.hull;
    expect(hunterLoss).toBeGreaterThan(0);
    expect(s.shipStats.hull_lost_to_hunters).toBe(hunterLoss);
    expect(s.shipStats.hull_lost_to_asteroids).toBeUndefined();

    // An asteroid about to impact (countdown 1 -> 0)
    const a = newHunter(s, "asteroid");
    a.countdown = 1;
    a.hp = 7;
    s.hunters.list = [a];
    huntersCycle(s, 1);
    expect(s.shipStats.hull_lost_to_asteroids).toBe(7);
    expect(s.shipStats.hull_lost_to_hunters).toBe(hunterLoss);
    expect(s.shipStats.hull_lost_total).toBe(hunterLoss + 7);
  });

  it("tracks pirates_boarded when a pirate ship boards", () => {
    const s = ship();
    const pirateShip = newHunter(s, "pirate_ship");
    pirateShip.countdown = 0;
    s.hunters.list = [pirateShip];
    boardingCycle(s);
    const expectedCount = s.config.hunters.types.pirate_ship.boarding!.count;
    expect(s.shipStats.pirates_boarded).toBe(expectedCount);
    // Boarding again on a ship with null countdown does not double count
    boardingCycle(s);
    expect(s.shipStats.pirates_boarded).toBe(expectedCount);
  });

  it("tracks equipment_broken_by_incidents and fires_started_by_incidents", () => {
    // Only equipment_breakdown enabled
    const zeroedCatalog = Object.fromEntries(
      Object.keys(testConfig().incidents.catalog).map((k) => [k, { cost: 999, weight: 0 }]),
    );
    const s1 = ship({
      incidents: {
        rollPoints: 1,
        catalog: { ...zeroedCatalog, oxygen_leak: { cost: 1, weight: 1 } } as never,
      },
    });
    s1.incidentPoints = 0;
    incidentsCycle(s1, 1);
    expect(s1.shipStats.equipment_broken_by_incidents).toBe(1);
    expect(s1.shipStats.fires_started_by_incidents).toBeUndefined();

    // Only fire incident enabled
    const s2 = ship({
      incidents: {
        rollPoints: 1,
        catalog: { ...zeroedCatalog, fire: { cost: 1, weight: 1 } } as never,
      },
    });
    s2.incidentPoints = 0;
    incidentsCycle(s2, 1);
    expect(s2.shipStats.fires_started_by_incidents).toBe(1);
    expect(s2.shipStats.peak_simultaneous_fires).toBe(1);
  });

  it("tracks drone_repairs and drone_moves", () => {
    const s = ship({
      drones: { maxChance: 1 },
      repair: { chance: { OXYGEN_TANK: 1 } },
    });
    const droneItem: ItemState = {
      id: "drone-test",
      type: SUPPORT_DRONE_ITEM,
      at: { kind: "room", id: "REFECTORY" },
      drone: newDrone(s),
    };
    s.equipment.REFECTORY = [];
    s.items = [droneItem];
    s.doors = {};

    // Nothing broken in REFECTORY -> drone moves
    supportDrone.act!(s, droneItem, "REFECTORY");
    expect(s.shipStats.drone_moves).toBe(1);
    expect(s.shipStats.drone_repairs).toBeUndefined();

    // Put a broken oxygen tank in its new room -> drone repairs it
    const nowRoom = droneItem.at.id;
    s.equipment[nowRoom] = [{ id: "tank-broken", type: "OXYGEN_TANK", broken: true }];
    supportDrone.act!(s, droneItem, nowRoom);
    expect(s.shipStats.drone_repairs).toBe(1);
    expect(s.shipStats.drone_moves).toBe(1);
  });

  it("tracks schrodinger_moves and schrodinger_scratches (petting and picking up)", () => {
    const s = ship({
      schrodinger: {
        caress: { cost: { ap: 1 }, morale: 3, injuryChance: 1 },
        take: { injuryChance: 1 },
      },
    });
    // Place Schrödinger in LABORATORY, owner absent -> moves out of occupied room
    const cat: ItemState = { id: "cat-test", type: CAT_ITEM, at: { kind: "room", id: "LABORATORY" } };
    s.items.push(cat);
    player(s, "p1").room = "LABORATORY";
    player(s, "p1").ap = 10;
    player(s, "p1").hp = 14;
    // Move Schrödinger via NPC tick
    let moved = false;
    for (let i = 0; i < 10 && !moved; i++) {
      schrodinger.act!(s, cat, cat.at.id);
      if ((s.shipStats.schrodinger_moves ?? 0) > 0) moved = true;
    }
    expect(s.shipStats.schrodinger_moves).toBeGreaterThanOrEqual(1);

    // Put Schrödinger back in p1's room: take triggers scratch, then caress triggers scratch
    cat.at = { kind: "room", id: "LABORATORY" };
    let next = mustApply(s, "p1", { type: "take", item: cat.id });
    expect(next.shipStats.schrodinger_scratches).toBe(1);
    next = mustApply(next, "p1", { type: "caress", item: cat.id });
    expect(next.shipStats.schrodinger_scratches).toBe(2);
  });

  it("tracks food_items_spoiled (once per item) and plants_dried_out", () => {
    const s = ship();
    s.items.push(
      { id: "rat-1", type: "cooked_ration", at: { kind: "room", id: "REFECTORY" } },
      { id: "rat-2", type: "cooked_ration", at: { kind: "room", id: "REFECTORY" }, spoil: "unstable" },
      {
        id: "pot-1",
        type: TREE_POT_ITEM,
        at: { kind: "room", id: "HYDROPONIC_GARDEN" },
        plant: { species: "banana", age: null, thirst: 1, sick: false },
      },
    );

    // Day 1: rat-1 spoils (undefined -> unstable), rat-2 was already spoiled; pot-1 dries out (1 -> 2)
    spoilFood(s);
    botanyDay(s);
    expect(s.shipStats.food_items_spoiled).toBe(1);
    expect(s.shipStats.plants_dried_out).toBe(1);

    // Day 2: neither rat-1 nor pot-1 increments again (already spoiled / already dried)
    spoilFood(s);
    botanyDay(s);
    expect(s.shipStats.food_items_spoiled).toBe(1);
    expect(s.shipStats.plants_dried_out).toBe(1);
  });

  it("tracks deaths by cause across combat, fire, asphyxiation, disease, expedition, starvation and quarantine", () => {
    const s = createGame(makeSeats(10), noCharacterModifiers(testConfig()), 1, { p0: "mush" });
    killPlayer(s, player(s, "p1"), "assassinated");
    killPlayer(s, player(s, "p2"), "burnt");
    killPlayer(s, player(s, "p3"), "asphyxia");
    // Disease via sepsis and via disease-flagged injury
    killPlayer(s, player(s, "p4"), "sepsis");
    damage(s, player(s, "p5"), player(s, "p5").hp, "injury", undefined, { disease: true });
    killPlayer(s, player(s, "p6"), "exploration_combat");
    killPlayer(s, player(s, "p7"), "starvation");
    killPlayer(s, player(s, "p8"), "quarantined");

    expect(s.shipStats.deaths_combat).toBe(1);
    expect(s.shipStats.deaths_fire).toBe(1);
    expect(s.shipStats.deaths_asphyxiation).toBe(1);
    expect(s.shipStats.deaths_disease).toBe(2);
    expect(s.shipStats.deaths_expedition).toBe(1);
    expect(s.shipStats.deaths_starvation).toBe(1);
    expect(s.shipStats.deaths_quarantine).toBe(1);
    expect(s.shipStats.total_deaths).toBe(8);
  });

  it("tracks neron_announcements, neron_crazy_announcements and projects_unlocked", () => {
    const s = ship({ bios: { crazyChance: 1 } });
    const beforeAnn = s.shipStats.neron_announcements ?? 0;
    const beforeCrazy = s.shipStats.neron_crazy_announcements ?? 0;

    // A mood-enabled announcement while AI inhibitors are on rolls crazy (crazyChance = 1)
    s.bios.ai_inhibitors = true;
    neronAnnounce(s, "equipmentBroken", { equipment: "OXYGEN_TANK" });
    expect(s.shipStats.neron_announcements).toBe(beforeAnn + 1);
    expect(s.shipStats.neron_crazy_announcements).toBe(beforeCrazy + 1);

    // Completing a project increments projects_unlocked (and posts a NERON announcement)
    completeProject(s, "NOISE_REDUCER");
    expect(s.shipStats.projects_unlocked).toBe(1);
    expect(s.shipStats.neron_announcements).toBe(beforeAnn + 2);
  });

  it("counts in pre-selection, single player, with Mush actors, across Transfers, and hides until game ends", () => {
    // Pre-selection & single-player
    const sp = createGame(makeSeats(4, "others"), noCharacterModifiers(testConfig({ mushCount: 1 })), 1, { p0: "mush" });
    sp.preselection = true;
    startFire(sp, "BRIDGE");
    expect(sp.shipStats.peak_simultaneous_fires).toBe(1);

    // Transfer does not disturb shipStats, and shipStats is hidden from views until ended
    swapMinds(sp, player(sp, "p0"), player(sp, "p1"));
    expect(sp.shipStats.peak_simultaneous_fires).toBe(1);
    for (const p of sp.players) {
      expect(viewFor(sp, p.id).shipStats).toBeNull();
    }
    endGame(sp, "humans", "sol");
    for (const p of sp.players) {
      expect(viewFor(sp, p.id).shipStats?.peak_simultaneous_fires).toBe(1);
    }
  });
});
