// The wiki's "Changes from eMush" page is made from docs/rules/changes-from-emush.md at build time.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { changesPage } from "../../../wiki/scripts/changesMarkdown.ts";

describe("the wiki's Changes from eMush page", () => {
  it("converts the real doc, leaving no GitHub callout or jump list", () => {
    const page = changesPage(readFileSync(resolve(import.meta.dirname, "../../../docs/rules/changes-from-emush.md"), "utf8"));
    expect(page).toMatch(/^---\ntitle: "Changes in Mush: Evolved compared to eMush"\n/);
    expect(page).not.toContain("[!");
    expect(page).not.toContain("**Jump to:**");
    expect(page).toContain("\n## 1. Win Conditions & Endgame\n");
  });

  it("turns a callout into an aside and keeps the text after it", () => {
    expect(changesPage("# T\n\n> [!WARNING]\n> One\n>\n> - two\n\nAfter\n")).toContain(":::caution\nOne\n\n- two\n:::\n\nAfter\n");
  });

  it("gives each skill's heading its icon and link, and leaves other headings alone", () => {
    const page = changesPage("# T\n\n#### 🟠 Politician (Coup)\n\n#### 🟡 Radio Expert\n\n#### 🟠 Pirates\n");
    expect(page).toContain('#### 🟠 <SkillName id="politician">Politician</SkillName> (Coup)\n');
    expect(page).toContain('#### 🟡 <SkillName id="radio_expert">Radio Expert</SkillName>\n');
    expect(page).toContain("#### 🟠 Pirates\n");
  });

  it("knows every skill in the real doc's skill sections by its name in the game", () => {
    const page = changesPage(readFileSync(resolve(import.meta.dirname, "../../../docs/rules/changes-from-emush.md"), "utf8"));
    const skills = page.slice(page.indexOf("### Reworked Mush Skills"), page.indexOf("### Innate Character Traits"));
    const plain = skills.split("\n").filter((l) => l.startsWith("#### ") && !l.includes("<SkillName"));
    expect(plain).toEqual(["#### 🟡 Commander's Issue Mission"]);
  });

  it("refuses what the wiki can't show", () => {
    expect(() => changesPage("# T\n\n> [!OTHER]\n> x\n")).toThrow("[!OTHER]");
    expect(() => changesPage("# T\n\n[a](../plans/a.md)\n")).toThrow("relative link");
    expect(() => changesPage("no title\n")).toThrow("title");
  });

  it("never mentions eMushpedia, the owner, dev-only tools or unbuilt modes (the emush-changes skill)", () => {
    const doc = readFileSync(resolve(import.meta.dirname, "../../../docs/rules/changes-from-emush.md"), "utf8");
    expect(doc.match(/eMushpedia|\bowner,|\bcheats?\b|dev[- ]only|code key|single[- ]player|solo (?:mode|play)|\bAI bots?\b/gi) ?? []).toEqual([]);
  });

  it("has no issue numbers in the doc", () => {
    expect(readFileSync(resolve(import.meta.dirname, "../../../docs/rules/changes-from-emush.md"), "utf8")).not.toMatch(/(?<![\w&(])#\d+\b|\(#\d+\)|\/issues\/\d+/);
  });
});
