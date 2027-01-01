// The Dirtiness page's words (#911): the three languages have the same strings with the same values to fill in, and
// every value is filled.

import { WIKI_LANGUAGES } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { dirtinessWords } from "../../../wiki/src/dirtiness.ts";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";
import { fillText } from "../../../wiki/src/game.ts";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const dirtinessKeys = (strings: Record<string, string>) => Object.keys(strings).filter((key) => key.startsWith("wiki.dirtiness.")).sort();
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]))].sort();

/** Stands in for a page's `Astro.locals.t`. */
const translator = (lang: string) => ((key: string, values: Record<string, string> = {}) => fillText(LANGS[lang]![key] ?? key, values)) as never;

/** Every string inside a value, however deep. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(texts);
  return [];
}

describe("the wiki's dirtiness strings", () => {
  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(dirtinessKeys(LANGS[lang]!)).toEqual(dirtinessKeys(en));
      for (const key of dirtinessKeys(en)) {
        expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders(LANGS.en![key]!));
      }
    }
  });

  for (const lang of WIKI_LANGUAGES) {
    it(`leave no value unfilled (${lang})`, () => {
      const all = texts(dirtinessWords(lang, translator(lang)));
      expect(all.length).toBeGreaterThan(40);
      expect(all.filter((text) => /\{\{|undefined|\[object/.test(text))).toEqual([]);
    });
  }
});
