import type { GameConfig } from "../types.ts";

/** Incidents, fire, and what broken equipment costs the crew. Part of `DEFAULT_CONFIG` (config.ts). */
export const INCIDENTS_CONFIG = {
  // Owner, 2026-11-08: while the Stellar antenna is broken, contacting Sol, decoding a rebel base, contacting Xyloph and updating NERON cost this much more AP.
  antenna: { brokenApSurcharge: 1 },
  // Owner, 2026-11-08: while any Gravity Simulator is broken, every crew member gains this much less MP at each cycle change and from each AP-to-MP conversion.
  gravitySimulator: { brokenMpPenalty: 1 },
  // Owner, 2026-10-25 (#184), eMushpedia "Embûches": budget, roll and catalog (cost, weight).
  incidents: {
    budget: { base: [1, 2, 1], tier1: { fromDay: 5, bonus: 1 }, tier2: { fromDay: 10, bonus: 2 } },
    rollPoints: 18,
    catalog: {
      tremor: { cost: 2, weight: 10 },
      stuck_door: { cost: 3, weight: 10 },
      fire: { cost: 4, weight: 6 },
      panic_attack: { cost: 2, weight: 5 },
      oxygen_leak: { cost: 3, weight: 3 },
      electrical_overload: { cost: 8, weight: 3 },
      metal_plate: { cost: 2, weight: 3 },
      fuel_leak: { cost: 3, weight: 3 },
      equipment_breakdown: { cost: 3, weight: 3 },
      disease: { cost: 3, weight: 3 },
      plant_disease: { cost: 4, weight: 3 },
      vermin: { cost: 4, weight: 8 },
    },
    tremor: { damage: [1, 3] },
    panicAttack: { morale: 3 },
    metalPlate: { damage: [4, 6] },
    electricalOverload: { damage: 3 },
    // Owner, 2026-12-01: after it strikes at cycle N, it can next strike at cycle N + 8.
    plantDisease: { cooldownCycles: 8 },
    // Owner, 2026-12-09: after an expedition that resolved a Forest, Swamp or Predators sector comes back, 2 to 4 vermin
    // in the room it came back to. Cost 4, weight 8, and after it strikes at cycle N it can next strike at N + 4.
    vermin: { count: [2, 4], sectors: ["FOREST", "SWAMP", "PREDATOR"], cooldownCycles: 4 },
  },
  // Owner, 2026-10-25: the original's FIRE_* numbers (Gameplay.hx, eMush's DifficultyConfigData.php).
  fire: { spreadChance: 0.3, maxSpreads: 2, breakChance: 0.3, hullChance: 0.2, hullDamage: [2, 4], damage: 2 },
} satisfies Partial<GameConfig>;
