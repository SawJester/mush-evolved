// The wiki's `mechanics` pages, and which incidents each one helps against (#907, #949). An incident page links to its
// mechanics pages and a mechanics page lists its incidents, both read from `MECHANICS_OF_INCIDENT`, so the two directions
// can't disagree. A new mechanics page adds its id here, and its incidents to the table.

import type { IncidentId } from "./incidents.ts";
import { WIKI_ACTION_VISIBILITY_PAGE } from "./wikiActions.ts";
import { WIKI_COMBAT_PAGE } from "./wikiCombat.ts";
import { WIKI_DIRTINESS_PAGE } from "./wikiDirtiness.ts";
import { WIKI_INCIDENTS } from "./wikiIncidents.ts";
import { WIKI_MUSH_SELECTION_PAGE } from "./wikiMushSelection.ts";
import { WIKI_REPAIR_PAGE } from "./wikiRepair.ts";

/** The botany page's id in the `mechanics` section. */
export const WIKI_BOTANY_PAGE = "botany";

/** Every page of the `mechanics` section. */
export const WIKI_MECHANICS_PAGES = [
  WIKI_ACTION_VISIBILITY_PAGE,
  WIKI_BOTANY_PAGE,
  WIKI_COMBAT_PAGE,
  WIKI_DIRTINESS_PAGE,
  WIKI_MUSH_SELECTION_PAGE,
  WIKI_REPAIR_PAGE,
] as const;
export type WikiMechanicsPage = (typeof WIKI_MECHANICS_PAGES)[number];

/** The mechanics pages that explain how to respond to an incident. */
const MECHANICS_OF_INCIDENT: Readonly<Partial<Record<IncidentId, readonly WikiMechanicsPage[]>>> = {
  plant_disease: [WIKI_BOTANY_PAGE],
  equipment_breakdown: [WIKI_REPAIR_PAGE],
  electrical_overload: [WIKI_REPAIR_PAGE],
  oxygen_leak: [WIKI_REPAIR_PAGE],
  fuel_leak: [WIKI_REPAIR_PAGE],
  stuck_door: [WIKI_REPAIR_PAGE],
  fire: [WIKI_REPAIR_PAGE],
  vermin: [WIKI_COMBAT_PAGE],
};

/** The mechanics pages an incident's page links to. */
export const wikiIncidentMechanics = (id: IncidentId): readonly WikiMechanicsPage[] => MECHANICS_OF_INCIDENT[id] ?? [];

/** The incidents a mechanics page lists. */
export const wikiMechanicsIncidents = (page: WikiMechanicsPage): IncidentId[] =>
  WIKI_INCIDENTS.filter((id) => wikiIncidentMechanics(id).includes(page));
