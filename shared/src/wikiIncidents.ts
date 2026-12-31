// What the wiki's incident pages show (#949): for each incident, who it hits and what the crew sees, plus every piece of
// equipment and item a breakdown can break. Every chance and amount is read from the config. What happens if nobody responds
// is worded in `wiki.incident.*` (wiki/src/content/i18n/), with its numbers from `wikiIncidentNumbers`. How to respond is
// left to the mechanics pages, linked through wikiMechanics.ts, except a fire's, on its own page (wikiFire.ts); urgency and the skills that help are in
// wikiIncidentResponse.ts. Pure: no state, no RNG.

import { INCIDENT_IDS, incidentPointsForDay, type IncidentId } from "./incidents.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import type { GameConfig } from "./types.ts";
import type { DeepReadonly } from "./types/config.ts";

type Config = DeepReadonly<GameConfig>;

/** Every incident has a page, at its id. */
export const WIKI_INCIDENTS: readonly IncidentId[] = INCIDENT_IDS;

/** How the crew learns of it (`wiki.incident.seen.*`). */
export type WikiIncidentSeen = "breakdown" | "fire" | "plants" | "room" | "victim" | "nothing";

export interface WikiIncident {
  /** Worded in `wiki.incident.affects.*`. */
  affects: "one" | "room" | "ship" | "door" | "fire" | "overload" | "breakdown" | "vermin";
  /** How it treats a Mush: like anyone, or in one of the ways worded in `wiki.incident.mush.*`. */
  mush: "same" | "morale" | "disease";
  /** Nothing is left to fix once it has struck. */
  over: boolean;
  seen: readonly WikiIncidentSeen[];
}

const INCIDENTS: Readonly<Record<IncidentId, WikiIncident>> = {
  tremor: { affects: "room", mush: "same", over: true, seen: ["room"] },
  stuck_door: { affects: "door", mush: "same", over: false, seen: ["nothing"] },
  fire: { affects: "fire", mush: "same", over: false, seen: ["fire"] },
  panic_attack: { affects: "one", mush: "morale", over: true, seen: ["victim"] },
  oxygen_leak: { affects: "ship", mush: "same", over: false, seen: ["breakdown"] },
  electrical_overload: { affects: "overload", mush: "same", over: false, seen: ["room", "breakdown"] },
  metal_plate: { affects: "one", mush: "same", over: true, seen: ["room"] },
  fuel_leak: { affects: "ship", mush: "same", over: false, seen: ["breakdown"] },
  equipment_breakdown: { affects: "breakdown", mush: "same", over: false, seen: ["breakdown"] },
  disease: { affects: "one", mush: "disease", over: false, seen: ["victim"] },
  plant_disease: { affects: "ship", mush: "same", over: false, seen: ["plants"] },
  vermin: { affects: "vermin", mush: "same", over: false, seen: ["room"] },
};

export const wikiIncident = (id: IncidentId): WikiIncident => INCIDENTS[id];

/** Every number the incident pages' sentences fill in. Chances and factors are raw: the wiki formats them. */
export function wikiIncidentNumbers(config: Config) {
  const { incidents, fire, repair, botany, death, project } = config;
  return {
    tremorMin: incidents.tremor.damage[0],
    tremorMax: incidents.tremor.damage[1],
    plateMin: incidents.metalPlate.damage[0],
    plateMax: incidents.metalPlate.damage[1],
    overloadHp: incidents.electricalOverload.damage,
    panicMorale: incidents.panicAttack.morale,
    deathMorale: death.moraleLoss,
    rollPoints: incidents.rollPoints,
    apPerSeat: config.difficulty.apPerSeat,
    plantCooldown: incidents.plantDisease.cooldownCycles,
    plantCycles: botany.diseaseDeathCycles,
    verminMin: incidents.vermin.count[0],
    verminMax: incidents.vermin.count[1],
    verminCooldown: incidents.vermin.cooldownCycles,
    fireHp: fire.damage,
    maxSpreads: fire.maxSpreads,
    hullMin: fire.hullDamage[0],
    hullMax: fire.hullDamage[1],
    oxygenLeak: repair.oxygenLeak,
    oxygenPerCycle: config.ship.oxygen.perCycle,
    antennaAp: config.antenna.brokenApSurcharge,
    gravityMp: config.gravitySimulator.brokenMpPenalty,
    chances: {
      spread: fire.spreadChance,
      fireBreak: fire.breakChance,
      hull: fire.hullChance,
      patchUp: project.bricBroc.preventChance,
      scan: config.astro.scan.chance,
      brokenScan: config.astro.scan.brokenScannerChance,
    },
  };
}
export type WikiIncidentNumbers = ReturnType<typeof wikiIncidentNumbers>;

/** The incident points an incident uses up. */
export const wikiIncidentCost = (config: Config, id: IncidentId): number => config.incidents.catalog[id].cost;

/** The base incident points each cycle change gives, day by day until the growth is steady, then that growth per day. */
export function wikiIncidentBudget(config: Config) {
  const lastDay = config.incidents.budget.tier2.fromDay + 1;
  const days = Array.from({ length: lastDay }, (_, i) => ({ day: i + 1, points: incidentPointsForDay(config, i + 1) }));
  const growth = incidentPointsForDay(config, lastDay + 1) - incidentPointsForDay(config, lastDay);
  return { days, lastDay, growth };
}

/** The diseases, sectors and items an incident draws from or hits. */
export function wikiIncidentLists(config: Config) {
  const types = Object.keys(ITEM_TYPES) as ItemTypeId[];
  return {
    diseases: config.diseases.incidentDiseases,
    sectors: config.incidents.vermin.sectors,
    /** Items a breakdown can pick instead of equipment. */
    breakdownItems: types.filter((type) => ITEM_TYPES[type].canBreak && ITEM_TYPES[type].canBreakOnCycleChange),
    /** Items on the floor that an electrical overload breaks. */
    overloadItems: types.filter((type) => ITEM_TYPES[type].canBreak && ITEM_TYPES[type].breaksInOverload),
  };
}

/** A piece of equipment that can break, and the base chance of one Repair. */
export interface WikiBreakable {
  type: string;
  repairChance: number;
}

/** Every equipment type that can break. A door is no equipment: it has its own incident. */
export function wikiBreakables(config: Config): WikiBreakable[] {
  return Object.entries(config.repair.chance)
    .filter(([type]) => type !== "DOOR")
    .map(([type, repairChance]) => ({ type, repairChance }));
}
