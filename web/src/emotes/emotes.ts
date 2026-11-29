// The emote list (#519): every `:token:` a player can type in chat or that plain text can carry. Client-only: the
// server never needs it, since text stays raw everywhere and each reader's client turns tokens into icons.
//
// One id set for every language, so a message reads the same for everyone on the ship. Aliases (eMush's own codes,
// like `:pa:` for `:ap:`, and other languages' abbreviations) render for every reader too. Ids and aliases are unique
// across the whole set (emotes.test.ts).

import { CHARACTERS, MUSH_SKILLS, SKILLS, characterName } from "@mush2/shared";
import { type Locale, matchLocale } from "../i18n/locale.ts";
import {
  AP_SLOT_ICON,
  BROKEN_ICON,
  CHARGES_ICON,
  FIRE_ICON,
  HP_ICON,
  ITEM_ATTR_ICONS,
  MORALE_ICON,
  MP_SLOT_ICON,
  MUSH_ICON,
  NERON_ICON,
  SATIETY_ICON,
  SHIP_RESOURCE_ICONS,
  SPORE_ICON,
  STATUS_ICON_FILES,
  TRIUMPH_ICONS,
  astroTagIcon,
  bustIcon,
  ownSkillIcon,
} from "../art/assets.ts";

export type EmoteCategory = "characters" | "symbols" | "triumph" | "statuses" | "skills" | "sectors";

export interface Emote {
  id: string;
  aliases: readonly string[];
  category: EmoteCategory;
  /** The translation key of its name (alt text and tooltip); a character's name isn't translated, so it has `label` instead. */
  nameKey?: string;
  label?: string;
  /** A bundled asset URL. Never a URL taken from text. */
  url: string;
}

type Spec = [id: string, url: string | undefined, nameKey: string, aliases?: string[]];

const entries = (category: EmoteCategory, specs: readonly Spec[]): Emote[] =>
  specs.map(([id, url, nameKey, aliases = []]) => ({ id, aliases, category, nameKey, url: url! }));

const characters: Emote[] = CHARACTERS.map((c) => ({
  id: c.id,
  aliases: [],
  category: "characters",
  label: characterName(c.id),
  // The 16px pixel bust (as on the minimap and item owners), not the chibi mini portrait.
  url: bustIcon(c.id),
}));

const symbols = entries("symbols", [
  ["ap", AP_SLOT_ICON, "stat.name.ap", ["pa"]],
  ["mp", MP_SLOT_ICON, "stat.name.mp", ["pm"]],
  ["hp", HP_ICON, "stat.name.hp", ["pv"]],
  ["morale", MORALE_ICON, "stat.name.morale", ["moral", "pmo"]],
  ["satiety", SATIETY_ICON, "emotes.names.satiety", ["full_stomach"]],
  ["mush", MUSH_ICON, "emotes.names.mush"],
  ["neron", NERON_ICON, "emotes.names.neron"],
  ["fire", FIRE_ICON, "emotes.names.fire"],
  ["broken", BROKEN_ICON, "emotes.names.broken"],
  ["hunter", SHIP_RESOURCE_ICONS.hunters, "emotes.names.hunter"],
  ["oxygen", SHIP_RESOURCE_ICONS.oxygen, "shipResources.oxygen", ["o2"]],
  ["fuel", SHIP_RESOURCE_ICONS.fuel, "shipResources.fuel"],
  ["hull", SHIP_RESOURCE_ICONS.hull, "shipResources.hull"],
  ["shield", SHIP_RESOURCE_ICONS.plasmaShield, "shipResources.plasmaShield", ["plasma"]],
  ["spore", SPORE_ICON, "emotes.names.spore"],
  ["heavy", ITEM_ATTR_ICONS.heavy, "itemAttr.heavy"],
  ["charges", CHARGES_ICON, "emotes.names.charges", ["charge"]],
]);

const triumph = entries("triumph", [
  ["triumph", TRIUMPH_ICONS["triumph"], "emotes.names.triumph"],
  ["mush_triumph", TRIUMPH_ICONS["mush_triumph"], "emotes.names.mush_triumph", ["triumph_mush"]],
  ["daedalus_triumph", TRIUMPH_ICONS["daedalus_triumph"], "emotes.names.daedalus_triumph"],
  ["win_triumph", TRIUMPH_ICONS["win_triumph"], "emotes.names.win_triumph"],
  ["other_triumph", TRIUMPH_ICONS["other_triumph"], "emotes.names.other_triumph"],
]);

/** The 37 status icons, by file name; a status the game already names reuses that name. */
const statusSpecs: [file: string, nameKey: string, aliases?: string[], id?: string][] = [
  ["belly_full", "status.full_belly", ["full_belly"]],
  ["berzerk", "emotes.names.berzerk", ["berserk"]],
  ["demoralized", "emotes.names.demoralized"],
  ["dirty", "status.dirty"],
  ["disabled", "status.wheelchair", ["wheelchair"]],
  ["disease", "emotes.names.disease", ["sick"]],
  ["encumbered", "emotes.names.encumbered"],
  ["first_time", "emotes.names.first_time"],
  ["gagged", "emotes.names.gagged"],
  ["genius_idea", "status.genius"],
  ["germaphobic", "status.germaphobe", ["germaphobe"]],
  ["guardian", "status.guardian"],
  ["hungry", "status.hungry"],
  ["hurt", "emotes.names.hurt"],
  ["hyperactive", "status.hyperactive"],
  ["immune", "status.immune"],
  ["knocked_out", "emotes.names.knocked_out"],
  ["laid", "emotes.names.laid"],
  ["lost_on_planet", "emotes.names.lost_on_planet"],
  ["mastered", "emotes.names.mastered"],
  ["moduling", "status.focused", ["focused"]],
  ["multi", "emotes.names.multi"],
  // `:mush:` is the game symbol; the status's own icon gets its own id.
  ["mush", "emotes.names.mush_status", [], "mush_status"],
  ["noob", "emotes.names.noob"],
  ["pacifist", "status.pacifist"],
  ["paria", "status.outcast", ["outcast"]],
  ["pregnant", "status.pregnant"],
  ["psy_disease", "emotes.names.psy_disease"],
  ["sleepy", "status.inactive", ["inactive"]],
  ["starving", "emotes.names.starving"],
  ["stinky", "emotes.names.stinky"],
  ["stuck_in_planet", "emotes.names.stuck_in_planet"],
  ["stuck_in_ship", "emotes.names.stuck_in_ship"],
  ["suicidal", "emotes.names.suicidal"],
  ["thinklinked", "emotes.names.thinklinked"],
  ["tied", "emotes.names.tied"],
  ["unsociable", "status.antisocial", ["antisocial"]],
];
const statuses = entries(
  "statuses",
  statusSpecs.map(([file, nameKey, aliases, id]) => [id ?? file, STATUS_ICON_FILES[file], nameKey, aliases] as Spec),
);

/** Every skill, human and Mush, that has its own icon (one that falls back to the empty slot is left out). */
const skills: Emote[] = [...SKILLS, ...MUSH_SKILLS].flatMap((id) => {
  const url = ownSkillIcon(id);
  return url ? [{ id, aliases: [], category: "skills" as const, nameKey: `skills.names.${id}`, url }] : [];
});

/** Planet sector tags, by the game's tag; two get a suffix since `:oxygen:` is the resource and `:unknown:` is vague. */
const SECTOR_TAGS = [
  "forest", "mountain", "swamp", "desert", "ocean", "cave", "ruminant", "predator", "intelligent", "insect", "mankarog",
  "hydrocarbon", "cold", "hot", "strong_wind", "sismic_activity", "volcanic_activity", "ruins", "wreck", "fruit_trees",
  "lost", "storm", "landing",
] as const;
const NEW_SECTOR_NAMES: ReadonlySet<string> = new Set(["storm", "landing"]);
const sectors = entries("sectors", [
  ...SECTOR_TAGS.map((tag): Spec => [
    tag,
    astroTagIcon(tag),
    NEW_SECTOR_NAMES.has(tag) ? `emotes.names.${tag}` : `astro.tags.${tag.toUpperCase()}`,
  ]),
  // The archive has both spellings; the game's tag is CRISTAL_FIELD, so its icon is the one the planet view uses.
  ["crystal_field", astroTagIcon("cristal_field"), "astro.tags.CRISTAL_FIELD", ["cristal_field"]],
  ["oxygen_sector", astroTagIcon("oxygen"), "astro.tags.OXYGEN"],
  ["unknown_sector", astroTagIcon("unknown"), "astro.unknown"],
]);

/** Every emote, in picker order: by category, then as listed. */
export const EMOTES: readonly Emote[] = [...characters, ...symbols, ...triumph, ...statuses, ...skills, ...sectors];

/** Picker tab order (#522): Characters, Game, Statuses, Triumph, Skills, Sectors. */
export const PICKER_CATEGORIES: readonly EmoteCategory[] = ["characters", "symbols", "statuses", "triumph", "skills", "sectors"];

/** Emotes grouped by category, computed once at module load. */
export const EMOTES_BY_CATEGORY: Readonly<Record<EmoteCategory, readonly Emote[]>> = {
  characters,
  symbols,
  statuses,
  triumph,
  skills,
  sectors,
};

/** Reader-language aliases for tokens that have localized eMush codes (`:pa:` for French/Spanish). */
const LOCALE_TOKENS: Readonly<Record<string, Partial<Record<Locale, string>>>> = {
  ap: { fr: "pa", es: "pa" },
  mp: { fr: "pm", es: "pm" },
  hp: { fr: "pv", es: "pv" },
  morale: { fr: "moral", es: "moral" },
};

/** The token (without colons) to insert for `emote` in the reader's language. */
export function emoteToken(emote: Emote, language: string): string {
  const locale = matchLocale(language);
  return (locale && LOCALE_TOKENS[emote.id]?.[locale]) || emote.id;
}

/** Insert `:token:` at `[start, end]` in `value`, skipping if it would exceed `maxLength` so a half-token is never inserted. */
export function insertEmoteToken(
  value: string,
  start: number,
  end: number,
  token: string,
  maxLength?: number,
): { next: string; caret: number } {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const insertion = `:${token}:`;
  if (maxLength !== undefined && value.length - (to - from) + insertion.length > maxLength) {
    return { next: value, caret: to };
  }
  return {
    next: value.slice(0, from) + insertion + value.slice(to),
    caret: from + insertion.length,
  };
}

const BY_TOKEN: ReadonlyMap<string, Emote> = new Map(EMOTES.flatMap((e) => [e.id, ...e.aliases].map((t) => [t, e] as const)));

/** The emote a token (an id or an alias, without colons) names, if any. */
export const emoteFor = (token: string): Emote | undefined => BY_TOKEN.get(token);
