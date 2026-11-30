// The emote list (#519): every `:token:` a player can type in chat or that plain text can carry. The ids, aliases and
// names live in shared (`EMOTE_SPECS`, so the server can count a name's length the way the client draws it, #526);
// this file adds each one's icon. The server never draws them: text stays raw everywhere and each reader's client
// turns tokens into icons.

import { EMOTE_SPECS, type EmoteCategory, type EmoteSpec, characterName, isCharacterId } from "@mush2/shared";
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
  RESOURCE_ICONS,
  SATIETY_ICON,
  SHIP_RESOURCE_ICONS,
  SPORE_ICON,
  STATUS_ICON_FILES,
  TRIUMPH_ICONS,
  astroTagIcon,
  bustIcon,
  ownSkillIcon,
} from "../art/assets.ts";

export type { EmoteCategory };

export interface Emote extends EmoteSpec {
  /** A character's name, which isn't translated, in place of a `nameKey`. */
  label?: string;
  /** A bundled asset URL. Never a URL taken from text. */
  url: string;
}

const SYMBOL_ICONS: Readonly<Record<string, string | undefined>> = {
  ap: AP_SLOT_ICON,
  mp: MP_SLOT_ICON,
  hp: HP_ICON,
  morale: MORALE_ICON,
  satiety: SATIETY_ICON,
  mush: MUSH_ICON,
  neron: NERON_ICON,
  fire: FIRE_ICON,
  broken: BROKEN_ICON,
  hunter: SHIP_RESOURCE_ICONS.hunters,
  oxygen: SHIP_RESOURCE_ICONS.oxygen,
  fuel: SHIP_RESOURCE_ICONS.fuel,
  hull: SHIP_RESOURCE_ICONS.hull,
  shield: SHIP_RESOURCE_ICONS.plasmaShield,
  spore: SPORE_ICON,
  heavy: ITEM_ATTR_ICONS.heavy,
  charges: CHARGES_ICON,
  eng_ap: RESOURCE_ICONS.eng,
  exp_ap: RESOURCE_ICONS.exp,
  comp_ap: RESOURCE_ICONS.comp,
  garden_ap: RESOURCE_ICONS.garden,
  core_ap: RESOURCE_ICONS.core,
  shoot_ap: RESOURCE_ICONS.shoot,
  cook_ap: RESOURCE_ICONS.cook,
  heal_ap: RESOURCE_ICONS.heal,
  pilgred_ap: RESOURCE_ICONS.pilgred,
};

/** Sector emotes whose icon file isn't `tag_<id>`. The archive spells crystal `cristal`, as the game's tag does. */
const SECTOR_ICON_TAGS: Readonly<Record<string, string>> = { crystal_field: "cristal_field", oxygen_sector: "oxygen", unknown_sector: "unknown" };

function iconOf(e: EmoteSpec): string | undefined {
  switch (e.category) {
    // The 16px pixel bust (as on the minimap and item owners), not the chibi mini portrait.
    case "characters":
      return isCharacterId(e.id) ? bustIcon(e.id) : undefined;
    case "symbols":
      return SYMBOL_ICONS[e.id];
    case "triumph":
      return TRIUMPH_ICONS[e.id];
    case "statuses":
      return STATUS_ICON_FILES[e.id === "mush_status" ? "mush" : e.id];
    case "skills":
      return ownSkillIcon(e.id);
    case "sectors":
      return astroTagIcon(SECTOR_ICON_TAGS[e.id] ?? e.id);
  }
}

/** Every emote, in picker order: by category, then as listed. emotes.test.ts checks each has an icon. */
export const EMOTES: readonly Emote[] = EMOTE_SPECS.map((e) => ({
  ...e,
  ...(e.category === "characters" && isCharacterId(e.id) && { label: characterName(e.id) }),
  url: iconOf(e)!,
}));

/** Picker tab order (#522): Characters, Game, Statuses, Triumph, Skills, Sectors. */
export const PICKER_CATEGORIES: readonly EmoteCategory[] = ["characters", "symbols", "statuses", "triumph", "skills", "sectors"];

/** Emotes grouped by category, computed once at module load. */
const inCategory = (c: EmoteCategory) => EMOTES.filter((e) => e.category === c);
export const EMOTES_BY_CATEGORY: Readonly<Record<EmoteCategory, readonly Emote[]>> = {
  characters: inCategory("characters"),
  symbols: inCategory("symbols"),
  statuses: inCategory("statuses"),
  triumph: inCategory("triumph"),
  skills: inCategory("skills"),
  sectors: inCategory("sectors"),
};

/** Reader-language aliases for tokens that have localized eMush codes (`:pa:` for French/Spanish). */
const LOCALE_TOKENS: Readonly<Record<string, Partial<Record<Locale, string>>>> = {
  ap: { fr: "pa", es: "pa" },
  mp: { fr: "pm", es: "pm" },
  hp: { fr: "pv", es: "pv" },
  morale: { fr: "moral", es: "moral" },
  eng_ap: { fr: "pa_eng", es: "pa_eng" },
  exp_ap: { fr: "pa_exp", es: "pa_exp" },
  comp_ap: { fr: "pa_comp", es: "pa_comp" },
  garden_ap: { fr: "pa_garden", es: "pa_garden" },
  core_ap: { fr: "pa_core", es: "pa_core" },
  shoot_ap: { fr: "pa_shoot", es: "pa_shoot" },
  cook_ap: { fr: "pa_cook", es: "pa_cook" },
  heal_ap: { fr: "pa_heal", es: "pa_heal" },
  pilgred_ap: { fr: "pa_pilgred", es: "pa_pilgred" },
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
