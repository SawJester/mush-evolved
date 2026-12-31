// The words of the botany page (#907): names, links and sentences, with every number from `wikiBotanyNumbers`. The
// sentences are drawn by NpcText.astro (`[[href|label]]` links and `:token:` icons) and live in `wiki.botany.*`; how plants
// work is hand-worded there, so a change to botany.ts, sharedPlants.ts or the sow, water, treat and graft actions in
// `shared` must update them.
import {
  DEFAULT_CONFIG,
  WIKI_BOTANY_PAGE,
  WIKI_PLANT_PROJECTS,
  WIKI_PLANT_TERMINAL,
  wikiBotanyNumbers,
  wikiEquipmentUrl,
  wikiItemUrl,
  wikiMechanicsIncidents,
  wikiPlantsUrl,
  wikiRoomUrl,
  wikiUrl,
} from "@mush2/shared";
import { actionName, equipmentName, gameText, incidentName, itemName, itemPageTitle, npcLink, percent, roomName, skillLink } from "./game.ts";
import { projectName } from "./sectors.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

export interface BotanySection {
  id: string;
  heading: string;
  lines: string[];
  /** The lines are steps in order. */
  ordered?: boolean;
}

/** A name with what it does. */
export interface BotanyTerm {
  name: string;
  lines: string[];
}

export function botanyWords(lang: string, translate: Translate) {
  const plain = wikiStrings(translate);
  const { chances, gardenRoom, terminalStartsBroken, ...amounts } = wikiBotanyNumbers(DEFAULT_CONFIG);

  const words = {
    ...amounts,
    headStart: percent(lang, chances.headStart),
    recover: percent(lang, chances.recover),
    graftDirty: percent(lang, chances.graftDirty),
    hydropot: npcLink(wikiItemUrl(lang, "tree_pot"), itemName(lang, "tree_pot")),
    banana: npcLink(wikiItemUrl(lang, "fruit_banana"), itemName(lang, "fruit_banana")),
    alienFruit: npcLink(wikiUrl(lang, "items", "alien_fruit"), itemPageTitle(lang, "alien_fruit", plain)),
    hybrid: npcLink(wikiUrl(lang, "items", "hybrid"), itemPageTitle(lang, "hybrid", plain)),
    itrackie: npcLink(wikiItemUrl(lang, "super_talky"), itemName(lang, "super_talky")),
    garden: npcLink(wikiRoomUrl(lang, gardenRoom), roomName(lang, gardenRoom)),
    center: npcLink(wikiEquipmentUrl(lang, WIKI_PLANT_TERMINAL), equipmentName(lang, WIKI_PLANT_TERMINAL)),
    botanist: skillLink(lang, "botanic"),
    greenThumb: skillLink(lang, "green_thumb"),
    skilful: skillLink(lang, "skilful"),
    agent: skillLink(lang, "maintenance_agent"),
    incident: npcLink(wikiUrl(lang, "incidents", "plant_disease"), incidentName(lang, "plant_disease")),
    channel: gameText(lang, "itrackie.features.botany"),
    sow: actionName(lang, "sow"),
    water: actionName(lang, "water"),
    treat: actionName(lang, "treat"),
  };
  const t = (key: string, values: Record<string, unknown> = {}) => plain(`wiki.botany.${key}`, { ...words, ...values });
  const section = (id: string, keys: readonly string[]): BotanySection => ({ id, heading: t(id), lines: keys.map((key) => t(key)) });

  return {
    t,
    intro: [t("introGrow"), t("introFruit"), t("introOxygen")],
    seePlants: t("seePlants", { page: npcLink(wikiPlantsUrl(lang), plain("wiki.plants")) }),
    /** The sections before the costs table. */
    growing: [
      { ...section("life", ["lifeSow", "lifeGrow", "lifeAdult", "lifeProduce", "lifeAgain"]), ordered: true },
      section("gives", ["givesFruit", "givesWhere", "givesOxygen", "givesStops"]),
      section("timing", ["timingCycle", "timingDay", "timingDaily"]),
      section("thirst", ["thirstStages", "thirstSeen", "thirstWater", "thirstDried"]),
      section("sickness", ["sickIncident", "sickDies", "sickSeen", "sickTreat", "sickAnyone"]),
      section("grafting", ["graftWho", "graftNeeds", "graftHybrid", "graftVaries", "graftFails", "graftLost", "graftDirt"]),
    ] satisfies BotanySection[],
    points: [t("pointsPay"), t("pointsGain"), t("pointsHold")],
    skills: [
      { name: words.botanist, lines: [t("botanistSees"), t("botanistReads"), t("botanistGrafts"), t("botanistPoints")] },
      { name: words.greenThumb, lines: [t("thumbOxygen"), t("thumbRecover"), t("thumbGraft")] },
      { name: words.skilful, lines: [t("skilfulSees"), t("skilfulNot")] },
    ] satisfies BotanyTerm[],
    center: [
      ...(terminalStartsBroken ? [t("centerBroken")] : []),
      t("centerFire"),
      t("centerShows"),
    ],
    sharing: section("sharing", ["shareHow", "shareStarts", "shareEdit", "shareLast"]),
    projects: WIKI_PLANT_PROJECTS.map((id) => ({ name: projectName(lang, id), lines: [gameText(lang, `projects.desc.${id}`)!] })) satisfies BotanyTerm[],
    incidents: wikiMechanicsIncidents(WIKI_BOTANY_PAGE).map((id) => npcLink(wikiUrl(lang, "incidents", id), incidentName(lang, id))),
  };
}
