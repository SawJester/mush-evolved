// The game data the generated pages show (#679): characters and skills, read from `shared` (the same tables the
// rules use) and named with the game's own translations (`web/src/locales`), so no fact or term on these pages is
// typed by hand. Only what a player can know before a game starts is read here: nothing seeded per game, nothing
// hidden in play.

import {
  CHARACTERS,
  CHARACTER_SKILLS,
  DEFAULT_CONFIG,
  SKILLS,
  WIKI_DEFAULT_LANGUAGE,
  WIKI_MUSH_SKILLS,
  WIKI_RESEARCH_IDS,
  hasWikiSkillPage,
  wikiUrl,
  projectCountFor,
  skillTextValues,
  wikiLanguage,
  WIKI_ITEM_GROUPS,
  examineFlavourKey,
  isWikiHostile,
  fillEffectText,
  hybridParents,
  itemDescriptionKey,
  wikiEquipmentFacts,
  wikiEquipmentSlug,
  wikiEquipmentTypes,
  wikiItemFacts,
  wikiItemTypes,
  WIKI_DISEASE_IDS,
  wikiDiseaseFacts,
  WIKI_ROOMS,
  wikiRoomFacts,
  wikiRoomSlug,
  type ActionType,
  type CharacterId,
  type IncidentId,
  wikiResearchFacts,
  type ItemTypeId,
  type MushSkillId,
  type RebelBaseId,
  type ResearchId,
  type SkillId,
  type TitleId,
  type WikiEquipmentFacts,
  type WikiItemFacts,
  type WikiItemGroup,
  type WikiDiseaseFacts,
  type WikiResearchFacts,
  type WikiRoomFacts,
} from "@mush2/shared";
import { itemIcon, itemViewIcon } from "../../web/src/art/assets.ts";
import { ACTION_NAME_KEYS } from "../../web/src/i18n/actionNames.ts";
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
 * merged over (`rooms`, `equipment` and `items` whole, and `skills.names`), and the rules' numbers filled into the
 * descriptions (shared's effectText.ts). Skill names live only in shared.
 */
const mergeLocale = <S extends object, G extends { skills: object }, N extends { skills: object }>(site: S, game: G, names: N) => ({
  ...site,
  ...game,
  ...names,
  skills: { ...game.skills, ...names.skills },
});
const LOCALES: Record<string, unknown> = {
  en: mergeLocale(enSite, fillEffectText(enGame, "en", DEFAULT_CONFIG), namesEn),
  fr: mergeLocale(frSite, fillEffectText(frGame, "fr", DEFAULT_CONFIG), namesFr),
  es: mergeLocale(esSite, fillEffectText(esGame, "es", DEFAULT_CONFIG), namesEs),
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

export const mushSkills: readonly MushSkillId[] = WIKI_MUSH_SKILLS;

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
export function fill(text: string, values: Readonly<Record<string, number | string>>): string {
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

// ---- Items (#680) ----------------------------------------------------------------------------------------------

/** An item type's name as the game gives it; a graft hybrid is named for its two parents (`items.hybridOf`). */
export function itemName(lang: string, type: string): string {
  const parents = hybridParents(type);
  if (parents) {
    const pattern = gameText(lang, "items.hybridOf") ?? "{{a}}–{{b}}";
    return fill(pattern, { a: itemName(lang, parents[0]), b: itemName(lang, parents[1]) });
  }
  return gameText(lang, `items.${type}`) ?? type;
}

/** The inspect panel's description: shared by every drug, every alien fruit and every hybrid (`itemDescriptionKey`). */
export function itemDescription(lang: string, type: string): string | undefined {
  return gameText(lang, `itemDescriptions.${itemDescriptionKey(type)}`);
}

/** Examine's flavour line (from the original or eMush), or undefined: an item without one gets none. */
export function itemFlavour(lang: string, type: string): string | undefined {
  return gameText(lang, `examineFlavour.${examineFlavourKey("item", type)}`);
}

/** The game's name for an action type (the action queue's). */
export function actionName(lang: string, action: ActionType): string {
  const key = (ACTION_NAME_KEYS as Partial<Record<string, string>>)[action];
  return (key && gameText(lang, key)) ?? action;
}

/** A chance as a percentage in the page's language. */
export function percent(lang: string, chance: number): string {
  return new Intl.NumberFormat(wikiLanguage(lang), { style: "percent", maximumFractionDigits: 1 }).format(chance);
}

/** A multiplier in the page's language: `×1.5`, `×1,5`. */
export function factorText(lang: string, factor: number): string {
  return `×${new Intl.NumberFormat(wikiLanguage(lang), { maximumFractionDigits: 2 }).format(factor)}`;
}

/** A price as the game writes it, with its icons: `2 :ap:`, `1 :ap: 1 :mp:`, or `0 :ap:` for a free action. */
export function priceText(cost: { ap: number; mp: number }): string {
  const parts = [...(cost.ap > 0 || cost.mp === 0 ? [`${cost.ap} :ap:`] : []), ...(cost.mp > 0 ? [`${cost.mp} :mp:`] : [])];
  return parts.join(" ");
}

/** Eating it, as icons: `+1 :ap: +4 :satiety:`. Losses keep their sign. */
export function consumeText(consume: NonNullable<WikiItemFacts["consume"]>): string {
  const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
  return (["ap", "mp", "satiety", "morale", "hp"] as const)
    .filter((stat) => consume[stat] !== 0)
    .map((stat) => `${signed(consume[stat])} :${stat}:`)
    .join(" ");
}

/** Item pages: one per type with a page of its own, plus one per grouped family. */
export const itemPages: readonly string[] = [...wikiItemTypes(), ...(Object.keys(WIKI_ITEM_GROUPS) as WikiItemGroup[])];

export const isItemGroup = (id: string): id is WikiItemGroup => id in WIKI_ITEM_GROUPS;

/** A group page's title (wiki string) or an item's name. */
export function itemPageTitle(lang: string, id: string, t: (key: string) => string): string {
  return isItemGroup(id) ? t(`wiki.group.${id}`) : itemName(lang, id);
}

/** A page's facts, computed once per type for every language. A group's are its first member's, minus what differs. */
const factsCache = new Map<string, WikiItemFacts>();
export function itemFacts(id: string): WikiItemFacts {
  const type = (isItemGroup(id) ? WIKI_ITEM_GROUPS[id][0]! : id) as ItemTypeId;
  let facts = factsCache.get(type);
  if (!facts) {
    facts = wikiItemFacts(DEFAULT_CONFIG, type);
    factsCache.set(type, facts);
  }
  return facts;
}

/** The icon an item page shows: the type's own, or for a group its first member's. */
export function itemPageIcon(id: string): string | undefined {
  return itemIcon((isItemGroup(id) ? WIKI_ITEM_GROUPS[id][0]! : id) as ItemTypeId);
}

export { itemIcon };

export { fill as fillText };

// ---- Plants (#680) ---------------------------------------------------------------------------------------------

/** A species' plant as the game names it (`itemAttr.plantOf`: "Banana plant"). */
export function plantName(lang: string, species: string): string {
  return fill(gameText(lang, "itemAttr.plantOf") ?? "{{item}}", { item: itemName(lang, species) });
}

/** A species' plant icon: the hydropot as the game draws it with that plant in it (a hybrid shows a parent's tree). */
export function plantIcon(species: ItemTypeId): string | undefined {
  return itemViewIcon({ type: "tree_pot", plant: { species, age: null, thirst: 0 } });
}

/** A game string with a `count`, in the language's plural form (`_one`, `_many`, `_other`). */
export function gameCount(lang: string, key: string, count: number): string | undefined {
  const form = new Intl.PluralRules(wikiLanguage(lang)).select(count);
  const text = gameText(lang, `${key}_${form}`) ?? gameText(lang, `${key}_other`);
  return text === undefined ? undefined : fill(text, { count });
}

// ---- Equipment (#680) ------------------------------------------------------------------------------------------

/** Equipment pages, by slug (the lower-cased type). */
export const equipmentPages: readonly { slug: string; type: string }[] = wikiEquipmentTypes().map((type) => ({ slug: wikiEquipmentSlug(type), type }));

export function equipmentName(lang: string, type: string): string {
  return gameText(lang, `equipment.${type}`) ?? type;
}

export function equipmentDescription(lang: string, type: string): string | undefined {
  return gameText(lang, `equipmentDescriptions.${type}`);
}

/** Examine's flavour line for equipment, or undefined when the original and eMush have none. */
export function equipmentFlavour(lang: string, type: string): string | undefined {
  return gameText(lang, `examineFlavour.${examineFlavourKey("equipment", type)}`);
}

const equipmentFactsCache = new Map<string, WikiEquipmentFacts>();
export function equipmentFacts(type: string): WikiEquipmentFacts {
  let facts = equipmentFactsCache.get(type);
  if (!facts) {
    facts = wikiEquipmentFacts(DEFAULT_CONFIG, type);
    equipmentFactsCache.set(type, facts);
  }
  return facts;
}

// ---- Diseases, disorders and injuries ------------------------------------------------------------------------

/** One page per disease, disorder and injury, at its id. */
export const diseasePages: readonly string[] = WIKI_DISEASE_IDS;

export function diseaseName(lang: string, id: string): string {
  return gameText(lang, `status.${id}`) ?? id;
}

/** Its effects, one line each, as the status tooltip lists them (third person where the game has it). */
export function diseaseEffects(lang: string, id: string): string[] {
  return (traitDescription(lang, id) ?? "").split("\n").filter(Boolean);
}

const diseaseFactsCache = new Map<string, WikiDiseaseFacts>();
export function diseaseFacts(id: string): WikiDiseaseFacts {
  let facts = diseaseFactsCache.get(id);
  if (!facts) {
    facts = wikiDiseaseFacts(DEFAULT_CONFIG, id);
    diseaseFactsCache.set(id, facts);
  }
  return facts;
}

/** The sidebar group a page is listed in, and its label key in the wiki's strings. */
export const DISEASE_GROUPS = [
  { kind: "disease", label: "wiki.diseases" },
  { kind: "disorder", label: "wiki.disorders" },
  { kind: "injury", label: "wiki.injuries" },
] as const;

// ---- Rooms (#850) ----------------------------------------------------------------------------------------------

/** One page per room of the Daedalus, by slug (the lower-cased id). */
export const roomPages: readonly { slug: string; room: string }[] = WIKI_ROOMS.map((room) => ({ slug: wikiRoomSlug(room), room }));

export function roomName(lang: string, room: string): string {
  return gameText(lang, `rooms.${room}`) ?? room;
}

export function roomFacts(room: string): WikiRoomFacts {
  return wikiRoomFacts(DEFAULT_CONFIG, room);
}

/** An incident's name, the title of its page. */
export const incidentName = (lang: string, id: IncidentId): string => gameText(lang, `incidents.names.${id}`) ?? id;

// ---- NPCs (#893) -----------------------------------------------------------------------------------------------

/** An NPC's name: a hostile kind's, or the item's for the friendly ones. */
export function npcName(lang: string, id: string): string {
  return isWikiHostile(id) ? (gameText(lang, `hostiles.names.${id}`) ?? id) : itemName(lang, id);
}

/** A link inside a sentence that NpcText.astro draws (the NPC and title pages). */
export const npcLink = (href: string, label: string): string => `[[${href}|${label}]]`;

/** A game text for NpcText.astro with Schrödinger's name linked to his page, where it first appears. */
export function linkSchrodinger(lang: string, text: string): string {
  const name = itemName(lang, "body_cat");
  return text.replace(name, npcLink(wikiUrl(lang, "npcs", "body_cat"), name));
}

/** A skill's name for NpcText.astro, linked to its page when it has one (a disabled Mush skill has none, #901). */
export const skillLink = (lang: string, id: string): string => (hasWikiSkillPage(id) ? npcLink(wikiUrl(lang, "skills", id), skillName(lang, id)) : skillName(lang, id));

// ---- Rebel bases (#900) ----------------------------------------------------------------------------------------

export function rebelBaseName(lang: string, id: RebelBaseId): string {
  return gameText(lang, `comms.rebels.${id}.name`) ?? id;
}

/** What reaching a base gives, as the game's own tooltip words it. */
export function rebelBaseEffect(lang: string, id: RebelBaseId): string {
  return gameText(lang, `comms.rebels.${id}.effect`) ?? "";
}

/** A base's whole message, as it reads once fully decoded. */
export function rebelBaseMessage(lang: string, id: RebelBaseId): string | undefined {
  return gameText(lang, `signals.rebel.message.${id}`);
}

// ---- Ship titles (#904) ----------------------------------------------------------------------------------------

export function titleName(lang: string, id: TitleId): string {
  return gameText(lang, `titles.names.${id}`) ?? id;
}

/** A title's one-line description, as the game's own title list gives it. */
export function titleEffect(lang: string, id: TitleId): string {
  return gameText(lang, `titles.effects.${id}`) ?? "";
}

// ---- Research (#899) -------------------------------------------------------------------------------------------

export function researchName(lang: string, id: ResearchId): string {
  return gameText(lang, `research.names.${id}`) ?? id;
}

export function researchEffect(lang: string, id: ResearchId): string {
  return gameText(lang, `research.desc.${id}`) ?? "";
}

/** The original's flavour text, or undefined: a research without one gets none. */
export function researchFlavour(lang: string, id: ResearchId): string | undefined {
  return gameText(lang, `research.flavor.${id}`);
}

const researchFactsCache = new Map<ResearchId, WikiResearchFacts>();
export function researchFacts(id: ResearchId): WikiResearchFacts {
  let facts = researchFactsCache.get(id);
  if (!facts) {
    facts = wikiResearchFacts(DEFAULT_CONFIG, id);
    researchFactsCache.set(id, facts);
  }
  return facts;
}

/** The researches that leave this item aboard when they finish. */
export const researchesLeaving = (type: string): ResearchId[] =>
  WIKI_RESEARCH_IDS.filter((id) => researchFacts(id).items.some((item) => item.type === type));
