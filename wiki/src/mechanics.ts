// The mechanics pages' names and links, for the sidebar and for the pages that link to them.
import { wikiUrl, type WikiMechanicsPage } from "@mush2/shared";
import { npcLink } from "./game.ts";

/** Each page's title, as a wiki string. */
const TITLE_KEYS: Readonly<Record<WikiMechanicsPage, string>> = {
  action_visibility: "wiki.visibility.title",
  botany: "wiki.botany.title",
  combat: "wiki.combat.title",
  dirtiness: "wiki.dirtiness.title",
  mush_selection: "wiki.selection.title",
  repair: "wiki.repair.title",
};

export const mechanicsTitle = (page: WikiMechanicsPage, t: (key: string) => string): string => t(TITLE_KEYS[page]);

/** A link to a mechanics page inside a sentence that NpcText.astro draws. */
export const mechanicsLink = (lang: string, page: WikiMechanicsPage, t: (key: string) => string): string =>
  npcLink(wikiUrl(lang, "mechanics", page), mechanicsTitle(page, t));

/** Words in the game's English text that a mechanics page explains. */
const MENTIONS: readonly { page: WikiMechanicsPage; words: RegExp }[] = [
  { page: "action_visibility", words: /\((Secret|Private)\)|\bcovert\b/i },
  { page: "dirtiness", words: /\bdirty\b/i },
];

/** The mechanics pages a game text calls for. Pass the English text whatever the page's language, and no flavour text. */
export const mentionedMechanics = (englishText: string): WikiMechanicsPage[] =>
  MENTIONS.filter(({ words }) => words.test(englishText)).map(({ page }) => page);
