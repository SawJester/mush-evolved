// The planet sector pages' strings (#892): every event and effect the facts can give has a name and a description in every
// language, and the three languages fill in the same values.

import { DEFAULT_CONFIG, WIKI_SECTORS, wikiExpeditionFacts, wikiSectorFacts } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";

const LANGS: Record<string, Record<string, string>> = { en, fr, es };
const sectorKeys = (strings: Record<string, string>) => Object.keys(strings).filter((k) => k.startsWith("wiki.sector")).sort();
const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe("the wiki's sector strings", () => {
  const facts = WIKI_SECTORS.map((tag) => wikiSectorFacts(DEFAULT_CONFIG, tag));

  it("name and describe every event, and describe every effect", () => {
    const kinds = new Set([...wikiExpeditionFacts(DEFAULT_CONFIG).landing, ...facts.flatMap((f) => [...f.events, ...f.oddsChanges.flatMap((c) => c.events)])].map((e) => e.kind));
    const effects = new Set(facts.flatMap((f) => f.effects.map((e) => e.id)));
    for (const [lang, strings] of Object.entries(LANGS)) {
      for (const kind of kinds) for (const part of ["event", "does"]) expect(strings[`wiki.sector.${part}.${kind}`], `${lang} ${part}.${kind}`).toBeTruthy();
      for (const id of effects) expect(strings[`wiki.sector.effect.${id}`], `${lang} effect.${id}`).toBeTruthy();
    }
  });

  it("are the same in every language, with the same values to fill in", () => {
    for (const lang of ["fr", "es"]) {
      expect(sectorKeys(LANGS[lang]!)).toEqual(sectorKeys(en));
      for (const key of sectorKeys(en)) expect(placeholders(LANGS[lang]![key]!), `${lang} ${key}`).toEqual(placeholders((en as Record<string, string>)[key]!));
    }
  });
});
