// Which Mush skills have a wiki page (#901).
import { describe, expect, it } from "vitest";
import { DISABLED_MUSH_SKILLS, INNATE_MUSH_SKILLS, isDisabledMushSkill, MUSH_SKILLS, PICKABLE_MUSH_SKILLS, SKILLS } from "../src/skills.ts";
import { hasWikiSkillPage, WIKI_MUSH_SKILLS, wikiMushSkillsUrl } from "../src/wiki.ts";
import { wikiActionRows } from "../src/wikiActions.ts";
import { EQUIPMENT_ACTIONS, ITEM_ACTIONS } from "../src/wikiCatalog.ts";

describe("the wiki's Mush skills", () => {
  it("are every one a player can have, each once, and no disabled one", () => {
    expect([...WIKI_MUSH_SKILLS].sort()).toEqual(MUSH_SKILLS.filter((s) => !isDisabledMushSkill(s)).sort());
    for (const id of [...PICKABLE_MUSH_SKILLS, ...INNATE_MUSH_SKILLS, ...SKILLS]) expect(hasWikiSkillPage(id), id).toBe(true);
    for (const id of DISABLED_MUSH_SKILLS) expect(hasWikiSkillPage(id), id).toBe(false);
  });

  it("share the skills section with the human ones and the overview without a clash", () => {
    const slugs = [...SKILLS, ...WIKI_MUSH_SKILLS, "mush"];
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(wikiMushSkillsUrl("fr")).toBe("/wiki/fr/skills/mush/");
  });

  it("are the only ones the action tables name", () => {
    const required = [...Object.values(ITEM_ACTIONS), ...Object.values(EQUIPMENT_ACTIONS)].flatMap((list) => (list ?? []).flatMap((a) => a.requires?.skill ?? []));
    for (const id of [...required, ...wikiActionRows().flatMap((r) => r.skills)]) expect(hasWikiSkillPage(id), id).toBe(true);
  });
});
