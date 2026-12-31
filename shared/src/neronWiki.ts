// The wiki page each NERON announcement links to (#959). Decided only from what the announcement tells everyone (its key
// and params), never from the state, so two that read the same always link to the same page and the link can't tell why
// something happened: equipment broken by a Mush, an overload or an incident gives one and the same link.

import { isNeronMessage, type NeronMessageKey } from "./chat.ts";
import type { IncidentId } from "./incidents.ts";
import { PHEROMODEM_ITEM } from "./itemIds.ts";
import { REBEL_BASES, type RebelBaseId } from "./rebelBases.ts";
import { TITLE_IDS, type TitleId } from "./titles.ts";
import type { LogParams } from "./types.ts";
import { wikiIncidentsUrl, wikiRebelBaseUrl, wikiTitlesUrl, wikiUrl } from "./wiki.ts";
import { wikiEquipmentPage, wikiItemPage } from "./wikiCatalog.ts";
import { wikiNpcPage } from "./wikiNpcs.ts";
import { wikiTitlePage } from "./wikiTitles.ts";

/** What a linked page is about. The client names it in the reader's language; it is the page's own title. */
export type NeronWikiSubject =
  | { kind: "incident"; id: IncidentId }
  | { kind: "incidents" }
  | { kind: "equipment"; type: string }
  | { kind: "item"; type: string }
  | { kind: "title"; id: TitleId }
  | { kind: "titles" }
  | { kind: "npc"; id: string }
  | { kind: "rebelBase"; id: RebelBaseId };

export interface NeronWikiPage {
  url: string;
  subject: NeronWikiSubject;
}

/** An announcement with no page: the wiki story (issue number) that will write it, or why no story will yet. */
export type NoNeronWikiPage = { story: number } | { reason: string };

/** Undefined when the params don't say what it is about. */
type FindSubject = (params: LogParams) => NeronWikiSubject | undefined;

const incident = (id: IncidentId): NeronWikiSubject => ({ kind: "incident", id });

/** Broken equipment: the leak a tank causes, else its own page, else the breakdown incident. */
function equipmentSubject({ equipment }: LogParams): NeronWikiSubject {
  if (equipment === "OXYGEN_TANK") return incident("oxygen_leak");
  if (equipment === "FUEL_TANK") return incident("fuel_leak");
  const type = String(equipment);
  return wikiEquipmentPage("en", type) ? { kind: "equipment", type } : incident("equipment_breakdown");
}

function itemSubject({ item }: LogParams): NeronWikiSubject {
  const type = String(item);
  return wikiItemPage("en", { type }) ? { kind: "item", type } : incident("equipment_breakdown");
}

function titleSubject({ title }: LogParams): NeronWikiSubject {
  const id = TITLE_IDS.find((t) => t === title);
  return id && wikiTitlePage("en", id) ? { kind: "title", id } : { kind: "titles" };
}

function rebelBaseSubject({ base }: LogParams): NeronWikiSubject | undefined {
  const id = REBEL_BASES.find((b) => b === base);
  return id && { kind: "rebelBase", id };
}

const NO_STORY = "No wiki story yet: it needs a page, or a decision to leave it unlinked.";

/**
 * Every announcement: how to find what its page is about, or why it has none. A new announcement fails typecheck until
 * it is here; a wiki story that writes a page replaces its `story` entries.
 */
export const NERON_WIKI: Readonly<Record<NeronMessageKey, FindSubject | NoNeronWikiPage>> = {
  fireStarted: () => incident("fire"),
  fireReported: () => incident("fire"),
  fireExtinguishedSprinklers: () => incident("fire"),
  equipmentBroken: equipmentSubject,
  equipmentReported: equipmentSubject,
  itemBroken: itemSubject,
  doorReported: () => incident("stuck_door"),
  plantDiseased: () => incident("plant_disease"),
  // The false ceilings' own page comes with #898.
  bricBrocPrevented: () => ({ kind: "incidents" }),
  titlePassed: titleSubject,
  titleVacant: titleSubject,
  piratesBoarded: () => ({ kind: "npc", id: "pirate" }),
  rebelCalling: rebelBaseSubject,
  // Only a Pheromodem makes NERON say either, and both have the same link.
  pheromodemYes: () => ({ kind: "item", type: PHEROMODEM_ITEM }),
  pheromodemNo: () => ({ kind: "item", type: PHEROMODEM_ITEM }),

  neronProjectCompleted: { story: 898 },
  pilgredDoneCrew: { story: 908 },
  pilgredStage: { story: 908 },
  pilgredStageAhead: { story: 908 },
  pilgredDoneBanked: { story: 908 },
  hunterWave: { story: 909 },
  pirateShipLeft: { story: 909 },
  patrolDestroyed: { story: 910 },
  patrolLost: { story: 910 },
  patrolLeftOnPlanet: { story: 910 },
  patrolRecalled: { story: 910 },
  oxygenOut: { story: 896 },
  oxygenSavedDucts: { story: 896 },
  shieldBreach: { story: 896 },
  asteroidImpact: { story: 896 },
  returnedToSol: { story: 915 },
  returnedToEden: { story: 915 },
  shipDestroyed: { story: 915 },
  shipDestroyedInactive: { story: 915 },
  solLinkEstablished: { story: 906 },
  solLinkLost: { story: 906 },
  neronInhibited: { story: 905 },
  neronUninhibited: { story: 905 },
  neronIntrusion: { story: 905 },

  merchantHailing: { reason: NO_STORY },
  merchantLeft: { reason: NO_STORY },
  merchantTraded: { reason: NO_STORY },
  shipMoving: { reason: NO_STORY },
  shipInOrbit: { reason: NO_STORY },
  leftOrbit: { reason: NO_STORY },
  gravityRestarted: { reason: NO_STORY },
  diedHuman: { reason: NO_STORY },
  diedMush: { reason: NO_STORY },
  tradedHuman: { reason: NO_STORY },
  tradedMush: { reason: NO_STORY },
  quarantinedHuman: { reason: NO_STORY },
  quarantinedMush: { reason: NO_STORY },
  crewLost: { reason: NO_STORY },
  icarusLost: { reason: NO_STORY },
  icarusRecalled: { reason: NO_STORY },
  neronStartGame: { reason: NO_STORY },
};

function subjectUrl(lang: string, subject: NeronWikiSubject): string | undefined {
  switch (subject.kind) {
    case "incident":
      return wikiUrl(lang, "incidents", subject.id);
    case "incidents":
      return wikiIncidentsUrl(lang);
    case "equipment":
      return wikiEquipmentPage(lang, subject.type);
    case "item":
      return wikiItemPage(lang, { type: subject.type });
    case "title":
      return wikiTitlePage(lang, subject.id);
    case "titles":
      return wikiTitlesUrl(lang);
    case "npc":
      return wikiNpcPage(lang, subject.id);
    case "rebelBase":
      return wikiRebelBaseUrl(lang, subject.id);
  }
}

/** The wiki page about an announcement, in the reader's language, or undefined when it has none. */
export function neronWikiPage(lang: string, key: string, params: LogParams = {}): NeronWikiPage | undefined {
  if (!isNeronMessage(key)) return undefined;
  const entry = NERON_WIKI[key];
  if (typeof entry !== "function") return undefined;
  const subject = entry(params);
  if (!subject) return undefined;
  const url = subjectUrl(lang, subject);
  return url === undefined ? undefined : { url, subject };
}
