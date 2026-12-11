import { describe, expect, it } from "vitest";
import { WIKI_BASE, wikiHomeUrl, wikiLanguage, wikiUrl } from "../src/wiki.ts";

describe("wiki URLs", () => {
  it("builds a page URL from language, section and id", () => {
    expect(wikiUrl("fr", "items", "blaster")).toBe("/wiki/fr/items/blaster/");
    expect(wikiUrl("en", "characters", "kuan_ti")).toBe("/wiki/en/characters/kuan_ti/");
  });

  it("falls back to English for a language the wiki doesn't have", () => {
    expect(wikiLanguage("de")).toBe("en");
    expect(wikiUrl("de", "skills", "pilot")).toBe("/wiki/en/skills/pilot/");
    expect(wikiHomeUrl("es")).toBe("/wiki/es/");
  });

  it("rejects ids that aren't URL-safe game ids", () => {
    expect(() => wikiUrl("en", "items", "Blaster")).toThrow();
    expect(() => wikiUrl("en", "items", "../admin")).toThrow();
    expect(() => wikiUrl("en", "items", "")).toThrow();
  });

  it("serves under the base path", () => {
    expect(wikiHomeUrl("en").startsWith(`${WIKI_BASE}/`)).toBe(true);
  });
});
