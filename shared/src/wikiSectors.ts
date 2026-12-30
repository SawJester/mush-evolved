// What the wiki's expedition sector pages show (#892): one page per kind of planet sector, with its odds, events and what
// changes them, plus the facts tied to no sector (landing, crew, fights) for the overview. The odds come from the rules'
// own functions (expeditionOdds.ts), and every number from the config. Pure: no state, no RNG.

import { sectorEventOdds, sectorPickWeight, type ExpeditionCrew } from "./expeditionOdds.ts";
import { LANDING } from "./expeditions.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { PLANET_TAG_IDS, PLANET_TAGS, type PlanetTag } from "./planets.ts";
import type { SkillId } from "./skills.ts";
import type { CreatureLoot, ExpeditionEventKind, GameConfig } from "./types.ts";
import type { DeepReadonly, WeaponStats } from "./types/config.ts";
import { wikiItemTypes } from "./wikiCatalog.ts";

/** A fight's odds, for the overview's example. */
export { winChance } from "./expeditions.ts";

type Config = DeepReadonly<GameConfig>;

/** Every sector has a page, the Lost crewmate sector included. */
export const WIKI_SECTORS: readonly PlanetTag[] = PLANET_TAG_IDS;

/** One result a sector can give. Table lines with the same result are one entry. */
export interface WikiSectorEvent {
  kind: ExpeditionEventKind;
  /** Oxygen, fuel, fruits or steaks found. */
  amount?: number;
  /** A Fight's opponent. */
  creature?: string;
  /** Its chance, 0 to 1. 0 when only a sabotaged sector, or a crew with some gear or skill, gives it. */
  chance: number;
  /** Its chance when a Traitor sabotaged the sector. */
  sabotaged: number;
}

/** Gear or skills that change which events the sector can draw, and the whole table with them. Any one of `items` or `skills` is enough. */
export interface WikiSectorOddsChange {
  items: ItemTypeId[];
  skills: SkillId[];
  /** Every member needs one, not just one of them. */
  everyone: boolean;
  events: WikiSectorEvent[];
}

/**
 * Gear or a skill that changes what an event does, not its odds:
 * - `rope`: its bearer takes no damage from an Accident here.
 * - `drill`: `value` times the fuel.
 * - `harvest`: `value` more fruits. `provision`: `value` more steaks for each holder.
 * - `damage`: `value` less damage to the holder, each time. `killedLast`: picked last by Kill.
 * - `notLost`: its bearer can't get lost. `notTaken`: never the item lost.
 * - `resistDisease`, `resistSpore`: the holder's chance (`value`) to escape a disease or a spore.
 */
export type WikiSectorEffectId = "rope" | "drill" | "harvest" | "provision" | "damage" | "killedLast" | "notLost" | "notTaken" | "resistDisease" | "resistSpore";
export interface WikiSectorEffect {
  id: WikiSectorEffectId;
  items: ItemTypeId[];
  skills: SkillId[];
  value?: number;
}

export interface WikiSectorFacts {
  tag: PlanetTag;
  /** Most of them a planet is generated with; 0 for the Lost crewmate sector, added when someone gets lost. */
  max: number;
  /**
   * How it compares with the average kind of sector (1 is average): for being generated, being revealed by an analysis
   * and being picked by an expedition. The Lost crewmate sector has only the last: it is never generated, and always
   * revealed.
   */
  generated?: number;
  revealed?: number;
  explored: number;
  /** Items that make an expedition more likely to pick it, and how many times. */
  finders: { item: ItemTypeId; factor: number }[];
  events: WikiSectorEvent[];
  oddsChanges: WikiSectorOddsChange[];
  effects: WikiSectorEffect[];
}

const NOBODY: ExpeditionCrew = { carried: new Set(), allHaveCompass: false, tracker: false, diplomat: false };

/** A table's results for a crew, merged, as chances that add up to 1: Nothing when no event is left, as in the rules. */
function eventsOf(config: Config, sector: string, crew: ExpeditionCrew): WikiSectorEvent[] {
  const table = config.expedition.events[sector] ?? [];
  const merged = new Map<string, WikiSectorEvent>();
  const entry = (event: Pick<WikiSectorEvent, "kind" | "amount" | "creature">): WikiSectorEvent => {
    const key = [event.kind, event.amount, event.creature].join(":");
    const found = merged.get(key) ?? { ...event, chance: 0, sabotaged: 0 };
    merged.set(key, found);
    return found;
  };
  for (const [field, sabotaged] of [["chance", false], ["sabotaged", true]] as const) {
    const odds = sectorEventOdds(config.expedition, sector, table, crew, sabotaged).filter((o) => o.weight > 0);
    const total = odds.reduce((sum, o) => sum + o.weight, 0);
    if (total === 0) entry({ kind: "nothing" })[field] = 1;
    for (const { rule, kind, weight } of odds) {
      const same = kind === rule.kind;
      const event = { kind, ...(same && rule.amount !== undefined && { amount: rule.amount }), ...(same && rule.creature !== undefined && { creature: rule.creature }) };
      entry(event)[field] += weight / total;
    }
  }
  return [...merged.values()];
}

function oddsChangesOf(config: Config, tag: PlanetTag, base: readonly WikiSectorEvent[]): WikiSectorOddsChange[] {
  const { compass, whiteFlag, babel } = config.expedition.gear;
  const candidates: { items?: ItemTypeId[]; skills?: SkillId[]; everyone?: boolean; crew: Partial<ExpeditionCrew> }[] = [
    { items: [compass], crew: { carried: new Set([compass]) } },
    { items: [compass], everyone: true, crew: { carried: new Set([compass]), allHaveCompass: true } },
    { items: [whiteFlag.item], crew: { carried: new Set([whiteFlag.item]) } },
    { items: [babel.item], crew: { carried: new Set([babel.item]) } },
    { skills: ["hunt"], crew: { tracker: true } },
    { skills: ["diplomacy", "skilful"], crew: { diplomat: true } },
  ];
  const seen = new Set([JSON.stringify(base)]);
  const changes: WikiSectorOddsChange[] = [];
  for (const { items = [], skills = [], everyone = false, crew } of candidates) {
    const events = eventsOf(config, tag, { ...NOBODY, ...crew });
    const key = JSON.stringify(events);
    // The same table by other means (a white flag, a Diplomat) is one change; the same as one compass adds nothing.
    const same = changes.find((c) => JSON.stringify(c.events) === key);
    if (same) {
      if (!everyone) {
        same.items.push(...items);
        same.skills.push(...skills);
      }
    } else if (!seen.has(key)) changes.push({ items: [...items], skills: [...skills], everyone, events });
  }
  return changes;
}

function effectsOf(config: Config, tag: PlanetTag, events: readonly WikiSectorEvent[]): WikiSectorEffect[] {
  const rules = config.expedition;
  const { gear } = rules;
  const has = (...kinds: ExpeditionEventKind[]) => events.some((e) => kinds.includes(e.kind));
  const all: [boolean, WikiSectorEffect][] = [
    [has("accident") && gear.rope.tags.includes(tag), { id: "rope", items: [gear.rope.item], skills: [] }],
    [has("fuel"), { id: "drill", items: [gear.drill.item], skills: [], value: gear.drill.fuelFactor }],
    [has("harvest"), { id: "harvest", items: [], skills: ["botanic", "skilful"], value: rules.botanistBonus }],
    [has("provision"), { id: "provision", items: [], skills: ["survival"], value: rules.survivalProvision }],
    [has("fatigue", "accident", "catastrophe", "fight"), { id: "damage", items: [], skills: ["survival"], value: rules.survivalReduction }],
    [has("kill"), { id: "killedLast", items: [], skills: ["survival"] }],
    [has("lost"), { id: "notLost", items: [gear.compass], skills: [] }],
    [has("lostItem"), { id: "notTaken", items: [gear.spacesuit], skills: [] }],
    [has("disease", "fight"), { id: "resistDisease", items: [], skills: ["strong_skin"], value: config.strongSkin.resistOdds }],
    [has("mushTrap"), { id: "resistSpore", items: [], skills: ["strong_skin"], value: config.strongSkin.resistOdds }],
  ];
  return all.filter(([applies]) => applies).map(([, effect]) => effect);
}

/** The mean over the kinds of sector a planet can be generated with. */
const average = (field: "we" | "seek" | "explo"): number => {
  const kinds = PLANET_TAG_IDS.filter((tag) => PLANET_TAGS[tag].max > 0);
  return kinds.reduce((sum, tag) => sum + PLANET_TAGS[tag][field], 0) / kinds.length;
};

export function wikiSectorFacts(config: Config, tag: PlanetTag): WikiSectorFacts {
  const { we, seek, max, explo } = PLANET_TAGS[tag];
  const events = eventsOf(config, tag, NOBODY);
  return {
    tag,
    max,
    ...(max > 0 && { generated: we / average("we"), revealed: seek / average("seek") }),
    explored: explo / average("explo"),
    finders: config.expedition.gear.finders
      .map(({ item }) => ({ item, factor: sectorPickWeight(config.expedition, tag, new Set([item])) / explo }))
      .filter((f) => f.factor !== 1),
    events,
    oddsChanges: oddsChangesOf(config, tag, events),
    effects: effectsOf(config, tag, events),
  };
}

export interface WikiCreature {
  id: string;
  /** One of these, each as likely. */
  strength: readonly number[];
  loot: Readonly<CreatureLoot>;
  /** The sectors it is met in. */
  sectors: PlanetTag[];
}

export const wikiCreatures = (config: Config): WikiCreature[] =>
  Object.entries(config.expedition.creatures).map(([id, { strength, loot }]) => ({
    id,
    strength,
    loot,
    sectors: WIKI_SECTORS.filter((tag) => (config.expedition.events[tag] ?? []).some((e) => e.creature === id)),
  }));

/** What no single sector's page covers. */
export interface WikiExpeditionFacts {
  /** The landing's events. Sabotage can't reach it: it happens at takeoff. */
  landing: Omit<WikiSectorEvent, "sabotaged">[];
  crew: { max: number; larger: number };
  /** Sectors explored by the Icarus, more for each Sprinter, and by a patrol ship. */
  sectors: { icarus: number; perSprinter: number; patrol: number; patrolDivisor: number };
  stepMinutes: number;
  /** AP costs. */
  cost: { icarus: number; patrol: number; uTurn: number; divert: number };
  takeoffInjuryChance: { icarus: number; patrol: number };
  dirtyChance: number;
  damage: { fatigue: number; accident: readonly [number, number]; catastrophe: readonly [number, number] };
  /** Morale lost at each cycle change by everyone lost on a planet. */
  lostMorale: number;
  mushTrapChance: number;
  newSectorTags: readonly PlanetTag[];
  loot: { fruits: readonly ItemTypeId[]; provision: ItemTypeId; starmap: ItemTypeId; artifacts: readonly ItemTypeId[] };
  /** Diseases the Disease event can give. */
  diseases: readonly string[];
  spacesuit: ItemTypeId;
  fight: {
    /** Strength each weapon adds, strongest first. A gun needs a charge left; a `consumed` one is used up. */
    weapons: { item: ItemTypeId; strength: number; gun: boolean; consumed: boolean }[];
    shooterBonus: number;
    centauriBonus: number;
    armor: { item: ItemTypeId; absorb: number };
    /** The least damage a hit is reduced to by armor. */
    damageFloor: number;
    /** After a lost fight, each member's chance to catch one of `diseases`. */
    diseaseChance: number;
    diseases: readonly string[];
  };
}

export function wikiExpeditionFacts(config: Config): WikiExpeditionFacts {
  const { expedition: rules, weapons, diseases } = config;
  const withPage = new Set<string>(wikiItemTypes());
  return {
    landing: eventsOf(config, LANDING, NOBODY)
      .filter((e) => e.chance > 0)
      .map(({ sabotaged: _, ...event }) => event),
    crew: { max: rules.maxCrew, larger: rules.largerBayCrew },
    sectors: { icarus: rules.sectors, perSprinter: rules.sprinterSectors, patrol: Math.floor(rules.sectors / rules.patrol.sectorDivisor), patrolDivisor: rules.patrol.sectorDivisor },
    stepMinutes: rules.stepMs / 60_000,
    cost: { icarus: rules.cost.ap, patrol: rules.patrol.cost.ap, uTurn: rules.uTurn.cost.ap, divert: rules.divert.cost.ap },
    takeoffInjuryChance: { icarus: rules.injuryChance, patrol: rules.patrol.injuryChance },
    dirtyChance: rules.dirtyChance,
    damage: { fatigue: rules.fatigue, accident: rules.accident, catastrophe: rules.catastrophe },
    lostMorale: rules.lostMoralePerCycle,
    mushTrapChance: rules.mushTrapChance,
    newSectorTags: rules.newSectorTags,
    loot: { fruits: rules.loot.harvest, provision: rules.loot.provision, starmap: rules.loot.starmap, artifacts: rules.loot.artifacts },
    diseases: diseases.expeditionDiseases,
    spacesuit: rules.gear.spacesuit,
    fight: {
      weapons: (Object.entries(weapons.types) as [ItemTypeId, DeepReadonly<WeaponStats>][])
        .filter(([item, w]) => withPage.has(item) && w.expoStrength > 0)
        .map(([item, w]) => ({ item, strength: w.expoStrength, gun: w.gun === true, consumed: w.consumed === true }))
        .sort((a, b) => b.strength - a.strength),
      shooterBonus: rules.shooterBonus,
      centauriBonus: rules.centauri.bonus,
      armor: { item: "plastenite_armor", absorb: config.plasteniteArmor.absorb },
      damageFloor: config.combatDamageFloor,
      diseaseChance: rules.combatDiseaseChance,
      diseases: diseases.expeditionCombatDiseases,
    },
  };
}
