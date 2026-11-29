// The emote tokens (#519) and how they count in a name (#526). The art stays in `web` (web/src/emotes/emotes.ts maps
// each id to its icon); this file holds only the ids and aliases, so the server can count a name the way the client
// draws it.
//
// One id set for every language, so a message reads the same for everyone on the ship. Aliases (eMush's own codes,
// like `:pa:` for `:ap:`, and other languages' abbreviations) render for every reader too. Ids and aliases are unique
// across the whole set (web/src/emotes/emotes.test.ts).

import { CHARACTERS } from "./characters.ts";
import { MUSH_SKILLS, SKILLS } from "./skills.ts";

export type EmoteCategory = "characters" | "symbols" | "triumph" | "statuses" | "skills" | "sectors";

export interface EmoteSpec {
  id: string;
  aliases: readonly string[];
  category: EmoteCategory;
  /** The translation key of its name (alt text and tooltip); a character's name isn't translated, so it has none. */
  nameKey?: string;
}

type Spec = [id: string, nameKey: string, aliases?: string[]];
const specs = (category: EmoteCategory, list: readonly Spec[]): EmoteSpec[] =>
  list.map(([id, nameKey, aliases = []]) => ({ id, aliases, category, nameKey }));

const characters: EmoteSpec[] = CHARACTERS.map((c) => ({ id: c.id, aliases: [], category: "characters" }));

const symbols = specs("symbols", [
  ["ap", "stat.name.ap", ["pa"]],
  ["mp", "stat.name.mp", ["pm"]],
  ["hp", "stat.name.hp", ["pv"]],
  ["morale", "stat.name.morale", ["moral", "pmo"]],
  ["satiety", "emotes.names.satiety", ["full_stomach"]],
  ["mush", "emotes.names.mush"],
  ["neron", "emotes.names.neron"],
  ["fire", "emotes.names.fire"],
  ["broken", "emotes.names.broken"],
  ["hunter", "emotes.names.hunter"],
  ["oxygen", "shipResources.oxygen", ["o2"]],
  ["fuel", "shipResources.fuel"],
  ["hull", "shipResources.hull"],
  ["shield", "shipResources.plasmaShield", ["plasma"]],
  ["spore", "emotes.names.spore"],
  ["heavy", "itemAttr.heavy"],
  ["charges", "emotes.names.charges", ["charge"]],
  ["eng_ap", "resources.eng.name", ["pa_eng"]],
  ["exp_ap", "resources.exp.name", ["pa_exp"]],
  ["comp_ap", "resources.comp.name", ["pa_comp"]],
  ["garden_ap", "resources.garden.name", ["pa_garden"]],
  ["core_ap", "resources.core.name", ["pa_core"]],
  ["shoot_ap", "resources.shoot.name", ["pa_shoot"]],
  ["cook_ap", "resources.cook.name", ["pa_cook"]],
  ["heal_ap", "resources.heal.name", ["pa_heal"]],
  ["pilgred_ap", "resources.pilgred.name", ["pa_pilgred"]],
]);

const triumph = specs("triumph", [
  ["triumph", "emotes.names.triumph"],
  ["mush_triumph", "emotes.names.mush_triumph", ["triumph_mush"]],
  ["daedalus_triumph", "emotes.names.daedalus_triumph"],
  ["win_triumph", "emotes.names.win_triumph"],
  ["other_triumph", "emotes.names.other_triumph"],
]);

/** The 37 status icons, by the icon's file name; a status the game already names reuses that name. */
const statuses = specs("statuses", [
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
  // `:mush:` is the game symbol; the status's own icon (file `mush`) gets its own id.
  ["mush_status", "emotes.names.mush_status"],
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
]);

/** Skills that fall back to the empty slot icon, so they have no emote (web/src/art/assets.ts, `skillIcons`). */
const SKILLS_WITHOUT_ICON: ReadonlySet<string> = new Set(["slimetrap"]);
const skills: EmoteSpec[] = [...SKILLS, ...MUSH_SKILLS]
  .filter((id) => !SKILLS_WITHOUT_ICON.has(id))
  .map((id) => ({ id, aliases: [], category: "skills", nameKey: `skills.names.${id}` }));

/** Planet sector tags, by the game's tag; two get a suffix since `:oxygen:` is the resource and `:unknown:` is vague. */
export const SECTOR_EMOTE_TAGS = [
  "forest", "mountain", "swamp", "desert", "ocean", "cave", "ruminant", "predator", "intelligent", "insect", "mankarog",
  "hydrocarbon", "cold", "hot", "strong_wind", "sismic_activity", "volcanic_activity", "ruins", "wreck", "fruit_trees",
  "lost", "storm", "landing",
] as const;
const NEW_SECTOR_NAMES: ReadonlySet<string> = new Set(["storm", "landing"]);
const sectors = specs("sectors", [
  ...SECTOR_EMOTE_TAGS.map((tag): Spec => [tag, NEW_SECTOR_NAMES.has(tag) ? `emotes.names.${tag}` : `astro.tags.${tag.toUpperCase()}`]),
  // The archive has both spellings; the game's tag is CRISTAL_FIELD.
  ["crystal_field", "astro.tags.CRISTAL_FIELD", ["cristal_field"]],
  ["oxygen_sector", "astro.tags.OXYGEN"],
  ["unknown_sector", "astro.unknown"],
]);

/** Every emote, in picker order: by category, then as listed. */
export const EMOTE_SPECS: readonly EmoteSpec[] = [...characters, ...symbols, ...triumph, ...statuses, ...skills, ...sectors];

const TOKENS: ReadonlySet<string> = new Set(EMOTE_SPECS.flatMap((e) => [e.id, ...e.aliases]));

/** Whether a token (without colons) is an emote's id or alias. */
export const isEmoteToken = (token: string): boolean => TOKENS.has(token);

// ---- Tokenizing ------------------------------------------------------------
// A token is `:` + 2-32 of `a-z`, `0-9`, `_` + `:`. One that isn't a known id or alias stays as typed text, and its
// closing colon can still open the next token, so `12:30:ap:` renders `:ap:`. Uppercase and one-letter tokens never
// match.

export type Piece = { text: string } | { token: string };

const TOKEN = /:([a-z0-9_]{2,32}):/g;

/** Splits text into plain text and emote tokens. Pure: it takes the lookup, so tests need no list. */
export function tokenize(text: string, isEmote: (token: string) => boolean = isEmoteToken): Piece[] {
  const pieces: Piece[] = [];
  let start = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    const token = m[1]!;
    if (!isEmote(token)) {
      TOKEN.lastIndex = m.index + token.length + 1; // retry from the closing colon
      continue;
    }
    if (m.index > start) pieces.push({ text: text.slice(start, m.index) });
    pieces.push({ token });
    start = TOKEN.lastIndex;
  }
  if (start < text.length) pieces.push({ text: text.slice(start) });
  return pieces;
}

// ---- Name lengths ----------------------------------------------------------
// A name's length (channel, thread, setup) counts a known emote as one character (owner, 2026-11-28, #526), so
// `:frieda:` takes 1 of a channel name's 24, not 8. Its raw length is still capped, at NAME_RAW_FACTOR times the
// limit, so a name full of long tokens can't grow without bound in the state and the log.

export const NAME_RAW_FACTOR = 4;

/** The raw-length cap for a name whose counted length is `max`. */
export const nameRawCap = (max: number): number => max * NAME_RAW_FACTOR;

/** A name's length as players see it: each known emote counts as one character. */
export function nameLength(text: string): number {
  return tokenize(text).reduce((n, p) => n + ("token" in p ? 1 : p.text.length), 0);
}

/** Whether a name fits a limit of `max`: counted length at most `max`, raw length at most its raw cap. */
export function nameFits(text: string, max: number): boolean {
  return text.length <= nameRawCap(max) && nameLength(text) <= max;
}

/** The longest start of `text` that fits a limit of `max`, never cutting an emote in half. */
export function clipName(text: string, max: number): string {
  if (nameFits(text, max)) return text;
  const raw = nameRawCap(max);
  let out = "";
  let count = 0;
  for (const p of tokenize(text)) {
    if ("token" in p) {
      const t = `:${p.token}:`;
      if (count + 1 > max || out.length + t.length > raw) break;
      out += t;
      count += 1;
    } else {
      const take = Math.min(p.text.length, max - count, raw - out.length);
      out += p.text.slice(0, take);
      count += take;
      if (take < p.text.length) break;
    }
  }
  return out;
}
