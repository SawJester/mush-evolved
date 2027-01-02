// The words of the incident pages (#949): names, links and sentences, with every number from `wikiIncidentNumbers`. The
// sentences are drawn by NpcText.astro (`[[href|label]]` links and `:token:` icons) and live in `wiki.incident.*`; what an
// incident leads to is hand-worded there, so a change to incidents.ts, breakage.ts, fire.ts, gravity.ts, ship.ts or
// botany.ts in `shared` must update them.
import {
  DEFAULT_CONFIG,
  ITEM_TYPES,
  WIKI_DIRTINESS_PAGE,
  WIKI_INCIDENTS,
  compareUrgency,
  wikiBreakableUrgency,
  wikiBreakables,
  wikiCharacterIncidents,
  wikiEquipmentUrl,
  wikiIncident,
  wikiIncidentCost,
  wikiIncidentLists,
  wikiIncidentMechanics,
  wikiIncidentNumbers,
  wikiIncidentResponse,
  wikiIncidentsUrl,
  wikiItemUrl,
  wikiLanguage,
  wikiSectorUrl,
  wikiUrl,
  type CharacterId,
  type IncidentId,
  type ItemTypeId,
  type ProjectId,
  type SkillId,
  type WikiIncidentUrgency,
} from "@mush2/shared";
import {
  actionName,
  diseaseName,
  equipmentName,
  gameText,
  incidentName,
  itemName,
  npcLink,
  percent,
  skillLink,
} from "./game.ts";
import { mechanicsLink } from "./mechanics.ts";
import { projectName, sectorName } from "./sectors.ts";
import { wikiStrings, type Translate } from "./wikiStrings.ts";

const numbers = wikiIncidentNumbers(DEFAULT_CONFIG);
const lists = wikiIncidentLists(DEFAULT_CONFIG);

/** The anchor of the table of what can break, on the equipment breakdown page. */
export const BREAKABLES_ANCHOR = "breakables";

/** The incidents whose page compares the two tanks. */
const TANK_INCIDENTS: readonly IncidentId[] = ["oxygen_leak", "fuel_leak"];

export interface IncidentPage {
  name: string;
  what: string;
  affects: string[];
  seen: string[];
  over?: string;
  now: string;
  later: string;
  tanks?: string;
  /** Links to the mechanics pages that explain how to respond. */
  respond?: string;
  urgency: string;
  /** The skills that help, or that none is needed. */
  responders: string[];
}

export interface BreakableRow {
  type: string;
  name: string;
  href: string;
  repairChance: string;
  urgency: string;
  now: string;
  later: string;
}

/** `translate` is the page's `Astro.locals.t`; a missing string fails the build instead of showing its key. */
export function incidentWords(lang: string, translate: Translate) {
  const list = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang)).format(names);
  const either = (names: readonly string[]) => new Intl.ListFormat(wikiLanguage(lang), { type: "disjunction" }).format(names);
  const item = (type: ItemTypeId) => npcLink(wikiItemUrl(lang, type), itemName(lang, type));
  const equipment = (type: string) => npcLink(wikiEquipmentUrl(lang, type), equipmentName(lang, type));
  const project = (id: ProjectId) => projectName(lang, id);

  const plain = wikiStrings(translate);

  const { chances, ...amounts } = numbers;
  const percents = Object.fromEntries(Object.entries(chances).map(([key, chance]) => [key, percent(lang, chance)]));
  const breakdownHref = `${wikiUrl(lang, "incidents", "equipment_breakdown")}#${BREAKABLES_ANCHOR}`;
  const words = {
    ...amounts,
    ...percents,
    channel: gameText(lang, "itrackie.tabs.announcements"),
    oxygenTank: equipment("OXYGEN_TANK"),
    fuelTank: equipment("FUEL_TANK"),
    chamber: equipment("COMBUSTION_CHAMBER_ACCESS"),
    plasmaShield: equipment("PLASMA_SHIELD"),
    hydropot: item("tree_pot"),
    microwave: item("microwave"),
    diseases: either(lists.diseases.map((id) => npcLink(wikiUrl(lang, "diseases", id), diseaseName(lang, id)))),
    sectors: either(lists.sectors.map((tag) => npcLink(wikiSectorUrl(lang, tag), sectorName(lang, tag)))),
    overloadItems: list(lists.overloadItems.map(item)),
    breakables: npcLink(breakdownHref, plain("wiki.incident.breakables")),
    sensors: project("QUANTUM_SENSORS"),
    gardenProjects: list((["HEAT_LAMP", "HYDROPONIC_INCUBATOR", "PARASITE_ELIM"] as const).map(project)),
    repair: actionName(lang, "repair"),
    dirtinessHref: wikiUrl(lang, "mechanics", WIKI_DIRTINESS_PAGE),
    verminHref: wikiUrl(lang, "npcs", "vermin"),
  };
  const t = (key: string, values: Record<string, unknown> = {}) => plain(`wiki.incident.${key}`, { ...words, ...values });

  const name = (id: IncidentId) => incidentName(lang, id);
  const link = (id: IncidentId) => npcLink(wikiUrl(lang, "incidents", id), name(id));

  const urgencyLabel = (urgency: WikiIncidentUrgency) => t(`urgency.${urgency}`);
  const helpfulSkills = (skills: readonly SkillId[]) => t("helpfulSkills", { skills: list(skills.map((skill) => skillLink(lang, skill))) });

  const page = (id: IncidentId): IncidentPage => {
    const incident = wikiIncident(id);
    const { urgency, skills } = wikiIncidentResponse(id);
    const mechanics = wikiIncidentMechanics(id).map((mechanic) => mechanicsLink(lang, mechanic, plain));
    // A fire's own page says how to fight it: the mechanics page only covers what it breaks.
    const respondKey = id === "fire" ? "mechanicsFire" : "mechanics";
    return {
      name: name(id),
      what: t(`what.${id}`),
      affects: [t(`affects.${incident.affects}`), t(`mush.${incident.mush}`)],
      seen: incident.seen.map((line) => t(`seen.${line}`)),
      ...(incident.over && { over: t("over") }),
      now: t(`now.${id}`),
      later: t(`later.${id}`),
      ...(TANK_INCIDENTS.includes(id) && { tanks: t("tanks") }),
      ...(mechanics.length > 0 && { respond: t(respondKey, { pages: list(mechanics) }) }),
      urgency: urgencyLabel(urgency),
      responders: [t("anyone"), ...(skills.length > 0 ? [helpfulSkills(skills)] : [])],
    };
  };

  /** Every incident, most urgent first then by name, each summed up in one paragraph (who it hits, what happens, what follows). */
  const overview = () => {
    const rows = WIKI_INCIDENTS.map((id) => {
      const { urgency, skills } = wikiIncidentResponse(id);
      return {
        name: name(id),
        link: link(id),
        short: t(`short.${id}`),
        level: urgency,
        urgency: urgencyLabel(urgency),
        cost: t("cost", { cost: wikiIncidentCost(DEFAULT_CONFIG, id) }),
        skills: skills.length > 0 ? helpfulSkills(skills) : t("anyone"),
      };
    });
    return rows.sort((a, b) => compareUrgency(a.level, b.level) || a.name.localeCompare(b.name, lang));
  };

  /** The incidents a character's skills help with, most urgent first. */
  const ofCharacter = (id: CharacterId) =>
    wikiCharacterIncidents(id).map((incident) => ({
      link: link(incident.id),
      urgency: urgencyLabel(incident.urgency),
      skills: helpfulSkills(incident.skills),
    }));

  /** Every piece of equipment that can break, most urgent first, then by name. */
  const breakables = (): BreakableRow[] =>
    wikiBreakables(DEFAULT_CONFIG)
      .map(({ type, repairChance }) => ({
        type,
        name: equipmentName(lang, type),
        href: wikiEquipmentUrl(lang, type),
        repairChance: percent(lang, repairChance),
        urgency: urgencyLabel(wikiBreakableUrgency(type)),
        now: t(`broken.${type}.now`),
        later: t(`broken.${type}.later`),
      }))
      .sort((a, b) => compareUrgency(wikiBreakableUrgency(a.type), wikiBreakableUrgency(b.type)) || a.name.localeCompare(b.name, lang));

  /** The items a breakdown can pick: those left broken, then those it destroys. */
  const breakableItems = (): string[] => {
    const destroyed = lists.breakdownItems.filter((type) => ITEM_TYPES[type].isDestroyedWhenBroken);
    const broken = lists.breakdownItems.filter((type) => !destroyed.includes(type));
    return [t("breakableItems", { items: list(broken.map(item)) }), ...destroyed.map((type) => t("breakableShell", { item: item(type) }))];
  };

  const seeOverview = t("seeOverview", { page: npcLink(wikiIncidentsUrl(lang), t("all")) });
  const patchUp = t("patchUp", { project: project("BRIC_BROC") });

  return { t, page, overview, ofCharacter, breakables, breakableItems, seeOverview, patchUp };
}
