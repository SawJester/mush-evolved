// The botany page's words (#907): the three languages have the same strings with the same values to fill in, every value is
// filled, and the page and the incidents it helps against link to each other.

import { WIKI_BOTANY_PAGE, WIKI_INCIDENTS, WIKI_LANGUAGES, WIKI_PLANT_PROJECTS, WIKI_PLANT_TERMINAL, wikiMechanicsIncidents, wikiUrl } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import { botanyWords } from "../../../wiki/src/botany.ts";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";
import { equipmentName, fillText, gameText } from "../../../wiki/src/game.ts";
import { incidentWords } from "../../../wiki/src/incidents.ts";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const botanyKeys = (strings: Record<string, string>) => Object.keys(strings).filter((key) => key.startsWith("wiki.botany.")).sort();
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]))].sort();

/** Stands in for a page's `Astro.locals.t`. */
const translator = (lang: string) => ((key: string, values: Record<string, string> = {}) => fillText(LANGS[lang]![key] ?? key, values)) as never;

/** Every string inside a value, however deep. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(texts);
  return [];
}

describe("the wiki's botany strings", () => {
  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(botanyKeys(LANGS[lang]!)).toEqual(botanyKeys(en));
      for (const key of botanyKeys(en)) {
        expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders(LANGS.en![key]!));
      }
    }
  });

  for (const lang of WIKI_LANGUAGES) {
    it(`leave no value unfilled (${lang})`, () => {
      const all = texts(botanyWords(lang, translator(lang)));
      expect(all.length).toBeGreaterThan(40);
      expect(all.filter((text) => /\{\{|undefined|\[object/.test(text))).toEqual([]);
    });

    // Which projects need it is tested against the rules in shared/tests/wikiBotany.test.ts.
    it(`say in each project's description whether it needs the Hydroponics center (${lang})`, () => {
      const center = equipmentName(lang, WIKI_PLANT_TERMINAL);
      for (const id of WIKI_PLANT_PROJECTS) {
        expect(gameText(lang, `projects.desc.${id}`)!.includes(center), id).toBe(id !== "EXTRA_HYDROPONPOTS");
      }
    });

    it(`link the page and its incidents both ways (${lang})`, () => {
      const botany = wikiUrl(lang, "mechanics", WIKI_BOTANY_PAGE);
      const listed = botanyWords(lang, translator(lang)).incidents.join(" ");
      const helped = wikiMechanicsIncidents(WIKI_BOTANY_PAGE);
      expect(helped).toContain("plant_disease");
      for (const id of WIKI_INCIDENTS) {
        const linksBack = incidentWords(lang, translator(lang)).page(id).respond?.includes(`[[${botany}|`) ?? false;
        expect(linksBack, id).toBe(helped.includes(id));
        expect(listed.includes(`[[${wikiUrl(lang, "incidents", id)}|`), id).toBe(helped.includes(id));
      }
    });
  }
});
