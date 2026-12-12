import type { GameConfig } from "../types.ts";

/** Plants, fruits and grafting. Part of `DEFAULT_CONFIG` (config.ts). */
export const BOTANY_CONFIG = {
  // Owner, 2026-10-22 (docs/scratchpad/archive/botany-plan.md, Pass 1); updated 2026-12-09 (#677): water 1 AP, treat 1, sow 2,
  // the original's 15% dirt. Bananas take 36 cycles (the original's genTreeList). Plants fall sick only from the plant disease
  // incident. +1 oxygen per producing plant in the Hydroponic Garden per day. The Botanist gains 2 garden points a day, holds 4,
  // spent on a botany action on any plant.
  botany: {
    water: { cost: { ap: 1 } },
    treat: { cost: { ap: 1 }, injuryChance: 0.01 },
    sow: { cost: { ap: 2 } },
    dirtyChance: 0.15,
    growCycles: { fruit_banana: 36 },
    // Owner, 2026-11-14 (#437, docs/rules/rules-design.md): alien fruit traits rolled per ship in [3, 6] budget.
    fruits: {
      valueRange: [3, 6],
      maxAttempts: 1000,
      growCyclesPerPoint: 4,
      ap: [
        { ap: 1, value: 2 },
        { ap: 2, value: 5 },
      ],
      morale: [
        { morale: 1, value: 1 },
        { morale: 2, value: 2 },
        { morale: 3, value: 3 },
        { morale: -2, value: -2 },
      ],
      hp: [
        { hp: 1, value: 1 },
        { hp: 2, value: 2 },
      ],
      maxSpecials: 3,
      buffs: {
        treat_disease: { value: 2, cycles: 4 },
        energize: { value: 1, cycles: 2, extraMpPerConversion: 2 },
        resistance: { value: 2, cycles: 2 },
        perception: { value: 2, cycles: 2, factor: 1.1 },
      },
      maxDiseases: 3,
      diseaseOdds: [30, 80],
      diseaseValueDivisor: 0.55,
      diseaseDelay: [2, 16],
      // Cold is never in the pool; rollFruits filters to diseases present in `config.diseases.allDiseases`.
      diseases: {
        extreme_tinnitus_disease: 2,
        fungal_infection_disease: 2,
        skin_inflammation_disease: 2,
        space_rabies_disease: 3,
        gastroenteritis_disease: 3,
        smallpox_disease: 1,
        black_bite_disease: 2,
        rejuvenation_disease: 1,
        acid_reflux_disease: 1,
        mush_allergy_disease: 3,
        tapeworm_disease: 2,
      },
    },
    // Owner, 2026-11-21 (#438): Graft costs 2 AP (or a garden point in the garden). Each hybrid takes each AP, morale
    // and HP slot from a parent at random, keeps each parent buff and disease at 50% (up to 3 each), and is re-rolled
    // until worth 4–9; 4 cycles per point of grow time, capped at 32.
    graft: { cost: { ap: 2 }, dirtyChance: 0.3, valueRange: [4, 9], maxGrowCycles: 32, keepChance: 0.5, maxBuffs: 3, maxDiseases: 3, maxAttempts: 1000 },
    oxygenPerPlant: 1,
    // Owner, 2026-12-01 (eMush's 4-charge plant_diseased): sickened at cycle change N, an untreated plant dies at N + 4.
    diseaseDeathCycles: 4,
    gardenRoom: "HYDROPONIC_CENTER",
    pointsPerDay: 2,
    capPoints: 4,
  },
} satisfies Partial<GameConfig>;
