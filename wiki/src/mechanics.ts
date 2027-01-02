// The mechanics pages' names and links, for the sidebar and for the pages that link to them.
import { wikiUrl, type WikiMechanicsPage } from "@mush2/shared";
import { npcLink } from "./game.ts";

/** Each page's title, as a wiki string. */
const TITLE_KEYS: Readonly<Record<WikiMechanicsPage, string>> = {
  action_visibility: "wiki.visibility.title",
  botany: "wiki.botany.title",
  dirtiness: "wiki.dirtiness.title",
  mush_selection: "wiki.selection.title",
  repair: "wiki.repair.title",
};

export const mechanicsTitle = (page: WikiMechanicsPage, t: (key: string) => string): string => t(TITLE_KEYS[page]);

/** A link to a mechanics page inside a sentence that NpcText.astro draws. */
export const mechanicsLink = (lang: string, page: WikiMechanicsPage, t: (key: string) => string): string =>
  npcLink(wikiUrl(lang, "mechanics", page), mechanicsTitle(page, t));
