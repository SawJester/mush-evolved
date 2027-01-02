// The words of the Mush selection page (#980): names, links and sentences, with every number from `wikiSelectionFacts`.
// The sentences are drawn by NpcText.astro (`[[href|label]]` links and `:token:` icons) and live in `wiki.selection.*`;
// how selection works is hand-worded there, so a change to `selectMush` (preselection.ts in `shared`), or to what waits
// for it, must update them.
import {
  DEFAULT_CONFIG,
  PRESELECTION,
  WIKI_ACTION_VISIBILITY_PAGE,
  WIKI_DIRTINESS_PAGE,
  WIKI_NEVER_MUSH_TRAIT,
  WIKI_SELECTION_REFUSED,
  wikiActionRows,
  wikiEquipmentUrl,
  wikiIncidentsUrl,
  wikiItemUrl,
  wikiLanguage,
  wikiRebelBasesUrl,
  wikiResearchPage,
  wikiRoomUrl,
  wikiSelectionFacts,
  wikiTitlesUrl,
  wikiUrl,
  type CharacterId,
  type ResearchId,
  type RoomId,
  type WikiCleanExtractionRow,
  type WikiSelectionFacts,
} from "@mush2/shared";
import { actionSources } from "./actionSources.ts";
import { actionName, character, equipmentName, gameText, itemName, npcLink, researchName, roomName, skillLink, traitName } from "./game.ts";
import { mechanicsLink } from "./mechanics.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

const SOL_TERMINAL = "COM_CENTER";

/** A two-column table's row. */
export interface SelectionRow {
  name: string;
  value: string;
}

export function selectionWords(lang: string, translate: Translate) {
  const plain = wikiStrings(translate);
  const facts = wikiSelectionFacts(DEFAULT_CONFIG, PRESELECTION);
  const t = (key: string, values: Record<string, unknown> = {}) => plain(`wiki.selection.${key}`, values);
  const number = (value: number) => new Intl.NumberFormat(wikiLanguage(lang)).format(value);
  const list = (names: string[]) => names.join(", ");
  const either = (names: string[]) => new Intl.ListFormat(wikiLanguage(lang), { type: "disjunction" }).format(names);

  const characterLink = (id: CharacterId) => npcLink(wikiUrl(lang, "characters", id), character(id)!.name);
  const roomLink = (room: RoomId) => npcLink(wikiRoomUrl(lang, room), roomName(lang, room));
  const researchLink = (id: ResearchId) => {
    const href = wikiResearchPage(lang, id);
    return href ? npcLink(href, researchName(lang, id)) : researchName(lang, id);
  };

  const ratio = ({ from, below }: WikiCleanExtractionRow) => {
    if (below === undefined) return t("orMore", { number: number(from) });
    if (from === 0) return t("lessThan", { below: number(below) });
    return t("between", { from: number(from), below: number(below) });
  };

  const itemLine = ({ type, place }: WikiSelectionFacts["items"][number]) => {
    const item = npcLink(wikiItemUrl(lang, type), itemName(lang, type));
    if (place.kind === "storage") return t("startsItemStorage", { item, rooms: list(facts.storageRooms.map(roomLink)) });
    if (place.kind === "any") return t("startsItemAny", { item });
    return t("startsItemRoom", { item, room: roomLink(place.room) });
  };

  const actionRows = wikiActionRows();
  const refusedRow = (action: (typeof WIKI_SELECTION_REFUSED)[number]): SelectionRow => {
    const row = actionRows.find((r) => r.action === action)!;
    // Any one of the skills, and any one of the things it is done with.
    const skills = either(row.skills.map((id) => skillLink(lang, id)));
    const sources = either(actionSources(lang, row, plain));
    const needs = [skills, sources].filter(Boolean).join(" + ");
    return { name: actionName(lang, action), value: needs || t("needsNothing") };
  };

  return {
    t,
    preselection: [
      t("preselectionWhat"),
      t("preselectionPlay"),
      t("preselectionLeave"),
      t("preselectionKick", facts.kickFrom),
      t("preselectionOxygen", { floor: facts.oxygenFloor }),
      t("preselectionSol", {
        action: actionName(lang, "contact_sol"),
        terminal: npcLink(wikiEquipmentUrl(lang, SOL_TERMINAL), equipmentName(lang, SOL_TERMINAL)),
      }),
    ],
    when: [t("whenChosen"), t("whenStandard", { seats: facts.seats, ...facts.deadline }), t("whenClosed")],
    mushCounts: [
      { name: t("orFewer", { number: facts.few.players }), value: number(facts.few.mush) },
      { name: t("orMore", { number: facts.many.players }), value: number(facts.many.mush) },
    ] satisfies SelectionRow[],
    picked: [
      t("pickedFixed", { margin: facts.fixedMargin }),
      t("pickedWho"),
      t("pickedNever", { trait: traitName(lang, WIKI_NEVER_MUSH_TRAIT), characters: list(facts.neverMush.map(characterLink)) }),
      t("pickedLeft"),
      t("pickedOdds", { setting: gameText(lang, "account.doubleMushOdds") }),
    ],
    told: [t("toldMush"), t("toldCrew"), t("toldCount")],
    everyone: [t("everyoneAp", { ap: facts.ap }), t("everyoneClean", { dirtinessHref: wikiUrl(lang, "mechanics", WIKI_DIRTINESS_PAGE) })],
    getsClean: t("getsClean", { status: gameText(lang, "status.clean_extraction"), action: actionName(lang, "extract_spore") }),
    cleanExtraction: facts.cleanExtraction.map((row): SelectionRow => ({ name: ratio(row), value: number(row.stacks) })),
    getsSplit: t("getsSplit"),
    starts: [
      t("startsTitles", { href: wikiTitlesUrl(lang) }),
      t("startsRebels", { href: wikiRebelBasesUrl(lang) }),
      ...facts.items.map(itemLine),
      t("startsHunters"),
      t("startsIncidents", { href: wikiIncidentsUrl(lang) }),
      t("startsMerchants"),
    ],
    refused: WIKI_SELECTION_REFUSED.map(refusedRow),
    refusedToo: [
      t("refusedMush", { page: mechanicsLink(lang, WIKI_ACTION_VISIBILITY_PAGE, plain) }),
      ...facts.researches.map((id) => t("refusedResearch", { research: researchLink(id) })),
      t("refusedPlan"),
    ],
    few: t("fewDie", { min: facts.minPlayers }),
  };
}
