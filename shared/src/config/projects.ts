import { START_BLUEPRINT_WEIGHTS } from "./shipSetup.ts";
import { TREE_POT_ITEM } from "../itemIds.ts";
import type { GameConfig } from "../types.ts";

/** NERON: BIOS, research, projects, PILGRED and Eden. Part of `DEFAULT_CONFIG` (config.ts). */
export const PROJECTS_CONFIG = {
  // Owner, 2026-11-21 (docs/plans/archive/bios-priority-lock.md): BIOS CPU priority effects (+1 sector for astronavigation, a flat +1% per contribution for projects/research; flat since 2026-12-08).
  // NERON's mood (owner, 2026-12-05, #555; eMushpedia's NERON page): each announcement with mood lines is crazy 25% of the time while inhibited.
  // Owner, 2026-12-08: NERON's Only Friend aboard adds +1 more to the projects/research priority and a 33% chance of one more sector with astronavigation.
  bios: { astroExtraSectors: 1, cpuPriorityBonus: 1, crazyChance: 0.25, friendCpuPriorityBonus: 1, friendAstroSectorChance: 0.33 },
  // Compute Eden (#478; owner, 2026-11-22, eMush): 2 AP or 1 Computer point, 33% per try, 3 star map fragments on the floor.
  eden: { compute: { cost: { ap: 2 }, successChance: 0.33, fragments: 3, fragmentItem: "super_map" } },
  // Decided 2026-10-16: working on a research costs 2 AP. Owner, 2026-10-26: its progress follows the original's relay formula.
  // Owner, 2026-11-24: per-research base efficiency (1–18, mirrored from eMush) overrides `progress.rate` via `researchProgressConfig`.
  // Owner, 2026-10-31 (docs/plans/archive/research-sabotage.md): assays at the quarter marks, Contaminate costs 1 AP; base spoil chance raised from 5% to 12% (owner, 2026-11-25).
  research: { cost: { ap: 2 }, progress: { rate: 6, mod: 10, skillBoost: 4, relayPenalty: 2 }, dirtyChance: 0.15, assayMarks: [25, 50, 75, 100], spoilChance: 0.12, contaminate: { cost: { ap: 1 } }, guaranaExtraAp: 1, mycoAlarmYield: 3, steroidsYield: 4, steroidsMp: 8, nccLensYield: 2 },
  // Decided 2026-10-18: NERON projects work like research (2 AP; owner, 2026-10-26: the same relay formula).
  // Owner, 2026-11-14: 3 randomly drawn projects offered at a time, rolling progress directly with a relay streak (no tokens).
  // Owner, 2026-11-23: per-project base efficiency (1–18, mirrored from eMush) overrides `progress.rate` via `projectProgressConfig`.
  project: {
    offerCount: 3,
    cost: { ap: 2 },
    progress: { rate: 6, mod: 10, skillBoost: 4, relayPenalty: 2 },
    noiseReducer: { maxAp: 2 },
    // Owner, 2026-11-08: the chance that a cycle change's incidents are all prevented (the points are still spent).
    bricBroc: { preventChance: 0.15 },
    foodRetailer: { room: "NEXUS_ROOM", items: ["output_tube", "input_tube", "input_tube"] },
    quantumSensors: { scanChanceBonus: 0.3, extraSectors: 1 },
    chipsetAcceleration: { scanApDiscount: 1 },
    radarTransVoid: { apDiscount: 1 },
    patrolShipLauncher: { takeoffApDiscount: 1 },
    patrolShipExtraAmmo: { extraCharges: 6 },
    patrolShipBlasterGun: { extraDamage: 1 },
    turretExtraFirerate: { rechargeMultiplier: 2 },
    neronTargetingAssist: { accuracyFactor: 1.25 },
    armourCorridor: { damageReduction: 1 },
    fissionCoffeeRoaster: { cycles: [1, 5] },
    jukebox: { room: "REFECTORY" },
    nerox: { room: "STORAGE_A_1", cost: { ap: 0 }, buildsWeights: { ...START_BLUEPRINT_WEIGHTS } },
    dynarcade: { room: "SPACESHIP_BAY_AA", cost: { ap: 1 }, successChance: 0.33, failureMultiplier: 1.5, morale: 2, injuryChance: 0.33 },
    extraHydropots: { room: "HYDROPONIC_CENTER", count: 3 },
    heatLamp: { extraFruitChance: 0.5 },
    hydroponicIncubator: { growthMultiplier: 2 },
    neronParticipation: { percent: 5 },
    autoWatering: { extinguishChance: 0.25 },
    trailReducer: { followMultiplier: 0.5 },
    extraDrone: { room: "NEXUS_ROOM", count: 1 },
    oxyMore: { saveChance: 0.2 },
    floorHeating: { injuryFactor: 0.5 },
    thalasso: { chance: 0.25, hp: 1, morale: 1, mp: 2 },
    dismantling: { room: "MOTOR_ROOM", count: 8 },
    trashLoad: {
      rooms: ["STORAGE_FRONT", "STORAGE_A_0", "STORAGE_A_1", "STORAGE_B_0", "STORAGE_B_1"],
      weaponBlueprints: ["MISSILE_LAUNCHER", "SNIPER_RIFFLE", "MACHINE_GUN"],
      misc: ["knife", "soap", TREE_POT_ITEM, "protection_gloves"],
    },
  },
  // Owner, 2026-10-21: repairing PILGRED uses the original's numbers (DIG_RATE 6, PILGRED_MOD 2, DIG_BOOST 4, -2 per repeat),
  // 2 AP, 25% dirty; the Physicist gains 1 PILGRED point a day and holds 2.
  pilgred: { cost: { ap: 2 }, dirtyChance: 0.25, injuryChance: 0.05, progress: { rate: 6, mod: 2, skillBoost: 4, relayPenalty: 2 }, stageMarks: [50, 75, 90, 99, 100], lockCycles: 1, capPoints: 2, pointsPerDay: 1, returnCost: { ap: 2 }, edenCost: { ap: 2 }, coffeeCycles: [1, 3, 5, 7] },
} satisfies Partial<GameConfig>;
