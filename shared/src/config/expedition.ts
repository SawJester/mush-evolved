import { ALIEN_FRUIT_ITEMS } from "../itemIds.ts";
import { ICARUS_CRAFT } from "../patrol.ts";
import type { GameConfig, ExpeditionEventKind, ExpeditionEventRule } from "../types.ts";

/** One line of an expedition sector's table: its kind, weight and amount (oxygen, fuel, fruits or rations). */
const ev = (kind: Exclude<ExpeditionEventKind, "fight">, weight: number, amount?: number): ExpeditionEventRule => ({ kind, weight, ...(amount !== undefined && { amount }) });
/** A fight line: the creature, from `expedition.creatures`. */
const fight = (creature: string, weight: number): ExpeditionEventRule => ({ kind: "fight", weight, creature });
/** A negative line: the only kind a Traitor's sabotaged expedition draws (owner, 2026-11-08, #358, eMushpedia's `Évènements`). */
const bad = (rule: ExpeditionEventRule): ExpeditionEventRule => ({ ...rule, negative: true });
/** Expeditions: sectors, events and creatures. Part of `DEFAULT_CONFIG` (config.ts). */
export const EXPEDITION_CONFIG = {
  // Owner, 2026-10-31 (docs/plans/archive/expedition.md): phase 1. Event weights 4/3/2/1 as on the wiki. Phase 2 (2026-11-07,
  // #356): one step every 10 real minutes, the Icarus a room while away, 10% dirt on return (placeholder).
  expedition: {
    cost: { ap: 4 },
    room: "ICARUS",
    craft: ICARUS_CRAFT,
    stepMs: 10 * 60 * 1000,
    dirtyChance: 0.1,
    injuryChance: 0.02,
    maxCrew: 4,
    // Phase 5 (owner, 2026-11-09, #359): the hold extension holds 6; a patrol ship lands for 2 AP and explores half as far.
    largerBayCrew: 6,
    patrol: { cost: { ap: 2 }, sectorDivisor: 2, injuryChance: 0.05 },
    sectors: 9,
    deadKeepItems: true,
    fatigue: 2,
    accident: [3, 5],
    catastrophe: [3, 5],
    lostMoralePerCycle: 2,
    survivalReduction: 1,
    botanistBonus: 1,
    newSectorTags: ["WRECK", "RUINS", "HYDROCARBON", "CRISTAL_FIELD"],
    diplomacyTags: ["WRECK", "RUINS", "INSECT", "RUMINANT", "PREDATOR", "MANKAROG", "CRISTAL_FIELD"],
    loot: {
      harvest: [...ALIEN_FRUIT_ITEMS],
      provision: "alien_steak",
      starmap: "super_map",
      // Phases 3 and 4 (owner, 2026-11-08, #357): one picked uniformly, the original's 9. Only their names and icons so far.
      artifacts: ["magellan_liquid_map", "rolling_boulder", "alien_oil", "water_stick", "computer_jelly", "alien_holographic_tv", "insectoid_shell", "alien_can_opener", "super_map"],
    },
    // Phases 3 and 4 (owner, 2026-11-08, #357): +1 steak per living Survival holder on Provision; 50% a spore per human in a Mush trap.
    survivalProvision: 1,
    mushTrapChance: 0.5,
    // Owner, 2026-11-21: after a lost fight, each member still with the crew has 5% to catch one of `diseases.expeditionCombatDiseases`.
    combatDiseaseChance: 0.05,
    // The original's monsters (`monster.json`); loot is the owner's choice (2026-11-08). The Wreck's creature has a random strength.
    creatures: {
      CHAB_CHAB: { strength: [8], loot: { provision: 2 } },
      BEETLETHUG: { strength: [10], loot: { provision: 1 } },
      SKINNER: { strength: [12], loot: { provision: 2 } },
      CORTIC: { strength: [12], loot: { artifact: 1 } },
      ZOMBI: { strength: [15], loot: { artifact: 1 } },
      MINDBENDER: { strength: [18], loot: { starmap: 1 } },
      WRECK: { strength: [8, 10, 12, 15, 18, 32], loot: { artifact: 1 } },
      MANKAROG: { strength: [32], loot: { provision: 4, artifact: 1 } },
    },
    // Phases 1, 3 and 4 (owner, 2026-10-31 and 2026-11-08): the original's 4 events per tag, weighted 4/3/2/1.
    events: {
      LANDING: [ev("nothing", 4), bad(ev("fatigue", 3)), bad(ev("accident", 2)), bad(ev("catastrophe", 1))],
      OXYGEN: [ev("oxygen", 4, 24), ev("oxygen", 3, 16), bad(ev("oxygen", 2, 8)), bad(ev("nothing", 1))],
      HYDROCARBON: [bad(ev("fuel", 4, 3)), ev("fuel", 3, 4), ev("fuel", 2, 5), ev("fuel", 1, 6)],
      FRUIT_TREES: [ev("harvest", 4, 3), ev("harvest", 3, 1), ev("nothing", 3)],
      HOT: [bad(ev("fatigue", 4)), ev("nothing", 3), ev("harvest", 2, 2), bad(ev("accident", 1))],
      FOREST: [ev("harvest", 4, 2), ev("again", 3), bad(ev("disease", 2)), bad(ev("lost", 1))],
      MOUNTAIN: [bad(ev("accident", 4)), ev("fuel", 3, 1), bad(ev("fatigue", 2)), ev("harvest", 1, 1)],
      SWAMP: [bad(ev("disease", 4)), ev("harvest", 3, 2), bad(ev("fatigue", 2)), ev("nothing", 1)],
      DESERT: [ev("again", 4), bad(ev("fatigue", 3)), ev("nothing", 2), ev("nothing", 1)],
      OCEAN: [ev("nothing", 4), ev("provision", 3, 3), ev("nothing", 2), bad(ev("lost", 1))],
      CAVE: [ev("fuel", 4, 2), bad(ev("accident", 3)), ev("again", 2), ev("artifact", 1)],
      RUMINANT: [ev("provision", 4, 4), ev("provision", 3, 2), bad(ev("accident", 2)), bad(fight("CHAB_CHAB", 1))],
      PREDATOR: [bad(fight("SKINNER", 4)), bad(ev("accident", 3)), ev("nothing", 2), ev("provision", 1, 3)],
      INTELLIGENT: [bad(fight("CORTIC", 4)), ev("provision", 3, 2), ev("artifact", 2), bad(ev("lostItem", 1))],
      INSECT: [bad(ev("accident", 4)), bad(ev("disease", 3)), ev("provision", 2, 1), bad(fight("BEETLETHUG", 1))],
      MANKAROG: [bad(ev("kill", 4)), bad(fight("MANKAROG", 3)), ev("back", 2), ev("artifact", 1)],
      COLD: [ev("nothing", 4), bad(ev("fatigue", 3)), bad(ev("lost", 2)), bad(ev("accident", 1))],
      STRONG_WIND: [ev("nothing", 4), bad(ev("fatigue", 3)), ev("nothing", 2), bad(ev("lostItem", 1))],
      SISMIC_ACTIVITY: [ev("nothing", 4), ev("back", 3), bad(ev("accident", 2)), bad(ev("kill", 1))],
      VOLCANIC_ACTIVITY: [ev("nothing", 4), ev("nothing", 3), ev("back", 2), bad(ev("killAll", 1))],
      // A fight in the Ruins isn't negative (eMushpedia's `Évènements`).
      RUINS: [ev("artifact", 4), ev("nothing", 3), fight("ZOMBI", 2), bad(ev("accident", 1))],
      WRECK: [ev("artifact", 4), ev("fuel", 3, 3), ev("nothing", 2), bad(fight("WRECK", 1))],
      // Sabotaged, a Crystal field is always a Mush trap (owner, 2026-11-08), so only the trap is marked.
      CRISTAL_FIELD: [bad(ev("mushTrap", 4)), ev("starmap", 3), fight("MINDBENDER", 2), ev("lost", 1)],
      // Slice B (owner, 2026-11-08): added to a planet when someone gets lost there.
      LOST: [ev("found", 4), ev("found", 3), ev("again", 2), bad(ev("foundDead", 1))],
    },
    // Gear (owner, 2026-11-08, #357, eMushpedia): one working copy carried by a member who explores is enough; copies
    // don't stack and nothing is used up. A planet with no Oxygen sector needs a spacesuit to explore.
    gear: {
      spacesuit: "space_suit",
      compass: "quad_compass",
      rope: { item: "rope", tags: ["CAVE", "MOUNTAIN", "SISMIC_ACTIVITY"] },
      drill: { item: "drill", fuelFactor: 2 },
      finders: [
        { item: "echo_sounder", tags: ["HYDROCARBON"], factor: 5 },
        { item: "thermosensor", tags: ["INSECT", "MANKAROG", "LOST", "PREDATOR", "RUMINANT", "INTELLIGENT"], factor: 5 },
      ],
      babel: { item: "trad_module", tag: "INTELLIGENT", artifactFactor: 2 },
      whiteFlag: { item: "white_flag", tag: "INTELLIGENT" },
    },
    // Skills (owner, 2026-11-08, #358): Shooter +1 each with a working gun; Sprinter +1 sector each; with the Centauri
    // base contacted, +1 per working blaster; U-turn 2 AP.
    shooterBonus: 1,
    sprinterSectors: 1,
    centauri: { item: "blaster", bonus: 1 },
    uTurn: { cost: { ap: 2 } },
    // Owner, 2026-12-07: the Rebel skill's Divert.
    divert: { cost: { ap: 2 } },
  },
} satisfies Partial<GameConfig>;
