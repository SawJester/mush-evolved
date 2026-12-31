// The fire page's own words (#952): the three languages have the same strings with the same values, and every value is filled.

import { WIKI_LANGUAGES } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";
import { fireWords } from "../../../wiki/src/fire.ts";
import { fillText } from "../../../wiki/src/game.ts";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const fireKeys = (strings: Record<string, string>) => Object.keys(strings).filter((key) => key.startsWith("wiki.fire.")).sort();
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]))].sort();

/** Stands in for a page's `Astro.locals.t`. */
function translator(lang: string) {
  const strings = LANGS[lang]!;
  return ((key: string, values: Record<string, string> = {}) => fillText(strings[key] ?? key, values)) as never;
}

describe("the wiki's fire strings", () => {
  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(fireKeys(LANGS[lang]!)).toEqual(fireKeys(en));
      for (const key of fireKeys(en)) {
        expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders(LANGS.en![key]!));
      }
    }
  });

  for (const lang of WIKI_LANGUAGES) {
    it(`leave no value unfilled (${lang})`, () => {
      const { find, putOut, avoid, starts } = fireWords(lang, translator(lang));
      const lines = [find, putOut, avoid, starts].flatMap((section) => section.lines);
      expect(lines.length).toBeGreaterThan(10);
      expect(lines.filter((text) => /\{\{|undefined|\[object/.test(text))).toEqual([]);
    });
  }
});
