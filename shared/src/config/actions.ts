import type { GameConfig } from "../types.ts";

/** Crew actions not covered by a more specific file: care, food, equipment use, sabotage, repairs and firefighting. Part of `DEFAULT_CONFIG` (config.ts). */
export const ACTIONS_CONFIG = {
  // Confirmed 2026-10-14: bonding, DTT, and STT cost 1 AP each; DTT and STT give each of the two 2 morale.
  // Owner, 2026-11-21: DTT has an independent 8% pregnancy chance per non-pregnant partner (all characters, human or Mush),
  // +1 extra spore if a Mush causes pregnancy in a human, and -2 morale to all living crew if a pregnant crewmember dies.
  bond: { cost: { ap: 1 } },
  // Owner, 2026-12-16: Flirt is free; it needs a bond both ways, and DTT needs a flirt both ways (STT still only a bond).
  flirt: { cost: { ap: 0 } },
  share: { cost: { ap: 1 }, effect: { morale: 2 }, pregnancy: { chance: 0.08, deathMoraleLoss: 2, mushExtraSpore: 1 } },
  // Owner, 2026-11-04: the pneumatic tube is free to use.
  tubeTransfer: { cost: { ap: 0 } },
  // Confirmed 2026-10-15: healing needs a medikit in your inventory; 2 AP on someone else, 3 on yourself, restores 3 HP.
  // Owner, 2026-12-01: healing yourself is Self-heal (apSelf), private, on the carried medikit.
  // Anyone can heal in the sick bay without a medikit; the medic skill adds 2 HP, the nurse 2 care points a day.
  heal: {
    cost: { apOther: 2, apSelf: 3 },
    effect: { hp: 3, medicBonusHp: 2, ointmentBonusHp: 1, nursePointsPerDay: 2, mycologistSpores: 1 },
    capPoints: 4, // Owner, 2026-12-13: care points cap at twice the daily grant, like the other skill points.
    rooms: ["SICK_BAY"],
    dirtyChance: 0.05,
  },
  // Owner, 2026-11-17: surgery removes one injury. In the Sick Bay with a working Surgery Pod, or as a medic holding a medikit;
  // 2 AP on someone else, 4 on yourself, or one care point. 50% (x1.5 medic, x1.25 nurse); a failure gives the patient sepsis.
  surgery: { cost: { apOther: 2, apSelf: 4 }, successChance: 0.5, medicFactor: 1.5, nurseFactor: 1.25, dirtyChance: 0.25, selfDirtyChance: 1 },
  // Owner, 2026-10-25 (wiki): hiding an item and searching the room each cost 1 AP.
  hide: { cost: { ap: 1 } },
  search: { cost: { ap: 1 } },
  hack: { cost: { ap: 2 }, successChance: 0.25, computerFactor: 2 },
  // Owner, 2026-11-01 (eMushpedia "Création du Mycoscan"): checking your spore level on the MycoScan is free, once a day.
  drugDispenser: { cost: { ap: 0 }, resetCycles: [1, 5] },
  queryPheromodem: { cost: { ap: 4 } },
  checkSpores: { cost: { ap: 0 } },
  jukebox: { cost: { ap: 0 }, morale: 3, checkInjuryChance: 0.01 },
  // Owner, 2026-11-01 (eMushpedia "Métalo"): the Scrapper's Snoop, free, once a day per storage room. What it finds
  // (owner, 2026-11-01, eMushpedia "Recycleur" weights): metal scraps 4, plastic scraps 3, a standard (uncooked)
  // ration 1, a fuel capsule 1, an oxygen capsule 1. Owner, 2026-11-01: 50% to get dirty (eMushpedia "Saleté") and a 10%
  // chance of the 2 HP random injury.
  snoop: {
    cost: { ap: 0 },
    dirtyChance: 0.5,
    injuryChance: 0.1,
    rooms: ["STORAGE_FRONT", "STORAGE_A_0", "STORAGE_A_1", "STORAGE_B_0", "STORAGE_B_1"],
    items: { metal_scraps: 4, plastic_scraps: 3, uncooked_ration: 1, fuel_capsule: 1, oxy_capsule: 1 },
  },
  // Owner, 2026-10-25 (wiki): vaccinating with the anti-Mush serum costs 1 AP; 2026-11-23 (#489): 2-cycle coma.
  vaccine: { cost: { ap: 1 }, comaCycles: 2 },
  // Confirmed 2026-10-16: cooking an uncooked ration costs 1 AP, only in the refectory.
  // Owner, 2026-11-14: Cook points cap at 8.
  cook: { cost: { ap: 1 }, rooms: ["REFECTORY"], dirtyChance: 0.25, injuryChance: 0.02, capPoints: 8, pointsPerDay: 4 },
  // Owner, 2026-10-19: express cook is free, anywhere you can reach a microwave, and spends one of its 4 charges;
  // it regains one each day. Consequences for using it come later.
  expressCook: { cost: { ap: 0 }, charges: { start: 4, max: 4, perDay: 1 }, dirtyChance: 0.05 },
  // Owner, 2026-11-18: hyperfreezing a cooked ration or alien steak costs 1 AP (or 0 AP + 1 Cook point), anywhere you can reach a working freezer.
  hyperfreeze: { cost: { ap: 1 } },
  // Decided 2026-10-16: building from a blueprint costs 3 AP, anywhere, no failure chance.
  // Owner, 2026-10-21: reading a skill book costs 2 AP (the original's LEARN_BOOK cost).
  readBook: { cost: { ap: 2 } },
  build: { cost: { ap: 3 }, dirtyChance: 0.25, injuryChance: 0.05 },
  // Decided 2026-10-16 (#28): jettisoning a carried corpse is free, in one of the four bays.
  jettison: { cost: { ap: 0 }, rooms: ["SPACESHIP_BAY_A", "SPACESHIP_BAY_AA", "SPACESHIP_BAY_B", "ICARUS"], dirtyChance: 0.25, injuryChance: 0.02 },
  // Decided 2026-10-18 (owner, #35): installing a carried camera costs 2 AP, no tools, one camera per room, anyone can do it, no failure chance.
  install: { cost: { ap: 2 }, dirtyChance: 0.1, injuryChance: 0.05 },
  // Decided 2026-10-18 (owner, #36): uninstalling costs 1 AP, anyone can do it, no failure chance. Dismantling an installed camera uses `dismantle`.
  uninstall: { cost: { ap: 1 }, dirtyChance: 0.05, injuryChance: 0.05 },
  consume: { dirtyChance: 0.15 },
  // Owner, 2026-11-18, from eMush: unstable food is harmless, hazardous makes you sick half the time, decomposing 90%; always Food Poisoning.
  spoilage: { sickChance: { unstable: 0, hazardous: 0.5, decomposing: 0.9 }, disease: "food_poisoning_disease" },
  // Owner, 2026-11-11: Drug Dispenser options: 1, +1 with Nurse, +2 with Biologist or Skilful (no stacking between those two).
  drugOptions: { base: 1, nurse: 1, biologist: 2 },
  dispense: { dirtyChance: 0.05, coffeeCycles: [1] },
  // Owner, 2026-10-23, the wiki: fuel moves by hand, tank to chamber, 0 AP each. The 25% dirt chance is a placeholder (the wiki says only "dirty-prone").
  // Owner, 2026-10-24: oxygen capsules move by hand like fuel, with the same numbers.
  oxygenCapsule: { cost: { ap: 0 }, injuryChance: 0.01 },
  fuel: { cost: { ap: 0 }, dirtyChance: 0.15, injuryChance: 0.01 },
  holoTv: { cost: { ap: 2 }, morale: 3 },
  accommodate: { cost: { ap: 0 }, offerMs: 5 * 60_000 },
  // Confirmed 2026-10-17: lying down in a bed is free (the +1 AP per cycle is the lying_down modifier).
  lieDown: { cost: { ap: 0 } },
  report: { cost: { ap: 0 } },
  // Owner, 2026-11-06: guarding costs 1 AP; stopping is free.
  guard: { cost: { ap: 1 } },
  // Confirmed 2026-10-14: showering costs 2 AP, 1 less with soap in your inventory; a Mush takes 4 damage.
  shower: { cost: { ap: 2, soapDiscountAp: 1, waterResistantAp: 1 }, effect: { mushDamage: 4 }, injuryChance: 0.02 },
  transfer: { injuryChance: 0.01 },
  // Confirmed 2026-10-13: dismantle cost and default odds; a type's own odds are `ItemType.dismantle.chance` (knife and blaster 50%, owner 2026-10-22).
  dismantle: { cost: { ap: 3 }, successChance: 0.12, dirtyChance: 0.25, injuryChance: 0.05 },
  hullRepair: { cost: { ap: 1 }, chance: 0.25, dirtyChance: 0.25, injuryChance: 0.05, amount: 5 },
  // Owner, 2026-11-24: the Pyromaniac's secret action (actions/ignite.ts; reverted from 3 AP to 4 AP).
  ignite: { cost: { ap: 4 } },
  // Owner, 2026-11-07: the Mush sabotage action (actions/sabotage.ts).
  sabotage: { cost: { ap: 1 }, defaultChance: 0.12, sapperFactor: 3, dirtyChance: 0.25 },
  // Owner, 2026-11-14 (#330): Doorman's door sabotage (actions/sabotage_door.ts): first use each day is free, later ones cost 2 AP.
  doorman: { cost: { ap: 2 }, dirtyChance: 0.25 },
  // Owner, 2026-11-07: Green Jelly (actions/green_jelly.ts) breaks its target after 1 to `maxCycles` cycle changes.
  greenJelly: { cost: { ap: 1 }, maxCycles: 4 },
  // Owner, 2026-11-07: Reinforce (actions/reinforce.ts): 1 AP, 35%, one scrap for 10 (metal) or 5 (plastic) shielding, at most 50; at 25 or more it can't be sabotaged or dismantled.
  reinforce: { cost: { ap: 1 }, chance: 0.35, max: 50, fortifiedAt: 25, gain: { metal_scraps: 10, plastic_scraps: 5 }, dirtyChance: 0.5, injuryChance: 0.2 },
  // Owner, 2026-11-01 (eMushpedia "Pompier"): a Firefighter's extinguisher never fails; their manual try starts at 50%, x1.25 per
  // miss in a row, and every Firefighter try, manual or not, has a 50% chance of the 2 HP random injury.
  extinguish: { cost: { ap: 1 }, chance: 0.5, dirtyChance: 0.15, injuryChance: 0.01, manual: { chance: 0.5, failureMultiplier: 1.25, dirtyChance: 0.25, injuryChance: 0.5 } },
  // Owner, 2026-10-25/11-01: equipment with a repair chance on its eMushpedia page breaks; the rest never does.
  repair: {
    cost: { ap: 1 },
    dirtyChance: 0.25,
    injuryChance: 0.05,
    chance: {
      DOOR: 0.25,
      CAMERA: 0.25, OXYGEN_TANK: 0.25, FUEL_TANK: 0.25, SHOWER: 0.25,
      ASTRO_MODULE: 0.12, PILOT_MODULE: 0.12, BEAT_BOX: 0.12, SOFA: 0.12, MYCOSCAN: 0.12, COMBUSTION_CHAMBER_ACCESS: 0.12,
      PLANET_SCANNER: 0.12, PLANT_CONTROLLER: 0.12, STELLAR_ANTENNA: 0.12, SUPER_CALC: 0.12, KITCHEN: 0.12, COFFEE_DISPENSER: 0.12, TURRET_COMMAND: 0.12,
      COM_CENTER: 0.06, RESEARCH_LAB: 0.06, GRAVITY_SIMULATOR: 0.06, EMERGENCY_REACTOR: 0.06, ROTATIONAL_REACTOR: 0.06, NERON_CORE: 0.06, PLASMA_SHIELD: 0.06,
      NERON_BIOS_TERM: 0.03,
    },
    wrenchFactor: 1.5,
    engineerFactor: 2,
    oxygenLeak: 1,
  },
} satisfies Partial<GameConfig>;
