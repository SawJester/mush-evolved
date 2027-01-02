// Display names for ids the server sends: rooms, equipment, items, crew, and log
// events. The server never sends English text (see the i18n skill); these
// helpers turn ids into the player's language. Call `useNames()` in a
// component so it re-renders when the language changes.

import { BLUEPRINTS, CAT_ITEM, CUSTOMIZED_BLASTER_ITEM, REBEL_BLASTER_ITEM, SUPPORT_DRONE_ITEM, TREE_POT_ITEM, DELOGGED_KEY, placeNameKey, SOMEONE, tokenize, characterGivenName, characterName, type CharacterId, type DeathCause, hybridParents, type IncidentId, itemDescriptionKey, neronLinePools, type SystemMessage, interfaceId, PATROL_INTERFACE, PATROL_SHIPS, type ItemView, type LogEntry, type LogParams, type RoomId } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { emoteFor } from "../emotes/emotes.ts";
import { spokenPieces } from "../emotes/spoken.ts";
import { ACTION_NAME_KEYS } from "./actionNames.ts";
import { dynamicKey } from "./dynamicKey.ts";
import { genderContext, logGenderContext } from "./logContext.ts";

/** How a piece of text is drawn; a key is absent when off. */
type TextStyle = { bold?: true; italic?: true };
/** One piece of a rendered log line: text (plain, bold or italic), or an emote token. */
export type LogPiece = ({ text: string } & TextStyle) | { token: string };
/** What a log line or system message carries for its text: a NERON announcement may also have a mood line and quips (#555). */
export type LogLike = Pick<LogEntry, "key" | "params" | "maskedActor"> & Pick<SystemMessage, "line" | "quips">;

/** Log params that hold a player or item name and render bold in log lines. */
const BOLD_LOG_PARAMS = new Set(["name", "target", "body", "item", "plant", "cat", "drone", "droneShort"]);

/** The items a renamed one of which is called "Zap the Blaster". */
const BLASTERS: ReadonlySet<string> = new Set([CUSTOMIZED_BLASTER_ITEM, REBEL_BLASTER_ITEM]);

type ParamValue = ({ text: string } & TextStyle) | readonly LogPiece[];

/**
 * Splits a translated log line into pieces (#521). String params go in as `\uE000<n>\uE001` markers, so the
 * template's text can be told apart from them: only template text is searched for `:tokens:`, and each param comes
 * back as literal text (bold for player and item names), so a custom name like `:mush:` can never draw an emote.
 * Template text in `<b>` is bold and in `<i>` italic (#957), and they nest; a tag typed in a param stays as typed.
 */
const STYLE_TAG = /(<\/?[bi]>)/;
const PARAM_MARK = /\uE000(\d+)\uE001/g;
function logPiecesOf(line: string, values: readonly ParamValue[]): LogPiece[] {
  const pieces: LogPiece[] = [];
  const text = (t: string, { bold, italic }: TextStyle) => {
    if (!t) return;
    const last = pieces[pieces.length - 1];
    if (last && "text" in last && last.bold === bold && last.italic === italic) last.text += t;
    else pieces.push({ text: t, ...(bold && { bold }), ...(italic && { italic }) });
  };
  // The template tags open at this point; a param inside them takes their style on top of its own.
  const style: TextStyle = {};
  const pushValue = (value: ParamValue | undefined) => {
    if (!value) return;
    if ("text" in value) text(value.text, { ...style, ...value });
    else for (const p of value) "token" in p ? pieces.push(p) : text(p.text, { ...style, ...p });
  };
  const templateText = (t: string) => {
    for (const p of tokenize(t, (token) => emoteFor(token) !== undefined)) "token" in p ? pieces.push(p) : text(p.text, style);
  };
  const template = (t: string) => {
    for (const part of t.split(STYLE_TAG)) {
      if (part === "<b>") style.bold = true;
      else if (part === "</b>") delete style.bold;
      else if (part === "<i>") style.italic = true;
      else if (part === "</i>") delete style.italic;
      else templateText(part);
    }
  };
  let start = 0;
  for (const m of line.matchAll(PARAM_MARK)) {
    template(line.slice(start, m.index));
    pushValue(values[Number(m[1])]);
    start = m.index + m[0].length;
  }
  template(line.slice(start));
  return pieces;
}

/** Each string or piece-list param swapped for a marker `logPiecesOf` finds again; numbers stay numbers, for plurals. */
function markParams(params: Record<string, string | number | readonly LogPiece[]>): { marked: Record<string, string | number>; values: ParamValue[] } {
  const values: ParamValue[] = [];
  const marked: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === "number") {
      marked[k] = v;
    } else {
      marked[k] = `\uE000${values.length}\uE001`;
      values.push(typeof v === "string" ? (BOLD_LOG_PARAMS.has(k) ? { text: v, bold: true } : { text: v }) : v);
    }
  }
  return { marked, values };
}


export function useNames() {
  const { t, i18n } = useTranslation();
  // Dynamic keys, so the id falls back to itself when a catalog lacks it.
  const lookup = (group: "rooms" | "equipment" | "items", id: string): string => t(dynamicKey(`${group}.${id}`), { defaultValue: id });
  // A member lost on a planet is in a place of their own (`lostPlace`), all named alike.
  const room = (id: RoomId) => lookup("rooms", placeNameKey(id));
  const skill = (id: string) => t(dynamicKey(`skills.names.${id}`), { defaultValue: id });
  const equipment = (type: string) => lookup("equipment", type);
  /** One piece of equipment by name: a patrol ship's interface is named for its ship ("Patrol ship Longane", "Pasiphae"). */
  const equipmentOf = ({ id, type }: { id: string; type: string }) => {
    const ship = type === PATROL_INTERFACE ? PATROL_SHIPS.find((s) => interfaceId(s) === id) : undefined;
    return ship ? room(ship.id) : equipment(type);
  };
  const equipmentDescription = (type: string): string | undefined => {
    const key = `equipmentDescriptions.${type}`;
    return i18n.exists(key) ? t(dynamicKey(key)) : undefined;
  };
  const itemDescription = (type: string): string | undefined => {
    const key = `itemDescriptions.${itemDescriptionKey(type)}`;
    return i18n.exists(key) ? t(dynamicKey(key)) : undefined;
  };
  /** What a blueprint builds. */
  const built = (builds: string) => {
    const makes = BLUEPRINTS[builds]?.makes;
    return makes && "item" in makes ? lookup("items", makes.item) : lookup("equipment", makes ? makes.equipment : builds);
  };
  /** A blueprint is named for what it builds; an iTrackie for its owner (#916), "Chun's iTrackie"; a lockbox for its capsules; a graft hybrid (#438) for its two parents, lower-numbered first. */
  const item = (type: string, builds?: string, owner?: string, holds?: string) => {
    const parents = hybridParents(type);
    if (parents) return t(($) => $.items.hybridOf, { a: lookup("items", parents[0]), b: lookup("items", parents[1]), defaultValue: type });
    if (owner !== undefined) return t(($) => $.items.itrackieOf, { name: characterGivenName(owner), defaultValue: type });
    if (holds !== undefined) return t(($) => $.items.lockboxOf, { capsule: lookup("items", holds), defaultValue: type });
    if (builds === undefined) return lookup("items", type);
    const thing = built(builds);
    return t(($) => $.items.blueprintOf, { thing, defaultValue: type });
  };
  /** An item as the view has it: a blueprint is named for what it builds, a skill book for its skill, an iTrackie for its owner, a lockbox for its capsules, a planted hydropot for its plant. */
  const itemOf = (it: Pick<ItemView, "type" | "builds" | "teaches" | "holds" | "plant" | "ownerCharacter">) =>
    it.plant !== undefined
      ? t(($) => $.itemAttr.plantOf, { item: item(it.plant.species) })
      : it.teaches === undefined
        ? item(it.type, it.builds, it.ownerCharacter, it.holds)
        : t(($) => $.items.bookOf, { skill: skill(it.teaches), defaultValue: it.type });
  /** The short label along an item's face: a skill book's skill, a blueprint's product, a lockbox's capsules. */
  const itemLabel = (it: Pick<ItemView, "builds" | "teaches" | "holds">): string | undefined => {
    if (it.teaches !== undefined) return skill(it.teaches);
    if (it.builds !== undefined) return built(it.builds);
    return it.holds === undefined ? undefined : lookup("items", it.holds);
  };
  /** A support drone's name with its serial (#411): "Robbie #42". The name is a proper name and isn't translated. */
  const drone = (name: string, serial: number) => t(($) => $.itemAttr.droneName, { name, serial });
  /** A drone upgrade id (shared/src/drones.ts, #412): "Firefighter". */
  const droneUpgrade = (id: string) => t(dynamicKey(`drones.upgrades.${id}`), { defaultValue: id });
  /** A character's favourite song on the jukebox (#477): "Night Flowers by Rob Vivan". */
  const jukeboxSong = (character: string) => t(dynamicKey(`jukebox.songs.${character}`), { defaultValue: character });
  /** A hostile NPC's kind as a name on its own, for a heading: "Intruder"; with its own name, if it has one: "Pirate (Steve)". */
  const hostileName = (kind: string, name?: string): string => {
    const kindName = t(dynamicKey(`hostiles.names.${kind}`), { defaultValue: kind });
    return name === undefined ? kindName : t(($) => $.hostiles.named, { kind: kindName, name });
  };
  /** A hostile NPC (shared/src/hostiles.ts) in a sentence: its kind with its article, lowercase ("the intruder"), or "Pirate (Steve)" for a named one (owner, 2026-12-06). */
  const hostile = (kind: string, name?: string): string =>
    name === undefined ? t(dynamicKey(`hostiles.kinds.${kind}`), { defaultValue: kind }) : hostileName(kind, name);
  const research = (id: string): string => t(dynamicKey(`research.names.${id}`), { defaultValue: id });
  const project = (id: string): string => t(dynamicKey(`projects.names.${id}`), { defaultValue: id });
  const incident = (id: IncidentId): string => t(($) => $.incidents.names[id]);
  const title = (id: string) => t(dynamicKey(`titles.names.${id}`), { defaultValue: id });
  const gloryCause = (id: string) => t(dynamicKey(`glory.causes.${id}`), { defaultValue: id });
  const rebelBase = (id: string) => t(dynamicKey(`comms.rebels.${id}.name`), { defaultValue: id });
  const minigame = (id: string) => t(dynamicKey(`minigames.types.${id}`), { defaultValue: id });
  const action = (type: string) => {
    const key = (ACTION_NAME_KEYS as Partial<Record<string, string>>)[type];
    return key ? t(dynamicKey(key), { defaultValue: type }) : type;
  };

  const sampleCounts = (list: string): LogPiece[] => {
    const entries = list.split(",").map((entry) => {
      const [character = "", count = "0"] = entry.split(":");
      const { marked, values } = markParams({ name: characterGivenName(character), count: Number(count) });
      return logPiecesOf(String(t(($) => $.logEvent.sampleCount, marked)), values);
    });
    const markers = entries.map((_, i) => `\uE000${i}\uE001`);
    return logPiecesOf(new Intl.ListFormat(i18n.language, { type: "unit" }).format(markers), entries);
  };

  /**
   * A thing with a name in a log line (#965): its name in bold, then what it is, "Bob the Banana Plant". `type` is its
   * item type, and `species` its plant's.
   */
  const namedThing = (name: string, type: string, species?: string): LogPiece[] => {
    const { marked, values } = markParams({ name });
    const nameMark = { name: String(marked.name) };
    const phrase = (): string => {
      if (species !== undefined) return t(($) => $.namedThing.plant, { ...nameMark, species: item(species) });
      if (type === SUPPORT_DRONE_ITEM) return t(($) => $.namedThing.drone, nameMark);
      if (type === CAT_ITEM) return t(($) => $.namedThing.cat, nameMark);
      if (BLASTERS.has(type)) return t(($) => $.namedThing.blaster, nameMark);
      return t(($) => $.namedThing.other, { ...nameMark, item: item(type) });
    };
    return logPiecesOf(phrase(), values);
  };
  /** The named thing a line's `item` params are about, or undefined when it has no name (or the entry predates #965). */
  const namedItem = ({ item: type, itemName, itemSerial, itemSpecies }: LogParams): LogPiece[] | undefined => {
    if (typeof type !== "string") return undefined;
    if (type === CAT_ITEM && itemName === undefined) return namedThing(lookup("items", CAT_ITEM), CAT_ITEM);
    if (typeof itemName !== "string") return undefined;
    const name = typeof itemSerial === "number" ? drone(itemName, itemSerial) : itemName;
    return namedThing(name, type, typeof itemSpecies === "string" ? itemSpecies : undefined);
  };

  /** A log entry as text and emote pieces (#521): emotes only from the template, params always as text (bold for player and item names). `room`, `other` (a door's far room), `item` (with `owner`, a character id, for an iTrackie, or `holds`, an item id, for a lockbox), `research`, `project`, `equipment`, `action`, `title`, `skill`, `status`, `base` (a rebel base), `direction` (a heading), `entry` (a Xyloph entry), `cause` (a cause of death) and `song`/`song1`..`song3` (a jukebox song, by character) params are ids and get translated; `itemName`, `itemSerial` and `itemSpecies` name the `item` ("Bob the Banana Plant", #965); `drone` and `serial` make a drone's name (`droneShort` in a template is the name alone), `plant` is a named plant's name and `item` its species, and `upgrade` is a drone upgrade, `hunter` a hunter's kind, `hostile` a hostile NPC's kind; `name`, `target` and `body` are character ids; `tested` and `spoiledBy` are an assay's counts by character; `flavour` (Examine's flavour text, #574) is appended after the line. */
  const logPieces = ({ key, params = {}, maskedActor, line: moodLine, quips = [] }: LogLike): LogPiece[] => {
    if (key === DELOGGED_KEY && maskedActor) {
      const { marked, values } = markParams({ name: characterGivenName(maskedActor) });
      return logPiecesOf(String(t(($) => $.logEvent.deloggedRevealed, marked)), values);
    }
    const resolved: Record<string, string | number | readonly LogPiece[]> = { ...params };
    if (typeof params.room === "string") resolved.room = room(params.room);
    // A door's far side (`doorReported`, shared/src/actions/report.ts).
    if (typeof params.other === "string") resolved.other = room(params.other);
    if (typeof params.item === "string") {
      const builds = typeof params.builds === "string" ? params.builds : undefined;
      const owner = typeof params.owner === "string" ? params.owner : undefined;
      const holds = typeof params.holds === "string" ? params.holds : undefined;
      resolved.item = item(params.item, builds, owner, holds);
    }
    const named = namedItem(params);
    if (named) resolved.item = named;
    // A named plant's own lines: its name, and its species as `item` (missing on older entries, which show the name alone).
    if (typeof params.plant === "string" && typeof params.item === "string") resolved.plant = namedThing(params.plant, TREE_POT_ITEM, params.item);
    if (typeof params.research === "string") resolved.research = research(params.research);
    if (typeof params.project === "string") resolved.project = project(params.project);
    if (typeof params.equipment === "string") resolved.equipment = equipment(params.equipment);
    if (typeof params.action === "string") resolved.action = action(params.action);
    if (typeof params.title === "string") resolved.title = title(params.title);
    if (typeof params.skill === "string") resolved.skill = skill(params.skill);
    if (typeof params.status === "string") resolved.status = t(dynamicKey(`status.${params.status}`), { defaultValue: params.status });
    if (typeof params.base === "string") resolved.base = rebelBase(params.base);
    if (typeof params.minigame === "string") resolved.minigame = minigame(params.minigame);
    if (typeof params.merchant === "string") resolved.merchant = t(dynamicKey(`comms.merchants.kinds.${params.merchant}`), { defaultValue: params.merchant });
    if (typeof params.direction === "string") resolved.direction = t(dynamicKey(`astro.directions.${params.direction}`), { defaultValue: params.direction });
    // A drone's `drone` (its name) and `serial` (shared/src/drones.ts) come together as one name.
    if (typeof params.drone === "string") {
      const droneName = typeof params.serial === "number" ? drone(params.drone, params.serial) : params.drone;
      resolved.drone = namedThing(droneName, SUPPORT_DRONE_ITEM);
      resolved.droneShort = droneName;
    }
    if (typeof params.upgrade === "string") resolved.upgrade = droneUpgrade(params.upgrade);
    if (typeof params.hunter === "string") resolved.hunter = t(dynamicKey(`turret.kinds.${params.hunter}`), { defaultValue: params.hunter });
    // Schrödinger's name defaults to the localized item name unless renamed (`params.cat`).
    resolved.cat = namedThing(typeof params.cat === "string" ? params.cat : lookup("items", CAT_ITEM), CAT_ITEM);
    // A hostile NPC's kind (shared/src/hostiles.ts), with its article: "the intruder".
    if (typeof params.hostile === "string") resolved.hostile = hostile(params.hostile, typeof params.hostileName === "string" ? params.hostileName : undefined);
    // A second hostile's kind in the same line: a vermin's mate (owner, 2026-12-08).
    if (typeof params.partner === "string") resolved.partner = hostile(params.partner);
    if (typeof params.entry === "string") resolved.entry = t(dynamicKey(`comms.xyloph.${params.entry}`), { defaultValue: params.entry });
    // A cause of death (shared/src/death.ts, #177), agreeing with the dead character, who is always `name` (#416).
    if (typeof params.cause === "string")
      resolved.cause = t(dynamicKey(`deathCause.${params.cause}`), { defaultValue: params.cause, context: genderContext(params.name) });
    // A glory cause (shared/src/glory.ts, #549).
    if (typeof params.gloryCause === "string") resolved.gloryCause = gloryCause(params.gloryCause);
    // The jukebox's songs (shared/src/jukebox.ts), by the character whose favourite each is.
    for (const song of ["song", "song1", "song2", "song3"] as const) if (typeof params[song] === "string") resolved[song] = jukeboxSong(params[song]);
    // A ninja's name is `SOMEONE` (shared/src/log.ts): "someone", capitalized when the line starts with it.
    // All-seeing replays also carry `maskedActor`, shown as "someone (Chao)" (#486).
    const maskedLabel = maskedActor ? t(($) => $.logEvent.someoneRevealed, { name: characterGivenName(maskedActor) }) : t(($) => $.logEvent.someone);
    for (const who of ["name", "target", "body"] as const)
      if (typeof params[who] === "string") resolved[who] = params[who] === SOMEONE ? maskedLabel : characterGivenName(params[who]);
    // An assay's "chun:3,paola:1" lists (shared/src/actions/research.ts): "Chun ×3, Paola ×1".
    for (const list of ["tested", "spoiledBy"] as const) if (typeof params[list] === "string") resolved[list] = sampleCounts(params[list]);
    // Gendered wording (#505): `<key>_female` / `<key>_male` before the plain, gender-free key.
    // A NERON announcement's mood line (#555): `neronLines.<line>` instead of the neutral text, each quip (`quip`,
    // `quip2`, ...) the stored entry of its pool. A line missing from the locale falls back to the neutral text.
    const moodKey = moodLine !== undefined && i18n.exists(`neronLines.${moodLine}`) ? `neronLines.${moodLine}` : undefined;
    if (moodKey) {
      // A quip may name the line's own params (the title quips: `{{title}}`, `{{name}}`), as plain text.
      const plainParams = Object.fromEntries(Object.entries(resolved).filter((e): e is [string, string | number] => typeof e[1] !== "object"));
      neronLinePools(moodLine!).forEach((pool, i) => {
        resolved[i === 0 ? "quip" : `quip${i + 1}`] = t(dynamicKey(`neronQuips.${pool}.${quips[i] ?? 0}`), { ...plainParams, defaultValue: "" });
      });
    }
    const { marked, values } = markParams(resolved);
    // A line with an article before `{{item}}` ("the {{item}}") has a `_named` wording without it, for a named thing (#965).
    const namedKey = `logEvent.${key}_named`;
    const lineKey = named && i18n.exists(namedKey) ? namedKey : `logEvent.${key}`;
    const line: string = t(dynamicKey(moodKey ?? lineKey), { ...marked, context: logGenderContext(key, params), defaultValue: key });
    const pieces = logPiecesOf(line, values);
    // Examine's flavour text (#574; a path under `examineFlavour`, by type only) follows the line when the type has one.
    const flavour = typeof params.flavour === "string" ? t(dynamicKey(`examineFlavour.${params.flavour}`), { defaultValue: "" }) : "";
    if (flavour) pieces.push({ text: ` ${flavour}` });
    // A line may start with a lowercase name: "someone", or a hostile's "the intruder".
    const first = pieces[0];
    if (first && "text" in first && (Object.values(params).includes(SOMEONE) || typeof params.hostile === "string"))
      first.text = first.text.charAt(0).toLocaleUpperCase() + first.text.slice(1);
    return pieces;
  };
  /** A log line as plain text, for the screen-reader announcer: each emote is read as its name. */
  const logLine = (entry: LogLike): string =>
    spokenPieces(logPieces(entry), t);

  /** A cause of death (#416), agreeing with who died. One with no label (renamed, or not yet translated) reads Unknown. */
  const deathCause = (cause: DeathCause, who: CharacterId) =>
    i18n.exists(`deathCause.${cause}`) ? t(($) => $.deathCause[cause], { context: genderContext(who) }) : t(($) => $.gameOver.causeUnknown);
  return { deathCause, room, equipment, equipmentOf, equipmentDescription, item, itemDescription, built, itemOf, itemLabel, drone, droneUpgrade, hostile, hostileName, jukeboxSong, research, project, skill, incident, title, gloryCause, rebelBase, minigame, action, character: characterName, characterGiven: characterGivenName, logLine, logPieces };
}
