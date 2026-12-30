// What link previews and the search box say about a wiki page: its description as plain text, and its type.

import { WIKI_LANGUAGES, WIKI_SECTIONS, wikiDiseasesUrl, wikiHomeUrl, wikiPlantsUrl, wikiUrl } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../../../wiki/src/content/i18n/en.json";
import { diseaseFacts, diseasePages } from "../../../wiki/src/game.ts";
import { pageDescription, plainText } from "../../../wiki/src/pageText.ts";
import { pageType } from "../../../wiki/src/sections.ts";

const t = (key: string) => (en as Record<string, string>)[key] ?? key;

describe("a wiki page's description", () => {
  it("names emotes and keeps only the text of links and tags", () => {
    const text = plainText("en", 'Costs 2 :ap:, see [[/wiki/en/skills/pilot/|Pilot]] or <a href="/x/">this</a>.');
    expect(text).toMatch(/^Costs 2 [^:]+, see Pilot or this\.$/);
  });

  it("adds whole lines while they fit, and never cuts the first", () => {
    expect(pageDescription("en", ["One.", undefined, "", "Two."])).toBe("One. Two.");
    expect(pageDescription("en", ["One.", "x".repeat(300), "Three."])).toBe("One.");
    expect(pageDescription("en", ["x".repeat(300)])).toHaveLength(300);
    expect(pageDescription("en", [undefined])).toBeUndefined();
  });
});

describe("a wiki page's type in the search filter", () => {
  it("is named for every section in every language", () => {
    for (const lang of WIKI_LANGUAGES) {
      for (const section of WIKI_SECTIONS) {
        const type = pageType(lang, wikiUrl(lang, section, "x"), t);
        expect(type, `${lang} ${section}`).toBeTruthy();
        // A missing wiki string comes back as its key.
        expect(type, `${lang} ${section}`).not.toMatch(/^wiki\./);
      }
    }
  });

  it("tells diseases, disorders and injuries apart, overviews included", () => {
    const labels = { disease: "Diseases", disorder: "Disorders", injury: "Injuries" } as const;
    for (const kind of ["disease", "disorder", "injury"] as const) {
      expect(pageType("en", wikiDiseasesUrl("en", kind), t)).toBe(labels[kind]);
      const id = diseasePages.find((d) => diseaseFacts(d).kind === kind)!;
      expect(pageType("en", wikiUrl("en", "diseases", id), t)).toBe(labels[kind]);
    }
  });

  it("lists the Plants page with the items, and gives the home page none", () => {
    expect(pageType("en", wikiPlantsUrl("en"), t)).toBe("Items");
    expect(pageType("en", wikiHomeUrl("en"), t)).toBeUndefined();
  });
});
