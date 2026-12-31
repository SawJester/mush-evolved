// How urgent each incident is and which skills help with it, for the wiki's incident and character pages (#949). Both are
// the owner's advice (2026-12-31), not rules: anyone the rules allow can respond. An incident's page names its skills and a
// character's page lists the incidents their skills help with, both from this file, so the two can't disagree. Pure: no state, no RNG.

import type { CharacterId } from "./characters.ts";
import type { IncidentId } from "./incidents.ts";
import { CHARACTER_SKILLS, type SkillId } from "./skills.ts";
import { WIKI_INCIDENTS } from "./wikiIncidents.ts";

/** Most urgent first. `depends`: it depends on what broke, which can be an oxygen tank, so it ranks right after `now`. */
export const WIKI_INCIDENT_URGENCIES = ["now", "depends", "soon", "later"] as const;
export type WikiIncidentUrgency = (typeof WIKI_INCIDENT_URGENCIES)[number];

/** Every equipment type that can break. A test fails when one is missing. */
const BREAKABLE_URGENCY: Readonly<Record<string, WikiIncidentUrgency>> = {
  OXYGEN_TANK: "now",
  PLASMA_SHIELD: "soon",
  TURRET_COMMAND: "soon",
  PILOT_MODULE: "soon",
  EMERGENCY_REACTOR: "soon",
  GRAVITY_SIMULATOR: "soon",
  COM_CENTER: "soon",
  RESEARCH_LAB: "soon",
  NERON_CORE: "soon",
  FUEL_TANK: "later",
  COMBUSTION_CHAMBER_ACCESS: "later",
  ROTATIONAL_REACTOR: "later",
  ASTRO_MODULE: "later",
  PLANET_SCANNER: "later",
  STELLAR_ANTENNA: "later",
  SUPER_CALC: "later",
  PLANT_CONTROLLER: "later",
  KITCHEN: "later",
  COFFEE_DISPENSER: "later",
  SHOWER: "later",
  SOFA: "later",
  BEAT_BOX: "later",
  CAMERA: "later",
  MYCOSCAN: "later",
  NERON_BIOS_TERM: "later",
};

/** How urgent a repair is. Throws for a type with no urgency, so the wiki's build fails instead of leaving it out. */
export function wikiBreakableUrgency(type: string): WikiIncidentUrgency {
  const urgency = BREAKABLE_URGENCY[type];
  if (!urgency) throw new Error(`No urgency for a broken ${type}`);
  return urgency;
}

export interface WikiIncidentResponse {
  urgency: WikiIncidentUrgency;
  /** The skills that help. Empty when none helps more than another. */
  skills: readonly SkillId[];
}

const REPAIR_SKILLS: readonly SkillId[] = ["engineer", "maintenance_agent"];
const CARE_SKILLS: readonly SkillId[] = ["medic", "first_aid"];

const RESPONSES: Readonly<Record<IncidentId, WikiIncidentResponse>> = {
  fire: { urgency: "now", skills: ["fireman"] },
  oxygen_leak: { urgency: wikiBreakableUrgency("OXYGEN_TANK"), skills: REPAIR_SKILLS },
  fuel_leak: { urgency: wikiBreakableUrgency("FUEL_TANK"), skills: REPAIR_SKILLS },
  equipment_breakdown: { urgency: "depends", skills: REPAIR_SKILLS },
  electrical_overload: { urgency: "depends", skills: REPAIR_SKILLS },
  stuck_door: { urgency: "later", skills: REPAIR_SKILLS },
  disease: { urgency: "soon", skills: CARE_SKILLS },
  tremor: { urgency: "later", skills: CARE_SKILLS },
  metal_plate: { urgency: "later", skills: CARE_SKILLS },
  plant_disease: { urgency: "soon", skills: ["botanic", "green_thumb", "maintenance_agent"] },
  panic_attack: { urgency: "soon", skills: ["shrink", "leadership", "optimistic"] },
  vermin: { urgency: "soon", skills: ["gunman", "wrestler", "sturdy"] },
};

export const wikiIncidentResponse = (id: IncidentId): WikiIncidentResponse => RESPONSES[id];

/** Sorts the most urgent first. */
export function compareUrgency(a: WikiIncidentUrgency, b: WikiIncidentUrgency): number {
  return WIKI_INCIDENT_URGENCIES.indexOf(a) - WIKI_INCIDENT_URGENCIES.indexOf(b);
}

export interface WikiCharacterIncident {
  id: IncidentId;
  urgency: WikiIncidentUrgency;
  /** The character's own skills that help. */
  skills: SkillId[];
}

/** The incidents a character's skills help with, most urgent first. */
export function wikiCharacterIncidents(character: CharacterId): WikiCharacterIncident[] {
  const ownSkills = CHARACTER_SKILLS[character];
  const incidents = WIKI_INCIDENTS.map((id) => {
    const { urgency, skills } = RESPONSES[id];
    return { id, urgency, skills: skills.filter((skill) => ownSkills.includes(skill)) };
  });
  return incidents.filter(({ skills }) => skills.length > 0).sort((a, b) => compareUrgency(a.urgency, b.urgency));
}
