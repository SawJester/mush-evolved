// What the wiki's disease pages show (#678): one page per disease, disorder and injury, with the facts fixed for every
// game read from the config and the rules' own tables, so nothing on those pages is typed by hand. Pure: no state, no RNG.

import { SEPSIS_DISEASE } from "./actions/surgery.ts";
import { INJURY_CANCELS, INJURY_UPGRADES } from "./diseases.ts";
import { eligibleFruitDiseases } from "./fruits.ts";
import { ALL_DISEASES, ALL_DISORDERS, ALL_INJURIES } from "./diseaseIds.ts";
import type { ItemTypeId } from "./itemIds.ts";
import type { GameConfig } from "./types.ts";
import type { DeepReadonly, WeaponStats } from "./types/config.ts";
import { wikiItemTypes } from "./wikiCatalog.ts";

export type WikiDiseaseKind = "disease" | "disorder" | "injury";

/** Every page of the section, diseases first, then disorders, then injuries, each in the config's order. */
export const WIKI_DISEASE_IDS: readonly string[] = [...ALL_DISEASES, ...ALL_DISORDERS, ...ALL_INJURIES];

/**
 * Where a disease or injury can come from, other than a weapon: the config's pools (the Disease incident, an
 * expedition's Disease event, a lost expedition fight, Bacteriophilia's Give a disease, the alien fruits' disease pool),
 * a failed Surgery and eating spoiled food. Not every source in the rules is listed (a few come from one disease's or
 * injury's own effect), so a page never says this list is complete.
 */
export type WikiDiseaseSource = "incident" | "expedition_event" | "expedition_fight" | "bacteriophilia" | "alien_fruit" | "failed_surgery" | "spoiled_food";

export interface WikiDiseaseFacts {
  id: string;
  kind: WikiDiseaseKind;
  /** How many cycles it lasts, rolled when caught; absent when it doesn't wear off (most injuries, every disorder). */
  duration?: { min: number; max: number };
  /**
   * How a disease passes to others (`DiseaseStats` in config.ts); absent when it doesn't. `touch`: always, on Do the thing
   * or Spend time together; `encounter`: the chance when a carrier and someone else meet as one enters the other's room;
   * `cycle`: the chance at each cycle change for each other person in the carrier's room.
   */
  spread?: { touch: boolean; encounter?: number; cycle?: number };
  /** Cycles during which a disease that wore off can't be caught again (`diseases.cureImmunityCycles`). */
  immunityCycles?: number;
  /** A disorder can be gained only while sanity is below this (`sanity.disorderThresholds`). */
  sanityBelow?: number;
  sources: WikiDiseaseSource[];
  /** Weapons with a page whose hit or miss outcomes can give it, directly or as a random injury from the weapon's pool. */
  weapons: ItemTypeId[];
  /** Getting the injury again gives this one instead (`INJURY_UPGRADES`). */
  upgradesTo?: string;
  /** Injuries that turn into this one when got again. */
  upgradedFrom: string[];
  /** Injuries this one removes when got (`INJURY_CANCELS`). */
  cancels: string[];
  /** Injuries that remove this one when got. */
  cancelledBy: string[];
}

export function wikiDiseaseKind(config: Readonly<GameConfig>, id: string): WikiDiseaseKind {
  if (config.diseases.allDisorders.includes(id)) return "disorder";
  if (config.diseases.allInjuries.includes(id)) return "injury";
  return "disease";
}

/** The ids a weapon's "random injury" draws from: its pool's, else the combat pool (attack.ts, `injuryPoolFor`). */
function weaponInjuryPool(config: Readonly<GameConfig>, weapon: DeepReadonly<WeaponStats>): readonly string[] {
  return weapon.injuryPool ? config.diseases[`${weapon.injuryPool}Injuries` as const] : config.diseases.combatInjuries;
}

function weaponsGiving(config: Readonly<GameConfig>, id: string): ItemTypeId[] {
  const withPage = new Set<string>(wikiItemTypes());
  return (Object.entries(config.weapons.types) as [ItemTypeId, DeepReadonly<WeaponStats>][])
    .filter(([type, weapon]) => {
      if (!withPage.has(type)) return false;
      const pool = weaponInjuryPool(config, weapon);
      return [...weapon.hitOutcomes, ...weapon.missOutcomes].some((o) =>
        (o.effects?.injuries ?? []).some((inj) => inj.chance > 0 && (inj.injury === id || (inj.injury === "random" && pool.includes(id)))),
      );
    })
    .map(([type]) => type);
}

function sourcesOf(config: Readonly<GameConfig>, id: string): WikiDiseaseSource[] {
  const d = config.diseases;
  const checks: [WikiDiseaseSource, boolean][] = [
    ["incident", d.incidentDiseases.includes(id)],
    ["expedition_event", d.expeditionDiseases.includes(id)],
    ["expedition_fight", d.expeditionCombatDiseases.includes(id)],
    ["bacteriophilia", d.mushSkillDiseases.includes(id)],
    ["alien_fruit", eligibleFruitDiseases(config).some(([f]) => f === id)],
    ["failed_surgery", id === SEPSIS_DISEASE],
    ["spoiled_food", id === config.spoilage.disease],
  ];
  return checks.filter(([, yes]) => yes).map(([source]) => source);
}

export function wikiDiseaseFacts(config: Readonly<GameConfig>, id: string): WikiDiseaseFacts {
  const kind = wikiDiseaseKind(config, id);
  const stats = config.diseases.allDiseaseStats.find((s) => s.label === id);
  const facts: WikiDiseaseFacts = {
    id,
    kind,
    sources: kind === "disorder" ? [] : sourcesOf(config, id),
    weapons: kind === "injury" ? weaponsGiving(config, id) : [],
    upgradedFrom: Object.keys(INJURY_UPGRADES).filter((k) => INJURY_UPGRADES[k] === id),
    cancels: [...(INJURY_CANCELS[id] ?? [])],
    cancelledBy: Object.keys(INJURY_CANCELS).filter((k) => INJURY_CANCELS[k]!.includes(id)),
  };
  if (INJURY_UPGRADES[id]) facts.upgradesTo = INJURY_UPGRADES[id];
  if (kind === "disease") {
    // A disease always times out; catchDisease rolls 1 to 2 cycles when its stats give none.
    facts.duration = { min: stats?.durationMin || 1, max: stats?.durationMax || 2 };
    facts.immunityCycles = config.diseases.cureImmunityCycles;
    const touch = stats?.spreadByDTT === true;
    if (touch || stats?.roomSpread != null || stats?.cycleSpread != null) {
      facts.spread = { touch, ...(stats?.roomSpread != null ? { encounter: stats.roomSpread } : {}), ...(stats?.cycleSpread != null ? { cycle: stats.cycleSpread } : {}) };
    }
  } else if (kind === "injury" && stats?.durationMin !== undefined) {
    facts.duration = { min: stats.durationMin, max: stats.durationMax ?? stats.durationMin };
  } else if (kind === "disorder") {
    const threshold = (config.sanity.disorderThresholds as Partial<Record<string, number>>)[id];
    if (threshold !== undefined) facts.sanityBelow = threshold;
  }
  return facts;
}
