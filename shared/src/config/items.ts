import type { GameConfig } from "../types.ts";

/** Items' own numbers: what using, wearing or carrying each one does. Part of `DEFAULT_CONFIG` (config.ts). */
export const ITEMS_CONFIG = {
  // Owner, 2026-11-07 (#397): a bandage heals yourself or a living person in your room 2 HP for 1 AP, and is used up.
  bandage: { cost: { ap: 1 }, effect: { hp: 2 }, dirtyChance: 0.05 },
  // Owner, 2026-11-20: the Spore Sucker (actions/remove_spore.ts): 1 AP, 3 damage, 25% dirty.
  sporeSucker: { cost: { ap: 1 }, effect: { damage: 3 }, dirtyChance: 0.25 },
  alienOil: { ultraheal: { cost: { ap: 0 }, dirtyChance: 1 }, fuel: 5 },
  // Lunchbox (owner, 2026-11-21; eMush): opening it is free and gives 1 standard ration, 3 charges, gone when empty.
  lunchbox: { cost: { ap: 0 }, charges: 3 },
  lockbox: { cost: { ap: 0 }, capacity: 4 },
  // Owner, 2026-10-24 (patrol plan, answer 6): 1 AP to open, 25% each.
  spaceCapsule: { cost: { ap: 1 }, dirtyChance: 0, injuryChance: 0.01, contents: ["metal_scraps", "plastic_scraps", "oxy_capsule", "fuel_capsule"] },
  // Owner, 2026-11-17 (eMush, eMushpedia): Plastenite Armor absorbs 1 combat damage; not crits, accidents or self-damage.
  plasteniteArmor: { absorb: 1 },
  nccLens: { spaceAccuracyFactor: 1.1, crewAccuracyFactor: 1.33 },
  sniperHelmet: { spaceAccuracyFactor: 1.1, crewAccuracyFactor: 1.33 },
  // Owner, 2026-12-05: +1 MP per carried boulder per conversion, on even cycles of the day; stacks with everything.
  rollingBoulder: { extraMpPerConversion: 1 },
  // Owner, 2026-11-17: Antigrav Scooter adds 2 MP per AP-to-MP conversion (doesn't stack with Sprinter or itself); 8 charges, 1 spent per conversion, +1 per cycle.
  scooter: { extraMpPerConversion: 2, charges: { start: 8, max: 8, perCycle: 1 } },
  invertebrateShell: { turretDamageFactor: 2 },
  liquidMap: { room: "COMMAND_CENTER", sectors: [1, 2] },
  circuitJelly: { room: "NEXUS_ROOM", researchBonus: 3 },
  oscilloscope: { repairFactor: 2 },
} satisfies Partial<GameConfig>;
