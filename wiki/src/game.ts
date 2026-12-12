// The game data the generated pages show (#679): characters and human skills, read from `shared` (the same tables the
// rules use) and named with the game's own translations (`web/src/locales`), so no fact or term on these pages is
// typed by hand. Only what a player can know before a game starts is read here: nothing seeded per game, nothing
// hidden in play.

import {
  CHARACTERS,
  CHARACTER_SKILLS,
  DEFAULT_CONFIG,
  SKILLS,
  WIKI_DEFAULT_LANGUAGE,
  projectCountFor,
  skillTextValues,
  wikiLanguage,
  type CharacterId,
  type SkillId,
} from "@mush2/shared";
import namesEn from "@mush2/shared/src/locales/names.en.json";
import namesEs from "@mush2/shared/src/locales/names.es.json";
import namesFr from "@mush2/shared/src/locales/names.fr.json";
import enGame from "../../web/src/locales/en/game.json";
import enSite from "../../web/src/locales/en/site.json";
import esGame from "../../web/src/locales/es/game.json";
import esSite from "../../web/src/locales/es/site.json";
import frGame from "../../web/src/locales/fr/game.json";
import frSite from "../../web/src/locales/fr/site.json";

/**
 * Each language's catalog as the game builds it (web/src/i18n/index.ts): site + game UI strings with shared's names
 * merged over (`rooms`, `equipment` and `items` whole, and `skills.names`). Skill names live only in shared.
 */
const mergeLocale = <S extends object, G extends { skills: object }, N extends { skills: object }>(site: S, game: G, names: N) => ({
  ...site,
  ...game,
  ...names,
  skills: { ...game.skills, ...names.skills },
});
const LOCALES: Record<string, unknown> = {
  en: mergeLocale(enSite, enGame, namesEn),
  fr: mergeLocale(frSite, frGame, namesFr),
  es: mergeLocale(esSite, esGame, namesEs),
};

/**
 * The game's string at a dotted key (`skills.names.pilot`) in a language, falling back to English as the game does,
 * or undefined when neither has it.
 */
export function gameText(lang: string, key: string): string | undefined {
  const lookup = (locale: unknown) => {
    let node = locale;
    for (const part of key.split(".")) node = node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined;
    return typeof node === "string" && node !== "" ? node : undefined;
  };
  return lookup(LOCALES[wikiLanguage(lang)]) ?? lookup(LOCALES[WIKI_DEFAULT_LANGUAGE]);
}

/** The character picker's names for the three difficulty levels (`CharacterPicker.tsx`). */
const LEVEL = { 1: "easy", 2: "medium", 3: "hard" } as const;

export type Character = (typeof CHARACTERS)[number];

export const characters: readonly Character[] = CHARACTERS;

export const skills: readonly SkillId[] = SKILLS;

export function character(id: string): Character | undefined {
  return CHARACTERS.find((c) => c.id === id);
}

export function skillName(lang: string, id: string): string {
  return gameText(lang, `skills.names.${id}`) ?? id;
}

export function skillDescription(lang: string, id: string): string | undefined {
  return gameText(lang, `skills.desc.${id}`);
}

/** Fills a game string's `{{name}}` placeholders, as i18next does. */
function fill(text: string, values: Readonly<Record<string, number | string>>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

/**
 * A skill's effects, one line each, as the skill picker lists them (`skillEffectLines` in web/src/i18n/skillText.ts):
 * the numbers filled from the rules, then the NERON project line in the language's plural form.
 */
export function skillEffects(lang: string, id: string): string[] {
  const text = fill(gameText(lang, `skills.effects.${id}`) ?? "", skillTextValues(id, DEFAULT_CONFIG));
  const lines = text.split("\n").filter(Boolean);
  const count = projectCountFor(id);
  if (count > 0) {
    const form = new Intl.PluralRules(wikiLanguage(lang)).select(count);
    const line = gameText(lang, `skills.projectBonus_${form}`) ?? gameText(lang, "skills.projectBonus_other");
    if (line) lines.push(fill(line, { count }));
  }
  return lines;
}

export function profession(lang: string, id: CharacterId): string | undefined {
  return gameText(lang, `characters.profession.${id}`);
}

export function difficultyLabel(lang: string, c: Character): string {
  const level = gameText(lang, `lobby.difficulty.${LEVEL[c.difficulty]}`) ?? LEVEL[c.difficulty];
  return gameText(lang, "lobby.difficultyLabel")?.replace("{{level}}", level) ?? level;
}

/** The skills a character picks from, in the order the game lists them. */
export function characterSkills(id: CharacterId): readonly SkillId[] {
  return CHARACTER_SKILLS[id];
}

/** The characters whose list holds a skill. Books can teach a skill to anyone; this is only the starting lists. */
export function skillCharacters(skill: SkillId): Character[] {
  return CHARACTERS.filter((c) => CHARACTER_SKILLS[c.id].includes(skill));
}

/** A character's traits: the starting modifiers fixed to that character in the default config. */
export function characterTraits(id: CharacterId): readonly string[] {
  return (DEFAULT_CONFIG.characterModifiers as Partial<Record<CharacterId, readonly string[]>>)[id] ?? [];
}

export function traitName(lang: string, id: string): string {
  return gameText(lang, `status.${id}`) ?? id;
}

/** The trait as another player reads it (`status.descOther`, third person), since the wiki reader isn't the character. */
export function traitDescription(lang: string, id: string): string | undefined {
  return gameText(lang, `status.descOther.${id}`) ?? gameText(lang, `status.desc.${id}`);
}
