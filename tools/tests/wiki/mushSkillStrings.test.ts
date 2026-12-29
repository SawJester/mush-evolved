// The Mush skill pages' strings (#901): every listed skill has its texts with every value filled in, in every language.
import { DEFAULT_CONFIG, skillTextValues, WIKI_MUSH_SKILLS } from "@mush2/shared";
import namesEn from "@mush2/shared/src/locales/names.en.json";
import namesEs from "@mush2/shared/src/locales/names.es.json";
import namesFr from "@mush2/shared/src/locales/names.fr.json";
import { describe, expect, it } from "vitest";
import enGame from "../../../web/src/locales/en/game.json";
import esGame from "../../../web/src/locales/es/game.json";
import frGame from "../../../web/src/locales/fr/game.json";
import en from "../../../wiki/src/content/i18n/en.json";
import es from "../../../wiki/src/content/i18n/es.json";
import fr from "../../../wiki/src/content/i18n/fr.json";

type Strings = Record<string, string>;
const LANGS = {
  en: { names: namesEn, game: enGame, wiki: en as Strings },
  fr: { names: namesFr, game: frGame, wiki: fr as Strings },
  es: { names: namesEs, game: esGame, wiki: es as Strings },
};
const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!).sort();
const mushKeys = (strings: Strings) => Object.keys(strings).filter((k) => k.startsWith("wiki.mushSkill.")).sort();

describe.each(Object.entries(LANGS))("the wiki's Mush skill pages (%s)", (_lang, { names, game, wiki }) => {
  it.each(WIKI_MUSH_SKILLS)("%s has a name, a description and effects with every number known", (id) => {
    expect((names.skills.names as Strings)[id]).toBeTruthy();
    expect((game.skills.desc as Strings)[id]).toBeTruthy();
    const effects = (game.skills.effects as Strings)[id];
    expect(effects).toBeTruthy();
    const values = skillTextValues(id, DEFAULT_CONFIG);
    for (const name of placeholders(effects!)) expect(values, name).toHaveProperty(name);
  });

  it("has the same wiki strings as English, with the same values to fill in", () => {
    expect(mushKeys(wiki)).toEqual(mushKeys(en));
    for (const key of mushKeys(en)) expect(placeholders(wiki[key]!), key).toEqual(placeholders((en as Strings)[key]!));
  });
});
