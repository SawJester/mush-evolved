import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { skillIcon } from "../art/assets.ts";
import enGame from "../locales/en/game.json";
import enSite from "../locales/en/site.json";
import esGame from "../locales/es/game.json";
import esSite from "../locales/es/site.json";
import frGame from "../locales/fr/game.json";
import frSite from "../locales/fr/site.json";
import namesEn from "@mush2/shared/src/locales/names.en.json";
import namesEs from "@mush2/shared/src/locales/names.es.json";
import namesFr from "@mush2/shared/src/locales/names.fr.json";
import { EMOTES, PICKER_CATEGORIES, emoteFor, emoteToken, insertEmoteToken } from "./emotes.ts";
import { tokenize } from "@mush2/shared";

const catalogs = {
  en: { ...enSite, ...enGame, ...namesEn, skills: { ...enGame.skills, ...namesEn.skills } },
  fr: { ...frSite, ...frGame, ...namesFr, skills: { ...frGame.skills, ...namesFr.skills } },
  es: { ...esSite, ...esGame, ...namesEs, skills: { ...esGame.skills, ...namesEs.skills } },
};
const lookup = (catalog: object, key: string): unknown => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], catalog);

describe("emote list", () => {
  const tokens = EMOTES.flatMap((e) => [e.id, ...e.aliases]);

  it("has every category the issue lists", () => {
    const count = (c: string) => EMOTES.filter((e) => e.category === c).length;
    expect(count("characters")).toBe(18); // the 16 crew plus the alternates Derek and Andie (lineup.ts)
    expect(count("statuses")).toBe(36); // the 37 status icons minus `suicidal`, left out on purpose
    expect(count("triumph")).toBe(5);
    expect(count("symbols")).toBe(26);
    expect(count("sectors")).toBe(26);
    expect(count("skills")).toBeGreaterThan(80);
  });

  it("has unique ids and aliases across the whole set", () => {
    const dupes = tokens.filter((t, i) => tokens.indexOf(t) !== i);
    expect(dupes).toEqual([]);
  });

  it("has ids and aliases the tokenizer accepts, none of one letter", () => {
    for (const t of tokens) expect(tokenize(`:${t}:`, () => true), t).toEqual([{ token: t }]);
  });

  it("finds each emote by its id and its aliases", () => {
    expect(emoteFor("pa")).toBe(emoteFor("ap"));
    expect(emoteFor("pm")).toBe(emoteFor("mp"));
    expect(emoteFor("pv")).toBe(emoteFor("hp"));
    expect(emoteFor("pmo")).toBe(emoteFor("morale"));
    expect(emoteFor("nope")).toBeUndefined();
  });

  it("has a bundled asset for every emote, and every asset is a file in Mush/", () => {
    for (const e of EMOTES) {
      // Watchman and Sporacle have no art yet: their icon is a drawn blank square (#713).
      if (e.url === skillIcon("watchman")) continue;
      expect(e.url, e.id).toMatch(/\/Mush\/www\/img\/icons\/.+\.png$/);
      const path = fileURLToPath(new URL(`../../..${e.url.replace(/^.*\/Mush\//, "/Mush/")}`, import.meta.url));
      expect(existsSync(path), `${e.id}: ${path}`).toBe(true);
    }
  });

  it("names every emote in en, fr and es", () => {
    for (const e of EMOTES) {
      if (e.label !== undefined) continue;
      for (const [lang, catalog] of Object.entries(catalogs)) expect(lookup(catalog, e.nameKey!), `${lang} ${e.nameKey}`).toEqual(expect.any(String));
    }
  });

  it("picks the reader's language alias and always resolves back to the same emote", () => {
    const ap = emoteFor("ap")!;
    const mp = emoteFor("mp")!;
    const hp = emoteFor("hp")!;
    const morale = emoteFor("morale")!;
    expect(emoteToken(ap, "en")).toBe("ap");
    expect(emoteToken(ap, "fr")).toBe("pa");
    expect(emoteToken(ap, "fr-CA")).toBe("pa");
    expect(emoteToken(ap, "es")).toBe("pa");
    expect(emoteToken(mp, "fr")).toBe("pm");
    expect(emoteToken(hp, "fr")).toBe("pv");
    expect(emoteToken(morale, "fr")).toBe("moral");
    expect(emoteToken(morale, "es")).toBe("moral");
    for (const e of EMOTES) {
      for (const lang of ["en", "fr", "es"]) {
        expect(emoteFor(emoteToken(e, lang))).toBe(e);
      }
    }
  });

  it("lists every category in picker order", () => {
    expect(PICKER_CATEGORIES).toEqual(["characters", "symbols", "statuses", "triumph", "skills", "sectors"]);
  });

  it("inserts a token at the cursor, replaces a selection, and never truncates mid-token", () => {
    expect(insertEmoteToken("hello world", 5, 5, "ap")).toEqual({ next: "hello:ap: world", caret: 9 });
    expect(insertEmoteToken("hello world", 6, 11, "pa")).toEqual({ next: "hello :pa:", caret: 10 });
    expect(insertEmoteToken("12345", 5, 5, "ap", 8)).toEqual({ next: "12345", caret: 5 });
    expect(insertEmoteToken("1234", 4, 4, "ap", 8)).toEqual({ next: "1234:ap:", caret: 8 });
  });
});
