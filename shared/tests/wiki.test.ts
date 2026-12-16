import { describe, expect, it } from "vitest";
import { patchNotesAnchor, WIKI_BASE, wikiHomeUrl, wikiLanguage, wikiPatchNotesUrl, wikiUrl } from "../src/wiki.ts";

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

  it("builds patch-notes URLs with Starlight's dot-stripped heading anchors (#720)", () => {
    expect(wikiPatchNotesUrl("en")).toBe("/wiki/en/patch-notes/");
    expect(wikiPatchNotesUrl("fr", "2026.12.15")).toBe("/wiki/fr/patch-notes/#20261215");
    expect(wikiPatchNotesUrl("es", "2026.12.15.2")).toBe("/wiki/es/patch-notes/#202612152");
    expect(wikiPatchNotesUrl("de", "2026.12.15")).toBe("/wiki/en/patch-notes/#20261215");
    expect(patchNotesAnchor("2026.12.15.2")).toBe("202612152");
    expect(() => wikiPatchNotesUrl("en", "../admin")).toThrow();
  });
});
