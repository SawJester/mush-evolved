// The words of the Dirtiness page (#911): names, links and sentences, with every number from `wikiDirtiness.ts` in
// `shared`. The sentences are drawn by NpcText.astro (`[[href|label]]` links and `:token:` icons) and live in
// `wiki.dirtiness.*`; how dirt works is hand-worded there, so a change to dirt.ts, the shower, spore extraction, Mass
// Mushification or coming back from an expedition must update them.
import {
  DEFAULT_CONFIG,
  WIKI_CLEAN_EXTRACTION_STATUS,
  WIKI_DIRTY_DISEASES,
  WIKI_DIRTY_REFUSED,
  WIKI_MUSH_SELECTION_PAGE,
  WIKI_VOMITING,
  wikiActionRows,
  wikiDirtinessNumbers,
  wikiDirtyActions,
  wikiEquipmentUrl,
  wikiItemUrl,
  wikiLanguage,
  wikiRoomUrl,
  wikiSectorsUrl,
  wikiUrl,
  type ActionType,
  type ItemTypeId,
  type WikiDirtyAction,
} from "@mush2/shared";
import { actionSources } from "./actionSources.ts";
import { actionName, diseaseName, equipmentName, factorText, gameText, itemName, npcLink, percent, roomName, skillLink } from "./game.ts";
import { mechanicsLink } from "./mechanics.ts";
import { projectName } from "./sectors.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

/** A two-column table's row. */
export interface DirtinessRow {
  name: string;
  value: string;
}

export function dirtinessWords(lang: string, translate: Translate) {
  const plain = wikiStrings(translate);
  const numbers = wikiDirtinessNumbers(DEFAULT_CONFIG);
  const { factors, thalasso, aquaphobia } = numbers;
  const t = (key: string, values: Record<string, unknown> = {}) => plain(`wiki.dirtiness.${key}`, values);
  const both = (names: string[]) => new Intl.ListFormat(wikiLanguage(lang), { type: "conjunction" }).format(names);

  const disease = (id: string) => npcLink(wikiUrl(lang, "diseases", id), diseaseName(lang, id));
  const item = (type: ItemTypeId) => npcLink(wikiItemUrl(lang, type), itemName(lang, type));
  const equipment = (type: string) => npcLink(wikiEquipmentUrl(lang, type), equipmentName(lang, type));
  const mushMark = (name: string, mush: boolean) => (mush ? `${name} (${plain("wiki.visibility.mushOnly")})` : name);

  const actionRows = wikiActionRows();
  const refusedRow = (action: ActionType): DirtinessRow => {
    const row = actionRows.find((r) => r.action === action)!;
    return { name: mushMark(actionName(lang, action), row.mush), value: both(actionSources(lang, row, plain)) };
  };

  const dirtyName = (row: WikiDirtyAction) => {
    const action = actionName(lang, row.action);
    if (row.case?.kind === "weapon") return t("actionWith", { action, item: item(row.case.weapon) });
    if (row.case?.kind === "self") return t("actionOnSelf", { action });
    if (row.case?.kind === "other") return t("actionOnOther", { action });
    return mushMark(action, row.mush);
  };
  const dirtyRows = wikiDirtyActions(DEFAULT_CONFIG)
    .map((row) => ({ name: dirtyName(row), chance: row.chance }))
    .sort((a, b) => b.chance - a.chance || a.name.localeCompare(b.name, lang));

  const vomits = ({ enter, eats }: (typeof WIKI_VOMITING)[number]) => {
    if (enter === undefined) return t("vomitEat");
    return t(eats ? "vomitBoth" : "vomitEnter", { percent: percent(lang, enter) });
  };

  const extract = actionName(lang, "extract_spore");
  const mass = actionName(lang, "mass_mouldering");
  const shower = actionName(lang, "shower");
  const curse = gameText(lang, "status.bad_luck_curse");

  return {
    t,
    what: [
      t("whatStatus", { status: gameText(lang, "status.dirty") }),
      t("whatStays"),
      t("whatSelection", { page: mechanicsLink(lang, WIKI_MUSH_SELECTION_PAGE, plain) }),
    ],
    refused: WIKI_DIRTY_REFUSED.map(refusedRow),
    refusedNot: t("refusedNot", { action: actionName(lang, "repair_pilgred"), equipment: equipment("PILGRED") }),
    actions: dirtyRows.map(({ name, chance }): DirtinessRow => ({ name, value: percent(lang, chance) })),
    actionsFail: t("actionsFail"),
    raises: [
      t("raisesSkill", { skill: skillLink(lang, "expert"), factor: factorText(lang, factors.expert) }),
      t("raisesDisorder", { disorder: disease("sud_disorder"), factor: factorText(lang, factors.addiction) }),
      t("raisesCurse", { curse, factor: factorText(lang, factors.badLuck) }),
      t("raisesTogether"),
    ],
    diseases: WIKI_DIRTY_DISEASES.map(({ id, chance }): DirtinessRow => ({ name: disease(id), value: percent(lang, chance) })),
    vomiting: WIKI_VOMITING.map((row): DirtinessRow => ({ name: disease(row.id), value: vomits(row) })),
    others: [
      t("vomitWho"),
      t("vomitMush", { skill: skillLink(lang, "bacterial_contact") }),
      t("expedition", { href: wikiSectorsUrl(lang), percent: percent(lang, numbers.expeditionChance) }),
    ],
    avoid: [
      t("avoidApron", { item: item("apron") }),
      t("avoidSkill", { skill: skillLink(lang, "stickler") }),
      t("avoidNot", { extract, mass }),
      t("avoidLavatory", { project: projectName(lang, "ICARUS_LAVATORY") }),
    ],
    clean: [
      t("cleanWhere", { equipment: equipment("SHOWER"), rooms: numbers.showerRooms.map((room) => npcLink(wikiRoomUrl(lang, room), roomName(lang, room))).join(", ") }),
      t("cleanCost", { action: shower, ap: numbers.showerAp }),
      t("cleanSoap", { soap: item("soap"), superSoap: item("super_soap"), ap: numbers.soapAp }),
      t("cleanSuperSoap", { superSoap: item("super_soap") }),
      t("cleanThalasso", { ...thalasso, project: projectName(lang, "THALASSO"), chance: percent(lang, thalasso.chance) }),
      t("cleanAquaphobia", { ...aquaphobia, disorder: disease("aquaphobia_disorder") }),
      t("cleanSkin", { disease: disease("skin_inflammation_disease"), hp: numbers.skinDamage }),
    ],
    mush: [
      t("mushProof"),
      t("mushExtract", {
        action: extract,
        status: gameText(lang, `status.${WIKI_CLEAN_EXTRACTION_STATUS}`),
        page: mechanicsLink(lang, WIKI_MUSH_SELECTION_PAGE, plain),
      }),
      t("mushMass", { action: mass, skill: skillLink(lang, "massggedon") }),
      t("mushShower", { hp: numbers.mushDamage }),
      t("mushResistant", { skill: skillLink(lang, "water_resistant"), ap: numbers.waterResistantAp }),
      t("mushSneaky", { action: actionName(lang, "sneaky_shower") }),
      t("mushNightmare", { action: actionName(lang, "nightmare"), skill: skillLink(lang, "nightmare"), curse }),
    ],
  };
}
