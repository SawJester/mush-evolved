// The rebel base pages' words (#900): the three languages have the same strings, with the same values to fill in, and
// every base has its name, effect and message in the game's own.

import { DEFAULT_CONFIG, WIKI_LANGUAGES, wikiRebelBases } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";
import { rebelBaseEffect, rebelBaseMessage, rebelBaseName } from "../../../wiki/src/game.ts";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const rebelKeys = (strings: Record<string, string>) => Object.keys(strings).filter((key) => key.startsWith("wiki.rebel")).sort();
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]))].sort();

describe("the wiki's rebel base strings", () => {
  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(rebelKeys(LANGS[lang]!)).toEqual(rebelKeys(en));
      for (const key of rebelKeys(en)) {
        expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders(LANGS.en![key]!));
      }
    }
  });

  it("cover every base", () => {
    for (const lang of WIKI_LANGUAGES) {
      for (const { id, lasts } of wikiRebelBases(DEFAULT_CONFIG)) {
        expect(LANGS[lang]![`wiki.rebel.lasts.${lasts}`], `${lang} ${lasts}`).toBeTruthy();
        expect(rebelBaseName(lang, id), `${lang} ${id}`).not.toBe(id);
        expect(rebelBaseEffect(lang, id), `${lang} ${id}`).not.toMatch(/^$|\{\{/);
        expect(rebelBaseMessage(lang, id), `${lang} ${id}`).toBeTruthy();
      }
    }
  });

  it("give Wolf's glory from the rules", () => {
    for (const lang of WIKI_LANGUAGES) expect(rebelBaseEffect(lang, "WOLF")).toContain(String(DEFAULT_CONFIG.glory.REBEL_WOLF.points));
  });
});
