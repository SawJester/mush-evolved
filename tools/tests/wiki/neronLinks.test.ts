// Every page a NERON announcement can link to (#959) is one the wiki builds, in every language. The pages are the wiki's
// own route files and the id lists their `getStaticPaths` use.

import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  EQUIPMENT_TYPES,
  ITEM_TYPES,
  NERON_MESSAGE_KEYS,
  neronWikiPage,
  REBEL_BASES,
  TITLE_IDS,
  WIKI_INCIDENTS,
  WIKI_LANGUAGES,
  WIKI_NPC_IDS,
  WIKI_TITLE_PAGES,
} from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { equipmentPages, itemPages } from "../../../wiki/src/game.ts";

const ROUTES = join(import.meta.dirname, "../../../wiki/src/pages/[lang]");

const PAGE_IDS: Record<string, readonly string[]> = {
  incidents: WIKI_INCIDENTS,
  equipment: equipmentPages.map((page) => page.slug),
  items: itemPages,
  titles: WIKI_TITLE_PAGES,
  npcs: WIKI_NPC_IDS,
  rebel_bases: REBEL_BASES.map((base) => base.toLowerCase()),
};

/** Every set of params that changes a link: each equipment type, item type, title and rebel base. */
const PARAMS = [
  ...Object.keys(EQUIPMENT_TYPES).map((equipment) => ({ equipment })),
  ...Object.keys(ITEM_TYPES).map((item) => ({ item })),
  ...TITLE_IDS.map((title) => ({ title })),
  ...REBEL_BASES.map((base) => ({ base })),
];

function isBuilt(url: string, lang: string): boolean {
  const [path] = url.split("#");
  const match = /^\/wiki\/(\w+)\/(\w+)\/(?:([\w-]+)\/)?$/.exec(path!);
  if (!match || match[1] !== lang) return false;
  const [, , section, id] = match;
  if (id === undefined) return existsSync(join(ROUTES, section!, "index.astro"));
  return existsSync(join(ROUTES, section!, "[id].astro")) && (PAGE_IDS[section!] ?? []).includes(id);
}

describe("the wiki pages NERON's announcements link to", () => {
  for (const lang of WIKI_LANGUAGES) {
    it(`all exist (${lang})`, () => {
      const urls = new Set<string>();
      for (const key of NERON_MESSAGE_KEYS) {
        for (const params of PARAMS) {
          const page = neronWikiPage(lang, key, params);
          if (page) urls.add(page.url);
        }
      }
      expect(urls.size).toBeGreaterThan(50);
      expect([...urls].filter((url) => !isBuilt(url, lang))).toEqual([]);
    });
  }
});
