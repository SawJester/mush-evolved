// Wiki URLs (#678). The wiki is a static Starlight site (the `wiki` package) served from the game's own Worker under
// `/wiki/`. Every page that the game can link to is keyed on a stable game ID, never a display name, so renaming or
// translating something never changes its URL. The game and the wiki's page generators build URLs only through
// `wikiUrl`, so the scheme lives here alone.

import { LOBBY_LANGUAGES, type LobbyLanguage } from "./lobby.ts";

/** Where the wiki is served, on the game's own origin. Matches `base` in `wiki/astro.config.mjs`. */
export const WIKI_BASE = "/wiki";

/** The wiki's languages: the game's. English is the default and the fallback for untranslated pages. */
export const WIKI_LANGUAGES: readonly LobbyLanguage[] = LOBBY_LANGUAGES;
export const WIKI_DEFAULT_LANGUAGE: LobbyLanguage = "en";

/** The kinds of game thing with one page per ID. The folder of the same name under each language holds them. */
export const WIKI_SECTIONS = ["characters", "skills", "items", "equipment"] as const;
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
