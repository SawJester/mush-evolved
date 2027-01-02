// The icon beside each sidebar entry, from the game's own art (Mush/, CC BY-NC-SA 4.0): the picture the entry's page
// shows, or the icon the game uses for that subject; the owner chose the rest (2026-12-28). Looked up by link, so a page
// Starlight lists itself and one `routeData.ts` adds work the same way. An entry with no icon here (equipment and rooms,
// which have no small art, and the corpse) is drawn without one.
import type { StarlightRouteData } from "@astrojs/starlight/route-data";
import { isWikiHostile, WIKI_ACTION_VISIBILITY_PAGE, WIKI_BASE, WIKI_BOTANY_PAGE, WIKI_COMBAT_PAGE, WIKI_DIRTINESS_PAGE, WIKI_MUSH_SELECTION_PAGE, WIKI_REPAIR_PAGE, type ItemTypeId, type RebelBaseId, type TitleId } from "@mush2/shared";
import { BROKEN_ICON, bustIcon, CREW_ICONS, INFO_ICON, MUSH_ICON, planetTagIcon, REBEL_BASE_ICONS, RECENT_ICON, RESEARCH_CARDS, RESOURCE_ICONS, SEEN_ICON, SETTINGS_ICON, SHIP_RESOURCE_ICONS, SIGNAL_KIND_ICONS, skillIcon, STATUS_ICON_FILES, statusIcon, TAB_ICONS, TITLE_ICONS, WIKI_ICON } from "../../web/src/art/assets.ts";
import { character, diseasePages, itemIcon, itemPageIcon } from "./game.ts";

export type SidebarEntry = StarlightRouteData["sidebar"][number];

export interface SidebarIcon {
  /** An icon's URL, or with `card` a research card's, of which only the picture shows. */
  src?: string | undefined;
  card?: boolean;
  /** A hostile NPC's kind, drawn by its class in npc-sprites.css. */
  hostile?: string;
}

// Icons the game itself doesn't use.
const own = import.meta.glob<string>("../../Mush/www/img/icons/ui/{calendar,cat,pa_comp,page}.png", { eager: true, query: "?url", import: "default" });
const ownIcon = (name: string) => own[`../../Mush/www/img/icons/ui/${name}.png`];

/** A section's group. */
const SECTION_ICONS: Readonly<Record<string, string | undefined>> = {
  characters: CREW_ICONS.alive,
  skills: TAB_ICONS.books,
  titles: TITLE_ICONS.commander,
  research: TAB_ICONS.research,
  mechanics: SETTINGS_ICON,
  items: TAB_ICONS.inventory,
  equipment: ownIcon("pa_comp"),
  rooms: TAB_ICONS.roomLog,
  sectors: TAB_ICONS.astrophysics,
  npcs: ownIcon("cat"),
  incidents: SHIP_RESOURCE_ICONS.alerts,
  rebel_bases: SIGNAL_KIND_ICONS.rebel,
};

/** The groups that share a section (the Mush skills, the three disease groups), by their first link (each one's overview page). */
const SHARED_SECTION_ICONS: Readonly<Record<string, string | undefined>> = {
  "skills/mush": MUSH_ICON,
  diseases: STATUS_ICON_FILES["disease"],
  "diseases/disorders": STATUS_ICON_FILES["psy_disease"],
  "diseases/injuries": STATUS_ICON_FILES["hurt"],
};

const OVERVIEW_ICON = TAB_ICONS.globalLog;

/** Single pages, by their path after the language ("" is the home page). */
const PAGE_ICONS: Readonly<Record<string, string | undefined>> = {
  "": WIKI_ICON,
  about: INFO_ICON,
  "changes-from-emush": RECENT_ICON,
  "patch-notes": ownIcon("calendar"),
  rooms: ownIcon("page"),
  plants: TAB_ICONS.botany,
  [`mechanics/${WIKI_ACTION_VISIBILITY_PAGE}`]: SEEN_ICON,
  [`mechanics/${WIKI_BOTANY_PAGE}`]: TAB_ICONS.botany,
  [`mechanics/${WIKI_COMBAT_PAGE}`]: RESOURCE_ICONS.shoot,
  [`mechanics/${WIKI_DIRTINESS_PAGE}`]: statusIcon("dirty"),
  [`mechanics/${WIKI_MUSH_SELECTION_PAGE}`]: MUSH_ICON,
  [`mechanics/${WIKI_REPAIR_PAGE}`]: BROKEN_ICON,
  titles: OVERVIEW_ICON,
  research: OVERVIEW_ICON,
  sectors: OVERVIEW_ICON,
  npcs: OVERVIEW_ICON,
  incidents: OVERVIEW_ICON,
  rebel_bases: OVERVIEW_ICON,
  diseases: OVERVIEW_ICON,
  "skills/mush": OVERVIEW_ICON,
  "diseases/disorders": OVERVIEW_ICON,
  "diseases/injuries": OVERVIEW_ICON,
};

/** A section's pages, by ID. */
const ENTRY_ICONS: Readonly<Record<string, (id: string) => SidebarIcon>> = {
  characters: (id) => ({ src: bustIcon(character(id)?.id) }),
  skills: (id) => ({ src: skillIcon(id) }),
  titles: (id) => ({ src: TITLE_ICONS[id as TitleId] }),
  research: (id) => ({ src: RESEARCH_CARDS[id], card: true }),
  items: (id) => ({ src: itemPageIcon(id) }),
  sectors: (id) => ({ src: planetTagIcon(id) }),
  rebel_bases: (id) => ({ src: REBEL_BASE_ICONS[id.toUpperCase() as RebelBaseId] }),
  npcs: (id) => (isWikiHostile(id) ? { hostile: id } : { src: itemIcon(id as ItemTypeId) }),
  diseases: (id) => ({ src: diseasePages.includes(id) ? statusIcon(id) : undefined }),
};

/** `/wiki/fr/items/blaster/` → `items/blaster`. */
const pagePath = (href: string) => href.slice(WIKI_BASE.length).split("/").filter(Boolean).slice(1).join("/");

export function sidebarIcon(entry: SidebarEntry): SidebarIcon | undefined {
  if (entry.type === "group") {
    const first = entry.entries[0];
    if (first?.type !== "link") return undefined;
    const path = pagePath(first.href);
    return { src: SHARED_SECTION_ICONS[path] ?? SECTION_ICONS[path.split("/")[0]!] };
  }
  const path = pagePath(entry.href);
  if (path in PAGE_ICONS) return { src: PAGE_ICONS[path] };
  const [section, id] = path.split("/");
  return id ? ENTRY_ICONS[section!]?.(id) : undefined;
}
