// The skill effect strings hold placeholders, never typed numbers (#679 follow-up): every number comes from the
// rules through `skillTextValues`, so the skill picker and the wiki can't drift from the config.
import { DEFAULT_CONFIG, MUSH_SKILLS, SKILLS, skillStatus, skillTextValues } from "@mush2/shared";
import { describe, expect, it } from "vitest";
import en from "../locales/en/game.json";
import es from "../locales/es/game.json";
import fr from "../locales/fr/game.json";
import { NUMBER_WORDS } from "./numberWords.testing.ts";

const LOCALES = { en, fr, es } as const;
const ALL_SKILLS: readonly string[] = [...SKILLS, ...MUSH_SKILLS, "mankind_only_hope"];
/** Numbers that are no rule's value: Self-sacrifice's morale floor. */
const LITERAL: Readonly<Record<string, readonly string[]>> = { abnegation: ["0"] };

const placeholders = (text: string) => [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!);

describe.each(Object.entries(LOCALES))("skill effect text (%s)", (lang, locale) => {
  const effects = locale.skills.effects as Record<string, string>;

  it.each(ALL_SKILLS)("%s fills every placeholder and uses every value", (skill) => {
    const text = effects[skill] ?? "";
    const values = skillTextValues(skill, DEFAULT_CONFIG);
    expect(new Set(placeholders(text))).toEqual(new Set(Object.keys(values)));
    for (const value of Object.values(values)) expect(Number.isFinite(value)).toBe(true);
  });

  it.each(ALL_SKILLS.filter((s) => skillStatus(s) !== "none"))("%s types no number by hand", (skill) => {
    const bare = (effects[skill] ?? "").replace(/\{\{\s*\w+\s*\}\}/g, "");
    const typed = [...(bare.match(/\d+/g) ?? []), ...(bare.match(NUMBER_WORDS[lang as keyof typeof NUMBER_WORDS]) ?? [])];
    expect(typed.filter((n) => !(LITERAL[skill] ?? []).includes(n.toLowerCase()))).toEqual([]);
  });

  it("has the NERON project line in every plural form it needs", () => {
    expect(locale.skills).toHaveProperty("projectBonus_one");
    expect(locale.skills).toHaveProperty("projectBonus_other");
  });
});
