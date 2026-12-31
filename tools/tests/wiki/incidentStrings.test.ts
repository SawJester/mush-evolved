// The incident pages' words (#949): every incident and every piece of equipment that can break has its outcomes in every
// language, and the three languages fill in the same values. A new incident or breakable type fails here until it is worded.

import { DEFAULT_CONFIG, WIKI_INCIDENTS, WIKI_INCIDENT_URGENCIES, wikiBreakables, wikiIncident } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const incidentKeys = (strings: Record<string, string>) => Object.keys(strings).filter((key) => key.startsWith("wiki.incident")).sort();
const placeholders = (text: string) => [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]))].sort();

describe("the wiki's incident strings", () => {
  for (const [lang, strings] of Object.entries(LANGS)) {
    const has = (key: string) => expect(strings[`wiki.incident.${key}`], `${lang} ${key}`).toBeTruthy();

    it(`word every incident (${lang})`, () => {
      for (const id of WIKI_INCIDENTS) {
        const { affects, mush, seen } = wikiIncident(id);
        for (const part of ["what", "short", "now", "later"]) has(`${part}.${id}`);
        has(`affects.${affects}`);
        has(`mush.${mush}`);
        for (const line of seen) has(`seen.${line}`);
      }
    });

    it(`word every urgency (${lang})`, () => {
      for (const urgency of WIKI_INCIDENT_URGENCIES) has(`urgency.${urgency}`);
    });

    it(`give every piece of equipment that can break its outcomes (${lang})`, () => {
      for (const { type } of wikiBreakables(DEFAULT_CONFIG)) for (const term of ["now", "later"]) has(`broken.${type}.${term}`);
    });
  }

  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(incidentKeys(LANGS[lang]!)).toEqual(incidentKeys(en));
      for (const key of incidentKeys(en)) {
        const english = (en as Record<string, string>)[key]!;
        expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders(english));
      }
    }
  });
});
