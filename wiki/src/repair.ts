// The words of the Breakage and repair page (#951): names, links and sentences, with every number from `wikiRepair.ts` in
// `shared`. The sentences are drawn by NpcText.astro (`[[href|label]]` links and `:token:` icons) and live in
// `wiki.repair.*`; the header of `wikiRepair.ts` lists the rules files whose changes must update them.
import {
  DEFAULT_CONFIG,
  WIKI_BREAK_CAUSES,
  WIKI_DIRTINESS_PAGE,
  WIKI_REPAIR_EXAMPLE,
  WIKI_REPAIR_PAGE,
  WIKI_REPAIR_TOOLS,
  wikiEquipmentUrl,
  wikiExplosives,
  wikiIncidentLists,
  wikiItemUrl,
  wikiLanguage,
  wikiMechanicsIncidents,
  wikiRepairExample,
  wikiRepairNumbers,
  wikiUrl,
  type IncidentId,
  type ItemTypeId,
  type WikiBreakCause,
} from "@mush2/shared";
import {
  actionName,
  diseaseName,
  equipmentName,
  factorText,
  gameText,
  incidentName,
  itemName,
  npcLink,
  npcName,
  percent,
  priceText,
  skillLink,
} from "./game.ts";
import { incidentWords } from "./incidents.ts";
import { projectName } from "./sectors.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

export interface BreakCauseRow {
  cause: string;
  breaks: string;
  seen: string;
}

export interface ChanceStep {
  step: string;
  factor: string;
  example: string;
}

export function repairWords(lang: string, translate: Translate) {
  const plain = wikiStrings(translate);
  const { chances, factors, ...amounts } = wikiRepairNumbers(DEFAULT_CONFIG);
  const example = wikiRepairExample(DEFAULT_CONFIG);
  const causes: readonly WikiBreakCause[] = WIKI_BREAK_CAUSES;

  const list = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang)).format(names);
  const price = (ap: number) => priceText({ ap, mp: 0 });
  const item = (type: ItemTypeId) => npcLink(wikiItemUrl(lang, type), itemName(lang, type));
  const equipment = (type: string) => npcLink(wikiEquipmentUrl(lang, type), equipmentName(lang, type));
  const incident = (id: IncidentId) => npcLink(wikiUrl(lang, "incidents", id), incidentName(lang, id));
  const percents = Object.fromEntries(Object.entries(chances).map(([key, chance]) => [key, percent(lang, chance)]));
  const shieldedIncidents = causes.flatMap((cause) => (cause.shielded ? (cause.incidents ?? []) : []));

  const words = {
    ...amounts,
    ...percents,
    breakdown: incident("equipment_breakdown"),
    equipment: list(DEFAULT_CONFIG.startBrokenEquipment.map(equipment)),
    explosives: list(wikiExplosives(DEFAULT_CONFIG).map(item)),
    oxygenTank: equipment("OXYGEN_TANK"),
    fuelTank: equipment("FUEL_TANK"),
    overloadItems: list(wikiIncidentLists(DEFAULT_CONFIG).overloadItems.map(item)),
    jelly: actionName(lang, "green_jelly"),
    jellySkill: skillLink(lang, "electro_slime"),
    doorman: skillLink(lang, "doorman"),
    sabotage: actionName(lang, "sabotage"),
    sabotageDoor: actionName(lang, "sabotage_door"),
    report: actionName(lang, "report_equipment"),
    reportDoor: actionName(lang, "report_door"),
    reportPrice: price(amounts.reportAp),
    equipmentSensor: projectName(lang, "EQUIPMENT_SENSOR"),
    doorSensor: projectName(lang, "DOOR_SENSOR"),
    gravity: equipment("GRAVITY_SIMULATOR"),
    repair: actionName(lang, "repair"),
    repairPrice: price(amounts.repairAp),
    dirtinessHref: wikiUrl(lang, "mechanics", WIKI_DIRTINESS_PAGE),
    drone: npcLink(wikiUrl(lang, "npcs", "support_drone"), npcName(lang, "support_drone")),
    exampleName: equipmentName(lang, WIKI_REPAIR_EXAMPLE),
    failures: example.failures,
    technician: skillLink(lang, "engineer"),
    agent: skillLink(lang, "maintenance_agent"),
    tools: list(WIKI_REPAIR_TOOLS.map(item)),
    genius: gameText(lang, "status.genius"),
    determination: gameText(lang, "status.determination"),
    rubella: npcLink(wikiUrl(lang, "diseases", "rubella_disease"), diseaseName(lang, "rubella_disease")),
    reinforce: actionName(lang, "reinforce"),
    reinforcePrice: price(amounts.reinforceAp),
    metalScraps: item("metal_scraps"),
    plasticScraps: item("plastic_scraps"),
    shieldedIncidents: list(shieldedIncidents.map(incident)),
    dismantle: actionName(lang, "dismantle"),
  };
  const t = (key: string) => plain(`wiki.repair.${key}`, words);

  /** An incident goes by its own name, Sabotage by the action's, and the rest are worded. */
  const causeName = (cause: WikiBreakCause): string => {
    if (cause.incidents) return list(cause.incidents.map(incident));
    const name = cause.id === "sabotage" ? words.sabotage : t(`cause.${cause.id}`);
    return cause.mush ? `${name} ${plain("wiki.visibility.mushOnly")}` : name;
  };

  const steps: ChanceStep[] = [
    { step: t("stepBase"), factor: "", example: percent(lang, example.base) },
    { step: t("stepFailures"), factor: factorText(lang, factors.failure), example: percent(lang, example.afterFailures) },
    { step: t("stepTechnician"), factor: factorText(lang, factors.technician), example: percent(lang, example.asTechnician) },
    { step: t("stepTool"), factor: factorText(lang, factors.tool), example: percent(lang, example.withTool) },
  ];

  return {
    t,
    intro: [t("nothing"), t("costs")],
    causes: causes.map((cause): BreakCauseRow => ({ cause: causeName(cause), breaks: t(`breaks.${cause.id}`), seen: t(`seen.${cause.seen}`) })),
    breakage: [t("start"), t("destroyed")],
    find: ["findRoom", "findReport", "findItems", "findGravity", "findEquipmentSensor", "findDoorSensor"].map(t),
    repairing: ["repairWho", "repairDoor", "repairCost", "repairSeen", "repairDrone"].map(t),
    steps,
    chance: ["chanceStreak", "chanceOthers", "chanceGenius", "chanceDetermination", "chanceRubella"].map(t),
    points: ["pointsPay", "pointsGain", "pointsHold"].map(t),
    prevent: [
      ...["preventWho", "preventCost", "preventScrap", "preventHolds", "preventFortified", "preventNot", "preventSeen"].map(t),
      incidentWords(lang, translate).patchUp,
    ],
    incidents: wikiMechanicsIncidents(WIKI_REPAIR_PAGE).map(incident),
  };
}
