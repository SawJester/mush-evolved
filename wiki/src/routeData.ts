// Adds the generated pages (#679) to Starlight's sidebar. Starlight builds the sidebar from the page folders of the
// `docs` collection, which the generated pages are not in, so this appends one group per section, listed from the
// same `shared` tables the pages are made from: a new character, skill or item shows up with no list to edit.
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";
import { REBEL_BASES, WIKI_INCIDENTS, WIKI_MECHANICS_PAGES, WIKI_NPC_IDS, WIKI_RESEARCH_IDS, WIKI_SECTORS, WIKI_TITLE_PAGES, wikiDiseasesUrl, wikiIncidentsUrl, wikiLanguage, wikiMushSkillsUrl, wikiNpcsUrl, wikiPlantsUrl, wikiRebelBasesUrl, wikiRebelBaseUrl, wikiResearchSlug, wikiResearchUrl, wikiRoomsUrl, wikiSectorsUrl, wikiTitlesUrl, wikiUrl, type WikiSection } from "@mush2/shared";
import { characters, DISEASE_GROUPS, diseaseFacts, diseaseName, diseasePages, equipmentName, equipmentPages, gameText, incidentName, itemPageTitle, itemPages, mushSkills, npcName, rebelBaseName, researchName, roomName, roomPages, skillName, skills, titleName } from "./game.ts";
import { mechanicsTitle } from "./mechanics.ts";
import { sectionLabel } from "./sections.ts";
import { sectorName } from "./sectors.ts";

type Entry = { id: string; label: string };

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const lang = wikiLanguage(route.lang);
  const path = context.url.pathname;
  const t = (key: string) => context.locals.t(key as never) as string;
  const group = (label: string, section: WikiSection, entries: Entry[]) => ({
    type: "group" as const,
    label,
    // The diseases section has three groups and the skills section two, so each of those opens only on one of its own pages.
    collapsed: section === "diseases" || section === "skills" ? !entries.some(({ id }) => path === wikiUrl(lang, section, id)) : !path.includes(`/${section}/`),
    badge: undefined,
    entries: entries
      .map(({ id, label }) => {
        const href = wikiUrl(lang, section, id);
        return { type: "link" as const, label, href, isCurrent: path === href, badge: undefined, attrs: {} };
      })
      .sort((a, b) => a.label.localeCompare(b.label, lang)),
  });
  const sectionGroup = (section: WikiSection, entries: Entry[]) => group(sectionLabel(lang, section, t), section, entries);
  const items = sectionGroup("items", itemPages.map((id) => ({ id, label: itemPageTitle(lang, id, t) })));
  // The Plants page, the one generated page outside a per-ID section, at the end of the Items group.
  const plants = wikiPlantsUrl(lang);
  items.entries.push({ type: "link", label: t("wiki.plants"), href: plants, isCurrent: path === plants, badge: undefined, attrs: {} });
  if (path === plants) items.collapsed = false;
  const rooms = sectionGroup("rooms", roomPages.map(({ slug, room }) => ({ id: slug, label: roomName(lang, room) })));
  // The ship map sits on its own under Patch notes, the last of Starlight's own links (owner, 2026-12-25).
  const map = wikiRoomsUrl(lang);
  // Each kind's overview page, first in its group, which it opens.
  const diseaseGroups = DISEASE_GROUPS.map(({ kind, label }) => {
    const g = group(t(label), "diseases", diseasePages.filter((id) => diseaseFacts(id).kind === kind).map((id) => ({ id, label: diseaseName(lang, id) })));
    const overview = wikiDiseasesUrl(lang, kind);
    g.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: overview, isCurrent: path === overview, badge: undefined, attrs: {} });
    if (path === overview) g.collapsed = false;
    return g;
  });
  // The Mush skills (#901), in the skills section too, apart from the human ones.
  const mush = group(gameText(lang, "skills.mushToggle")!, "skills", mushSkills.map((id) => ({ id, label: skillName(lang, id) })));
  const mushOverview = wikiMushSkillsUrl(lang);
  mush.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: mushOverview, isCurrent: path === mushOverview, badge: undefined, attrs: {} });
  if (path === mushOverview) mush.collapsed = false;
  const npcs = sectionGroup("npcs", WIKI_NPC_IDS.map((id) => ({ id, label: npcName(lang, id) })));
  const npcsOverview = wikiNpcsUrl(lang);
  npcs.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: npcsOverview, isCurrent: path === npcsOverview, badge: undefined, attrs: {} });
  const sectors = sectionGroup("sectors", WIKI_SECTORS.map((tag) => ({ id: tag.toLowerCase(), label: sectorName(lang, tag) })));
  const sectorsOverview = wikiSectorsUrl(lang);
  sectors.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: sectorsOverview, isCurrent: path === sectorsOverview, badge: undefined, attrs: {} });
  const titles = sectionGroup("titles", WIKI_TITLE_PAGES.map((id) => ({ id, label: titleName(lang, id) })));
  const titlesOverview = wikiTitlesUrl(lang);
  titles.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: titlesOverview, isCurrent: path === titlesOverview, badge: undefined, attrs: {} });
  const research = sectionGroup("research", WIKI_RESEARCH_IDS.map((id) => ({ id: wikiResearchSlug(id), label: researchName(lang, id) })));
  const researchOverview = wikiResearchUrl(lang);
  research.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: researchOverview, isCurrent: path === researchOverview, badge: undefined, attrs: {} });
  const incidents = sectionGroup("incidents", WIKI_INCIDENTS.map((id) => ({ id, label: incidentName(lang, id) })));
  const incidentsOverview = wikiIncidentsUrl(lang);
  incidents.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: incidentsOverview, isCurrent: path === incidentsOverview, badge: undefined, attrs: {} });
  const rebels = sectionGroup("rebel_bases", REBEL_BASES.map((id) => ({ id: id.toLowerCase(), label: rebelBaseName(lang, id) })));
  // In the order they call, not by name.
  const callingOrder = REBEL_BASES.map((id) => wikiRebelBaseUrl(lang, id));
  rebels.entries.sort((a, b) => callingOrder.indexOf(a.href) - callingOrder.indexOf(b.href));
  const rebelsOverview = wikiRebelBasesUrl(lang);
  rebels.entries.unshift({ type: "link", label: t("wiki.diseasesOverview"), href: rebelsOverview, isCurrent: path === rebelsOverview, badge: undefined, attrs: {} });
  route.sidebar.push(
    { type: "link", label: gameText(lang, "minimap.title")!, href: map, isCurrent: path === map, badge: undefined, attrs: {} },
    sectionGroup("characters", characters.map((c) => ({ id: c.id, label: c.name }))),
    sectionGroup("skills", skills.map((id) => ({ id, label: skillName(lang, id) }))),
    mush,
    titles,
    research,
    sectionGroup("mechanics", WIKI_MECHANICS_PAGES.map((id) => ({ id, label: mechanicsTitle(id, t) }))),
    incidents,
    items,
    sectionGroup("equipment", equipmentPages.map(({ slug, type }) => ({ id: slug, label: equipmentName(lang, type) }))),
    rooms,
    sectors,
    rebels,
    npcs,
    // Diseases, disorders and injuries share the diseases section, one group each, open only on its own pages.
    ...diseaseGroups,
  );
});
