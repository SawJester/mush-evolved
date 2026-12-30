import { LUNCHBOX_ITEM, MICROWAVE_ITEM, TREE_POT_ITEM } from "../itemIds.ts";
import type { GameConfig } from "../types.ts";

/** Astronavigation, comms, merchants, hunters, turrets and patrol ships. Part of `DEFAULT_CONFIG` (config.ts). */
export const SPACE_CONFIG = {
  // Owner, 2026-11-08: a scan succeeds 80% of the time, 50% while the Planet scanner (Motor Room) is broken.
  // Decided 2026-10-19 (docs/plans/archive/astro.md): scan 3 AP, x1.25 per failure in a row (the 50% was the original's); x1.25 per failure in a row; analysis 2 AP; 2 planets per player.
  // Owner, 2026-10-22: planets get a direction and a distance (2 to 9 fuel, unique on the ship), and grow with the day.
  astro: {
    scan: { cost: { ap: 3 }, chance: 0.8, brokenScannerChance: 0.5, failureMultiplier: 1.25 },
    // Owner, 2026-10-27 (the wiki): analysing the planet the ship orbits is a deep analysis, 1 AP and 1 extra sector.
    analyze: { cost: { ap: 2 }, orbitCost: { ap: 1 }, orbitExtraSectors: 1 },
    maxPlanets: 2,
    distance: { min: 2, nearMax: 7, max: 9 },
    sizeByDay: [
      { fromDay: 1, min: 2, max: 12 },
      { fromDay: 5, min: 4, max: 16 },
      { fromDay: 10, min: 6, max: 20 },
    ],
  },
  // Owner, 2026-10-22: the Commander steers at the Command terminal. Turn, travel and leave orbit cost 1 AP each (the wiki);
  // leaving orbit burns 1 fuel and the ship starts facing north (Claude's defaults).
  navigation: { turn: { cost: { ap: 1 } }, travel: { cost: { ap: 1 } }, leaveOrbit: { cost: { ap: 1 }, fuel: 1 }, startHeading: "north" },
  // Owner, 2026-10-19 and 2026-10-21 (docs/plans/archive/comms.md): every comms action is 2 AP. Sol: 4%, +4% per failure, floor 4%.
  // Rebels: avg of two 1..40 draws, +100% each for a Radio Expert on the Bridge and Kivanç, a window of 8..16 cycles. NERON update: 25% per action.
  // Cygni: +1 damage on every patrol ship hit once reached (owner, 2026-11-07; eMush stacks it with the blaster gun).
  // Merchant ships (owner, 2026-11-15, #143): about 2 a day, 4 cycles in orbit, 2 AP a deal, paid from storage,
  // delivered to Front Storage. The transport has all 7 of the original's hails (owner, 2026-11-16), PILGREDISSIM with
  // only its crew deal; capsules received are items, fuel and oxygen paid come from the tanks. FOREST_DEAL's lunchbox
  // is a real item (owner, 2026-11-21).
  merchants: {
    arrivalChance: 0.25,
    stayCycles: 4,
    deal: { cost: { ap: 2 } },
    storageRooms: ["STORAGE_FRONT", "STORAGE_A_0", "STORAGE_A_1", "STORAGE_B_0", "STORAGE_B_1"],
    deliveryRoom: "STORAGE_FRONT",
    kinds: {
      transport: {
        weight: 1,
        hp: 16,
        events: {
          HUMAN_VS_FUEL: [
            { give: [{ kind: "crew", count: [1, 1] }], receive: [{ kind: "item", item: "fuel_capsule", count: [8, 12] }] },
            { give: [{ kind: "crew", count: [2, 2] }], receive: [{ kind: "item", item: "fuel_capsule", count: [10, 30] }], skill: "diplomacy" },
            { give: [{ kind: "item", item: "uncooked_ration", count: [4, 4] }], receive: [{ kind: "item", item: "fuel_capsule", count: [2, 4] }], skill: "botanic" },
          ],
          HUMAN_VS_OXY: [
            { give: [{ kind: "crew", count: [1, 1] }], receive: [{ kind: "item", item: "oxy_capsule", count: [5, 10] }] },
            { give: [{ kind: "fuel", count: [5, 10] }], receive: [{ kind: "item", item: "oxy_capsule", count: [10, 20] }], skill: "diplomacy" },
            { give: [{ kind: "crew", count: [2, 2] }], receive: [{ kind: "item", item: "oxy_capsule", count: [10, 20] }], skill: "diplomacy" },
          ],
          FOREST_DEAL: [
            { give: [{ kind: "item", item: TREE_POT_ITEM, count: [1, 1] }], receive: [{ kind: "item", item: "oxy_capsule", count: [8, 12] }, { kind: "item", item: "fuel_capsule", count: [1, 4] }] },
            { give: [{ kind: "item", item: TREE_POT_ITEM, count: [2, 2] }], receive: [{ kind: "item", item: "oxy_capsule", count: [12, 20] }, { kind: "item", item: "fuel_capsule", count: [3, 4] }], skill: "diplomacy" },
            {
              give: [{ kind: "item", item: TREE_POT_ITEM, count: [1, 1] }, { kind: "item", item: MICROWAVE_ITEM, count: [0, 1] }, { kind: "item", item: "blaster", count: [0, 1] }],
              receive: [{ kind: "item", item: "oxy_capsule", count: [12, 12] }, { kind: "item", item: LUNCHBOX_ITEM, count: [0, 1] }],
              skill: "diplomacy",
            },
          ],
          HUMAN_VS_TREE: [
            { give: [{ kind: "crew", count: [1, 1] }], receive: [{ kind: "item", item: TREE_POT_ITEM, count: [1, 1] }] },
            { give: [{ kind: "character", character: "ian" }], receive: [{ kind: "item", item: TREE_POT_ITEM, count: [4, 4] }, { kind: "item", item: "oxy_capsule", count: [4, 4] }], skill: "diplomacy" },
            { give: [{ kind: "crew", count: [2, 2] }], receive: [{ kind: "item", item: TREE_POT_ITEM, count: [3, 3] }], skill: "diplomacy" },
          ],
          GOOD_PROJECTIONS: [
            { give: [{ kind: "crew", count: [1, 1] }], receive: [{ kind: "project", count: [1, 1] }] },
            { give: [{ kind: "crew", count: [2, 2] }], receive: [{ kind: "project", count: [2, 2] }], skill: "diplomacy" },
            {
              give: [
                { kind: "item", item: "uncooked_ration", count: [4, 10] },
                { kind: "item", item: "metal_scraps", count: [4, 10] },
                { kind: "item", item: "plastic_scraps", count: [0, 2] },
                { kind: "oxygen", count: [4, 10] },
              ],
              receive: [{ kind: "project", count: [1, 1] }],
              skill: "diplomacy",
            },
          ],
          // Only the crew deal (owner, 2026-11-16), and only once 3 inactive players exist (merchants.ts `EVENT_OPEN`).
          PILGREDISSIM: [{ give: [{ kind: "crew", count: [3, 3] }], receive: [{ kind: "pilgred" }] }],
          // The officer picks the finished projects to give (owner, 2026-11-16); they get random unfinished ones.
          TECHNO_REWRITE: [
            { give: [{ kind: "project", count: [2, 2] }], receive: [{ kind: "project", count: [1, 1] }] },
            { give: [{ kind: "project", count: [3, 3] }], receive: [{ kind: "project", count: [2, 2] }], skill: "diplomacy" },
          ],
        },
      },
    },
  },
  theList: { startNames: 8, cost: { ap: 0 } },
  comms: {
    sol: { cost: { ap: 2 }, startChance: 4, chancePerFail: 4, radioExpertFactor: 2, radioExpertRoomFactor: 1.5, firstLinkMorale: 3 },
    rebel: { cost: { ap: 2 }, gainMax: 40, windowMin: 8, windowMax: 16, radioExpertBonus: 1, radioExpertRoom: "COMMAND_CENTER", kivancBonus: 1, kaladaanMorale: 6, cygniMorale: 3, cygniPatrolDamage: 1, siriusRationAp: 1 },
    xyloph: { cost: { ap: 2 }, qualityLoss: 20, neronBoostPercent: 25, lostAnalysisPerMush: 2.5, schoolBooks: 2, workshopBlueprints: 3 },
    neron: { cost: { ap: 2 }, rollMax: 100 },
  },
  // Owner, 2026-10-24 (#208): eMush's hunter numbers, the wiki's turret and hull repair.
  hunters: {
    points: { start: 40, perCycle: 6, hardFromDay: 5, hardBonus: 1, veryHardFromDay: 10, veryHardBonus: 2 },
    openingWave: 4,
    waveChance: 0.2,
    missBonus: 0.1,
    // Owner, 2026-10-24 (#240): eMush's share of hunters that follow a jump.
    followShare: 0.5,
    // Owner, 2026-10-28 (patrol plan, phase 4): eMush's 15% to aim at a patrol ship in flight, when one is out.
    patrolTargetChance: 0.15,
    // Owner, 2026-11-14: Meridon scrambler (FUNGUS_SCRAMBLER) gives a 20% chance to target a random shooting teammate.
    meridonScramblerChance: 0.2,
    // Owner, 2026-11-12 (#388): eMush's kinds (`HunterConfigData`). Draw weights 10/1/1/1/2, the Arack, asteroid and Trax
    // from day 5 and the D1000 from day 10, at most 2 of each a wave (1 D1000). The Arack stops travel and leaving orbit
    // (actions/travel.ts), the D1000 acts 3 times a cycle with armor 1, every Trax follows a jump, and the asteroid
    // doesn't shoot: 6 cycle changes after it arrives it hits the Daedalus for its hp, through the shield.
    // Debris (owner, 2026-11-21, #422): eMush's table per kind, weights by piece count (index = count) and by item.
    types: {
      hunter: { hp: 6, damage: [2, 4], hitChance: 0.8, actions: 1, armor: 0, cost: 10, weight: 10, fromDay: 1, maxPerWave: null, follows: "share", countdown: null, boarding: null, debris: { count: [0, 2, 1], types: { metal_scraps: 2, space_capsule: 1, plastic_scraps: 1 } } },
      spider: { hp: 6, damage: [1, 3], hitChance: 0.4, actions: 1, armor: 0, cost: 20, weight: 1, fromDay: 5, maxPerWave: 2, follows: "share", countdown: null, boarding: null, debris: { count: [0, 2, 1], types: { metal_scraps: 2, space_capsule: 2, plastic_scraps: 1 } } },
      asteroid: { hp: 20, damage: [0, 0], hitChance: 1, actions: 0, armor: 0, cost: 25, weight: 1, fromDay: 5, maxPerWave: 2, follows: "never", countdown: 6, boarding: null, debris: { count: [0, 2, 1, 1], types: { metal_scraps: 2, space_capsule: 1 } } },
      dice: { hp: 30, damage: [3, 6], hitChance: 0.6, actions: 3, armor: 1, cost: 30, weight: 1, fromDay: 10, maxPerWave: 1, follows: "never", countdown: null, boarding: null, debris: { count: [0, 2, 1, 1, 1], types: { metal_scraps: 2, space_capsule: 2, plastic_scraps: 1 } } },
      trax: { hp: 10, damage: [2, 3], hitChance: 0.5, actions: 1, armor: 0, cost: 20, weight: 2, fromDay: 5, maxPerWave: 2, follows: "all", countdown: null, boarding: null, debris: { count: [0, 2, 1, 1], types: { metal_scraps: 2, space_capsule: 1, plastic_scraps: 1 } } },
      // Pirate ship (owner, 2026-12-06): 6 hp, never shoots; 2 cycle changes after it arrives it puts 2 pirates aboard
      // together in one of the four bays, then stays in the fight without boarding again. Drawn in waves from day 5,
      // weight 2, cost 25, at most 1 a wave (owner, 2026-12-09). Its follows and debris are Claude's placeholders (the
      // asteroid's "never", the basic hunter's debris), not decided.
      pirate_ship: { hp: 6, damage: [0, 0], hitChance: 1, actions: 0, armor: 0, cost: 25, weight: 2, fromDay: 5, maxPerWave: 1, follows: "never", countdown: 2, boarding: { hostile: "pirate", count: 2, rooms: ["SPACESHIP_BAY_A", "SPACESHIP_BAY_AA", "SPACESHIP_BAY_B", "ICARUS"] }, debris: { count: [0, 2, 1], types: { metal_scraps: 2, space_capsule: 1, plastic_scraps: 1 } } },
    },
  },
  turrets: { cost: { ap: 1 }, chance: 0.3, failureMultiplier: 1.25, damage: [2, 4], charges: 4, rechargePerCycle: 1 },
  patrol: {
    takeoff: { cost: { ap: 2 }, injuryChance: 0.02, },
    land: { cost: { ap: 2 }, injuryChance: 0.02, },
    armor: { patrol: 10, pasiphae: 12 },
    // Owner, 2026-10-28 (phase 3): eMush's 10 charges, +1 a cycle while docked; a shot 1 AP, 40%, x1.25 a miss, 3-6, a Pilot x2.
    charges: 10,
    rechargePerCycle: 1,
    shot: { cost: { ap: 1 }, chance: 0.4, failureMultiplier: 1.25, damage: [3, 6], pilotAccuracyFactor: 2 },
    cleanChance: 0.2,
    sickPilotingApSurcharge: 1,
    rough: { hull: [2, 4], armor: 1, hp: [0, 2] },
    // Owner, 2026-10-28 (phase 5): eMush's 2 AP; a patrol ship 0 (75%) or 1 (25%), the Pasiphae 1, 2 or 3; while hunters
    // remain, 2-4 armor and the pilot 0 hp (50%) or 2-4.
    collect: { cost: { ap: 2 }, pieces: { patrol: [3, 1], pasiphae: [0, 1, 1, 1] }, armor: [2, 4], hp: { noneChance: 0.5, range: [2, 4] } },
    // Owner, 2026-10-28 (phase 6): eMush's 2 AP and 12%, back to full armor; an Engineer x2.
    renovate: { cost: { ap: 2 }, chance: 0.12, dirtyChance: 0.25, injuryChance: 0.05, engineerFactor: 2 },
    // Owner, 2026-12-18 (#390): 1 AP, 25% injury, 25% dirty, as in the original and eMush.
    eject: { cost: { ap: 1 }, injuryChance: 0.25, dirtyChance: 0.25 },
  },
} satisfies Partial<GameConfig>;
