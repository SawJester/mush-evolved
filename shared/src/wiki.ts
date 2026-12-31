// Wiki URLs (#678). The wiki is a static Starlight site (the `wiki` package) served from the game's own Worker under
// `/wiki/`. Every page that the game can link to is keyed on a stable game ID, never a display name, so renaming or
// translating something never changes its URL. The game and the wiki's page generators build URLs only through
// `wikiUrl`, so the scheme lives here alone.

import { ALIEN_FRUIT_ITEMS, DRUG_ITEMS, HYBRID_FRUIT_ITEMS } from "./itemIds.ts";
import { LOBBY_LANGUAGES, type LobbyLanguage } from "./lobby.ts";
import type { RebelBaseId } from "./rebelBases.ts";
import { INNATE_MUSH_SKILLS, isSkill, PICKABLE_MUSH_SKILLS, type MushSkillId } from "./skills.ts";

/** Where the wiki is served, on the game's own origin. Matches `base` in `wiki/astro.config.mjs`. */
export const WIKI_BASE = "/wiki";

/** The wiki's languages: the game's. English is the default and the fallback for untranslated pages. */
export const WIKI_LANGUAGES: readonly LobbyLanguage[] = LOBBY_LANGUAGES;
export const WIKI_DEFAULT_LANGUAGE: LobbyLanguage = "en";

/** The kinds of game thing with one page per ID. The folder of the same name under each language holds them. */
export const WIKI_SECTIONS = ["characters", "skills", "items", "equipment", "diseases", "rooms", "npcs", "titles", "research", "mechanics", "sectors", "incidents", "rebel_bases"] as const;
export type WikiSection = (typeof WIKI_SECTIONS)[number];

/** IDs are used as URL path segments as they are: lower-case letters, digits, `_` and `-`. */
const ID_PATTERN = /^[a-z0-9_-]+$/;
/** Release tags used as patch-notes section headings (`YYYY.MM.DD`, optionally `.2`, `.3`, ...). */
const RELEASE_ANCHOR_PATTERN = /^[0-9]+(?:\.[0-9]+)*$/;

/** The wiki's language for a game language: the language itself when the wiki has it, otherwise English. */
export function wikiLanguage(lang: string): LobbyLanguage {
  return (WIKI_LANGUAGES as readonly string[]).includes(lang) ? (lang as LobbyLanguage) : WIKI_DEFAULT_LANGUAGE;
}

/** The wiki's home page in a language. */
export function wikiHomeUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/`;
}

/**
 * The heading anchor Starlight (`github-slugger`) generates for a release-tag heading (`## 2026.12.15.2` →
 * `202612152`, stripping dots).
 */
export function patchNotesAnchor(release: string): string {
  if (!RELEASE_ANCHOR_PATTERN.test(release)) {
    throw new Error(`patchNotesAnchor: not a release tag: ${JSON.stringify(release)}`);
  }
  return release.replaceAll(".", "");
}

/** The patch-notes page in a language, optionally anchored to a release's section (#720). */
export function wikiPatchNotesUrl(lang: string, release?: string): string {
  const base = `${WIKI_BASE}/${wikiLanguage(lang)}/patch-notes/`;
  return release ? `${base}#${patchNotesAnchor(release)}` : base;
}

/**
 * The page for one game thing, e.g. `wikiUrl("fr", "items", "blaster")` is `/wiki/fr/items/blaster/`. The trailing
 * slash is the form the static build serves without a redirect. A page not yet translated still exists at its
 * French or Spanish URL, showing the English text with a notice (Starlight's fallback), so this never points at a 404
 * for a page that exists in English.
 */
export function wikiUrl(lang: string, section: WikiSection, id: string): string {
  if (!ID_PATTERN.test(id)) throw new Error(`wikiUrl: not a wiki page id: ${JSON.stringify(id)}`);
  return `${WIKI_BASE}/${wikiLanguage(lang)}/${section}/${id}/`;
}

/**
 * Item families shown on one page each (#680), since what tells their members apart (a drug's effects, a fruit's, a
 * hybrid's) is drawn per game. The page's id is the group's key; each member has an anchor of its own id on it.
 */
export const WIKI_ITEM_GROUPS = { drug: DRUG_ITEMS, alien_fruit: ALIEN_FRUIT_ITEMS, hybrid: HYBRID_FRUIT_ITEMS } as const;
export type WikiItemGroup = keyof typeof WIKI_ITEM_GROUPS;

/** The group page an item type is shown on, or undefined for a type with a page of its own. */
export function wikiItemGroup(type: string): WikiItemGroup | undefined {
  return (Object.keys(WIKI_ITEM_GROUPS) as WikiItemGroup[]).find((g) => (WIKI_ITEM_GROUPS[g] as readonly string[]).includes(type));
}

/** An item type's wiki page: its own, or its group's anchored at it (`/wiki/en/items/alien_fruit/#fruit05`). */
export function wikiItemUrl(lang: string, type: string): string {
  const group = wikiItemGroup(type);
  return group ? `${wikiUrl(lang, "items", group)}#${type}` : wikiUrl(lang, "items", type);
}

/** The Plants page (#680), optionally anchored at a species (`#fruit05`). The hybrids share one section, `#hybrid`. */
export function wikiPlantsUrl(lang: string, species?: string): string {
  if (species !== undefined && !ID_PATTERN.test(species)) throw new Error(`wikiPlantsUrl: not a species id: ${JSON.stringify(species)}`);
  const place = species !== undefined && wikiItemGroup(species) === "hybrid" ? "hybrid" : species;
  const anchor = place === undefined ? "" : `#${place}`;
  return `${WIKI_BASE}/${wikiLanguage(lang)}/plants/${anchor}`;
}

/**
 * The overview page of one kind of ailment: how it is caught and treated, with a table. Diseases at the section's root
 * (`/wiki/en/diseases/`), disorders and injuries under it (`/wiki/en/diseases/disorders/`), next to the per-id pages.
 */
export function wikiDiseasesUrl(lang: string, kind: "disease" | "disorder" | "injury" = "disease"): string {
  const sub = kind === "disorder" ? "disorders/" : kind === "injury" ? "injuries/" : "";
  return `${WIKI_BASE}/${wikiLanguage(lang)}/diseases/${sub}`;
}

/**
 * An equipment type's page slug (#680): its id lower-cased (`ASTRO_MODULE` → `astro_module`), since equipment ids are
 * upper-case and URL path segments here are not.
 */
export function wikiEquipmentSlug(type: string): string {
  return type.toLowerCase();
}

/** An equipment type's wiki page, e.g. `/wiki/en/equipment/astro_module/`. */
export function wikiEquipmentUrl(lang: string, type: string): string {
  return wikiUrl(lang, "equipment", wikiEquipmentSlug(type));
}

/** The Mush skills with a page (#901): every one a player can have in a game, so not the disabled ones. */
export const WIKI_MUSH_SKILLS: readonly MushSkillId[] = [...PICKABLE_MUSH_SKILLS, ...INNATE_MUSH_SKILLS];

/** Whether a skill, human or Mush, has a page. */
export function hasWikiSkillPage(id: string): boolean {
  return isSkill(id) || (WIKI_MUSH_SKILLS as readonly string[]).includes(id);
}

/** The Mush skills overview page (#901): every Mush skill, and how a Mush gets them. */
export function wikiMushSkillsUrl(lang: string): string {
  return wikiUrl(lang, "skills", "mush");
}

/** A room's page slug (#850): its id lower-cased, like an equipment type's (`SICK_BAY` → `sick_bay`). */
export function wikiRoomSlug(room: string): string {
  return room.toLowerCase();
}

/** A room's wiki page, e.g. `/wiki/en/rooms/sick_bay/`. Only the Daedalus' own rooms have one (`WIKI_ROOMS`). */
export function wikiRoomUrl(lang: string, room: string): string {
  return wikiUrl(lang, "rooms", wikiRoomSlug(room));
}

/** The Rooms page: the clickable map of the ship and the list of its rooms. */
export function wikiRoomsUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/rooms/`;
}

/** A planet sector's page (#892), at its tag lower-cased, e.g. `/wiki/en/sectors/fruit_trees/`. */
export function wikiSectorUrl(lang: string, tag: string): string {
  return wikiUrl(lang, "sectors", tag.toLowerCase());
}

/** The expedition sectors overview page (#892): every sector, and what is tied to none of them. */
export function wikiSectorsUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/sectors/`;
}

/** The NPCs overview page (#893): the list of NPCs and what they share. */
export function wikiNpcsUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/npcs/`;
}

/** The ship titles overview page (#904): what the three titles do and how they are handed out. */
export function wikiTitlesUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/titles/`;
}

/** The incidents overview page (#949): every incident, with what it costs the crew if nobody responds. */
export function wikiIncidentsUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/incidents/`;
}

/** A rebel base's page (#900), at its id lower-cased, e.g. `/wiki/en/rebel_bases/luyten_ceti/`. */
export function wikiRebelBaseUrl(lang: string, base: RebelBaseId): string {
  return wikiUrl(lang, "rebel_bases", base.toLowerCase());
}

/** The rebel bases overview page (#900): how decoding works, and every base in the order they call. */
export function wikiRebelBasesUrl(lang: string): string {
  return `${WIKI_BASE}/${wikiLanguage(lang)}/rebel_bases/`;
}
