// The Breakage and repair page's words (#951): the three languages have the same strings with the same values to fill in,
// every value is filled, and the page and its incidents link to each other.

import { WIKI_INCIDENTS, WIKI_LANGUAGES, WIKI_REPAIR_PAGE, wikiMechanicsIncidents, wikiUrl } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { repairWords } from "../../../wiki/src/repair.ts";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";
import { fillText } from "../../../wiki/src/game.ts";
import { incidentWords } from "../../../wiki/src/incidents.ts";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const repairKeys = (strings: Record<string, string>) => Object.keys(strings).filter((key) => key.startsWith("wiki.repair.")).sort();
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]))].sort();

/** Stands in for a page's `Astro.locals.t`. */
const translator = (lang: string) => ((key: string, values: Record<string, string> = {}) => fillText(LANGS[lang]![key] ?? key, values)) as never;

/** Every string inside a value, however deep. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(texts);
  return [];
}

describe("the wiki's repair strings", () => {
  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(repairKeys(LANGS[lang]!)).toEqual(repairKeys(en));
      for (const key of repairKeys(en)) {
        expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders(LANGS.en![key]!));
      }
    }
  });

  for (const lang of WIKI_LANGUAGES) {
    it(`leave no value unfilled (${lang})`, () => {
      const all = texts(repairWords(lang, translator(lang)));
      expect(all.length).toBeGreaterThan(40);
      expect(all.filter((text) => /\{\{|undefined|\[object/.test(text))).toEqual([]);
    });

    it(`link the page and its incidents both ways (${lang})`, () => {
      const page = wikiUrl(lang, "mechanics", WIKI_REPAIR_PAGE);
      const listed = repairWords(lang, translator(lang)).incidents.join(" ");
      const helped = wikiMechanicsIncidents(WIKI_REPAIR_PAGE);
      for (const id of WIKI_INCIDENTS) {
        const linksBack = incidentWords(lang, translator(lang)).page(id).respond?.includes(`[[${page}|`) ?? false;
        expect(linksBack, id).toBe(helped.includes(id));
        expect(listed.includes(`[[${wikiUrl(lang, "incidents", id)}|`), id).toBe(helped.includes(id));
      }
    });
  }
});
