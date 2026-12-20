// Display names for ids the server sends: rooms, equipment, items, crew, and log
// events. The server never sends English text (see the i18n skill); these
// helpers turn ids into the player's language. Call `useNames()` in a
// component so it re-renders when the language changes.

import { BLUEPRINTS, DELOGGED_KEY, placeNameKey, SOMEONE, tokenize, characterGivenName, characterName, hybridParents, itemDescriptionKey, neronLinePools, type SystemMessage, type ActionType, interfaceId, PATROL_INTERFACE, PATROL_SHIPS, type ItemView, type LogEntry, type RoomId } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { emoteFor } from "../emotes/emotes.ts";
import { spokenPieces } from "../emotes/spoken.ts";
import { dynamicKey } from "./dynamicKey.ts";
import { genderContext, logGenderContext } from "./logContext.ts";

/** One piece of a rendered log line: plain or bold text, or an emote token. */
export type LogPiece = { text: string; bold?: true } | { token: string };
/** What a log line or system message carries for its text: a NERON announcement may also have a mood line and quips (#555). */
export type LogLike = Pick<LogEntry, "key" | "params" | "maskedActor"> & Pick<SystemMessage, "line" | "quips">;

/** Log params that hold a player or item name and render bold in log lines. */
const BOLD_LOG_PARAMS = new Set(["name", "target", "body", "item", "plant", "cat", "drone"]);

type ParamValue = { text: string; bold?: true } | readonly LogPiece[];

/**
 * Splits a translated log line into pieces (#521). String params go in as `\uE000<n>\uE001` markers, so the
 * template's text can be told apart from them: only template text is searched for `:tokens:`, and each param comes
 * back as literal text (bold for player and item names), so a custom name like `:mush:` can never draw an emote.
 */
const PARAM_MARK = /\uE000(\d+)\uE001/g;
function logPiecesOf(line: string, values: readonly ParamValue[]): LogPiece[] {
  const pieces: LogPiece[] = [];
  const text = (t: string, bold?: true) => {
    if (!t) return;
    const last = pieces[pieces.length - 1];
    if (last && "text" in last && Boolean(last.bold) === Boolean(bold)) last.text += t;
    else pieces.push(bold ? { text: t, bold: true } : { text: t });
  };
  const pushValue = (value: ParamValue | undefined) => {
    if (!value) return;
    if ("text" in value) text(value.text, value.bold);
    else for (const p of value) "token" in p ? pieces.push(p) : text(p.text, p.bold);
  };
  const template = (t: string) => {
    for (const p of tokenize(t, (token) => emoteFor(token) !== undefined)) "token" in p ? pieces.push(p) : text(p.text);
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

/** The name of each kind of action, for the action queue and log lines that mention one. Ready never waits in a queue. */
const ACTION_NAME_KEYS = {
  move: "actions.move",
  take: "actions.take",
  drop: "actions.drop",
  dismantle: "actions.dismantle",
  access: "actions.access",
  hack: "actions.hack",
  research: "actions.research",
  spoil_research: "actions.spoilResearch",
  contaminate: "actions.contaminate",
  project: "actions.project",
  repair_pilgred: "actions.repairPilgred",
  return_to_sol: "actions.returnToSol",
  travel_to_eden: "actions.travelToEden",
  compute_eden: "actions.computeEden",
  turn_ship: "actions.turnShip",
  set_launch_key: "actions.setLaunchKey",
  travel: "actions.travel",
  leave_orbit: "actions.leaveOrbit",
  take_fuel: "actions.takeFuel",
  load_fuel: "actions.loadFuel",
  unload_fuel: "actions.unloadFuel",
  return_fuel: "actions.returnFuel",
  inject_fuel: "actions.injectFuel",
  take_oxygen: "actions.takeOxygen",
  return_oxygen: "actions.returnOxygen",
  check_combustion: "actions.checkCombustion",
  contact_sol: "actions.contactSol",
  decode_rebel: "actions.decodeRebel",
  contact_xyloph: "actions.contactXyloph",
  update_neron: "actions.updateNeron",
  contact_signal: "actions.contactSignal",
  close_deal: "actions.closeDeal",
  refuse_signal: "actions.refuseSignal",
  set_bios: "actions.setBios",
  scan_planet: "actions.scanPlanet",
  turret_attack: "actions.turretAttack",
  patrol_attack: "actions.turretAttack",
  repair_hull: "actions.repairHull",
  repair: "actions.repair",
  extinguish: "actions.extinguish",
  ignite: "actions.ignite",
  sabotage: "actions.sabotage",
  sabotage_door: "actions.sabotageDoor",
  green_jelly: "actions.greenJelly",
  reinforce: "actions.reinforce",
  upgrade_drone: "actions.upgradeDrone",
  extinguish_manually: "actions.extinguishManually",
  takeoff: "actions.takeoff",
  board_icarus: "actions.board_icarus",
  leave_icarus: "actions.leave_icarus",
  icarus_takeoff: "actions.icarus_takeoff",
  land_on_planet: "actions.land_on_planet",
  u_turn: "actions.u_turn",
  divert: "actions.divert",
  sabotage_expedition: "actions.sabotage_expedition",
  expo_plan: "actions.expo_plan",
  land: "actions.land",
  collect_scrap: "actions.collectScrap",
  renovate: "actions.renovate",
  eject: "actions.eject",
  open_capsule: "actions.openCapsule",
  open_lunchbox: "actions.openLunchbox",
  analyze_planet: "actions.analyzePlanet",
  delete_planet: "actions.deletePlanet",
  dispense: "actions.dispense",
  play_arcade: "actions.playArcade",
  listen_jukebox: "actions.listen_jukebox",
  check_jukebox: "actions.check_jukebox",
  print_blueprint: "actions.printBlueprint",
  consume: "actions.consume",
  hide: "actions.hide",
  search: "actions.search",
  snoop: "actions.snoop",
  tell_joke: "actions.tell_joke",
  retell_joke: "actions.retell_joke",
  check_spores: "actions.check_spores",
  dispense_drug: "actions.dispense_drug",
  cook: "actions.cook",
  express_cook: "actions.expressCook",
  hyperfreeze: "actions.hyperfreeze",
  build: "actions.build",
  jettison: "actions.jettison",
  install: "actions.install",
  uninstall: "actions.uninstall",
  examine: "actions.examine",
  caress: "actions.caress",
  mush_caress: "actions.mushCaress",
  bond: "actions.bond",
  flirt: "actions.flirt",
  dtt: "actions.dtt",
  stt: "actions.stt",
  extract_spore: "actions.extractSpore",
  spike: "actions.spike",
  body_transfer: "actions.bodyTransfer",
  reset_skills: "actions.resetSkills",
  mass_mouldering: "actions.massMouldering",
  demoralize: "actions.demoralize",
  give_disease: "actions.giveDisease",
  trap_room: "actions.trapRoom",
  grow_fairy_ring: "actions.growFairyRing",
  tap_fairy_ring: "actions.tapFairyRing",
  nightmare: "actions.nightmare",
  tube_transfer: "actions.tubeTransfer",
  consume_spore: "actions.consumeSpore",
  fungal_cuisine: "actions.fungalCuisine",
  lie_down: "actions.lieDown",
  report_fire: "actions.reportFire",
  report_equipment: "actions.reportEquipment",
  report_door: "actions.reportDoor",
  get_up: "actions.getUp",
  guard: "actions.guard",
  stop_guarding: "actions.stopGuarding",
  enter_nimble: "actions.enterNimble",
  exit_nimble: "actions.exitNimble",
  hide_symptoms: "actions.hideSymptoms",
  show_symptoms: "actions.showSymptoms",
  become_ninja: "actions.becomeNinja",
  delog: "actions.delog",
  radio_piracy: "actions.radioPiracy",
  radio_piracy_room: "actions.radioPiracy",
  factory_reset: "actions.factoryReset",
  become_normal: "actions.becomeNormal",
  accommodate: "actions.accommodate",
  accept_accommodation: "actions.acceptAccommodation",
  stop_accommodation: "actions.stopAccommodation",
  shower: "actions.shower",
  sneaky_shower: "actions.sneakyShower",
  heal: "actions.heal",
  self_heal: "actions.selfHeal",
  surgery: "actions.surgery",
  use_bandage: "actions.useBandage",
  ultraheal: "actions.ultraheal",
  public_projection: "actions.publicProjection",
  remove_spore: "actions.removeSpore",
  query_pheromodem: "actions.queryPheromodem",
  vaccinate: "actions.vaccinate",
  punch: "actions.punch",
  throw_out: "actions.throwOut",
  interrogate: "actions.interrogate",
  chitchat: "actions.chitchat",
  premonition: "actions.premonition",
  comfort: "actions.comfort",
  anathema: "actions.anathema",
  protect: "actions.protect",
  coup: "actions.coup",
  issue_mission: "actions.issueMission",
  swap_character: "actions.swapCharacter",
  fiery_speech: "actions.fierySpeech",
  boring_speech: "actions.boringSpeech",
  attack: "actions.attack",
  pick_skill: "actions.pickSkill",
  apprenticeship: "actions.apprenticeship",
  become_genius: "actions.becomeGenius",
  ceasefire: "actions.ceasefire",
  end_ceasefire: "actions.endCeasefire",
  read_book: "actions.readBook",
  tear: "actions.tear",
  write_post_it: "actions.writePostIt",
  print_list: "actions.printList",
  warp_to_planet: "actions.warpToPlanet",
  water: "actions.water",
  treat: "actions.treat",
  sow: "actions.sow",
  graft: "actions.graft",
  claim_slot: "actions.claimSlot",
  withdraw_slot: "actions.withdrawSlot",
  mark_done: "actions.markDone",
  cancel_plan: "actions.cancelPlan",
  summon: "actions.summon",
} as const satisfies Record<Exclude<ActionType, "ready">, string>;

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
  /** A blueprint is named for what it builds; a graft hybrid (#438) for its two parents, lower-numbered first. */
  const item = (type: string, builds?: string) => {
    const parents = hybridParents(type);
    if (parents) return t(($) => $.items.hybridOf, { a: lookup("items", parents[0]), b: lookup("items", parents[1]), defaultValue: type });
    if (builds === undefined) return lookup("items", type);
    const thing = built(builds);
    return t(($) => $.items.blueprintOf, { thing, defaultValue: type });
  };
  /** An item as the view has it: a blueprint is named for what it builds, a skill book for its skill, a planted hydropot for its plant. */
  const itemOf = (it: Pick<ItemView, "type" | "builds" | "teaches" | "plant">) =>
    it.plant !== undefined
      ? t(($) => $.itemAttr.plantOf, { item: item(it.plant.species) })
      : it.teaches === undefined
        ? item(it.type, it.builds)
        : t(($) => $.items.bookOf, { skill: skill(it.teaches), defaultValue: it.type });
  /** The short label along an item's face: a skill book's skill, a blueprint's product. */
  const itemLabel = (it: Pick<ItemView, "builds" | "teaches">) =>
    it.teaches !== undefined ? skill(it.teaches) : it.builds !== undefined ? built(it.builds) : undefined;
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
  const title = (id: string) => t(dynamicKey(`titles.names.${id}`), { defaultValue: id });
  const gloryCause = (id: string) => t(dynamicKey(`glory.causes.${id}`), { defaultValue: id });
  const rebelBase = (id: string) => t(dynamicKey(`comms.rebels.${id}.name`), { defaultValue: id });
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

  /** A log entry as text and emote pieces (#521): emotes only from the template, params always as text (bold for player and item names). `room`, `other` (a door's far room), `item`, `research`, `project`, `equipment`, `action`, `title`, `skill`, `status`, `base` (a rebel base), `direction` (a heading), `entry` (a Xyloph entry), `cause` (a cause of death) and `song`/`song1`..`song3` (a jukebox song, by character) params are ids and get translated; `drone` and `serial` make a drone's name, and `upgrade` is a drone upgrade, `hostile` a hostile NPC's kind; `name`, `target` and `body` are character ids; `tested` and `spoiledBy` are an assay's counts by character; `flavour` (Examine's flavour text, #574) is appended after the line. */
  const logPieces = ({ key, params = {}, maskedActor, line: moodLine, quips = [] }: LogLike): LogPiece[] => {
    if (key === DELOGGED_KEY && maskedActor) {
      const { marked, values } = markParams({ name: characterGivenName(maskedActor) });
      return logPiecesOf(String(t(($) => $.logEvent.deloggedRevealed, marked)), values);
    }
    const resolved: Record<string, string | number | readonly LogPiece[]> = { ...params };
    if (typeof params.room === "string") resolved.room = room(params.room);
    // A door's far side (`doorReported`, shared/src/actions/report.ts).
    if (typeof params.other === "string") resolved.other = room(params.other);
    if (typeof params.item === "string") resolved.item = item(params.item, typeof params.builds === "string" ? params.builds : undefined);
    if (typeof params.research === "string") resolved.research = research(params.research);
    if (typeof params.project === "string") resolved.project = project(params.project);
    if (typeof params.equipment === "string") resolved.equipment = equipment(params.equipment);
    if (typeof params.action === "string") resolved.action = action(params.action);
    if (typeof params.title === "string") resolved.title = title(params.title);
    if (typeof params.skill === "string") resolved.skill = skill(params.skill);
    if (typeof params.status === "string") resolved.status = t(dynamicKey(`status.${params.status}`), { defaultValue: params.status });
    if (typeof params.base === "string") resolved.base = rebelBase(params.base);
    if (typeof params.merchant === "string") resolved.merchant = t(dynamicKey(`comms.merchants.kinds.${params.merchant}`), { defaultValue: params.merchant });
    if (typeof params.direction === "string") resolved.direction = t(dynamicKey(`astro.directions.${params.direction}`), { defaultValue: params.direction });
    // A drone's `drone` (its name) and `serial` (shared/src/drones.ts) come together as one name.
    if (typeof params.drone === "string" && typeof params.serial === "number") resolved.drone = drone(params.drone, params.serial);
    if (typeof params.upgrade === "string") resolved.upgrade = droneUpgrade(params.upgrade);
    // Schrödinger's name defaults to the localized item name unless renamed (`params.cat`).
    if (typeof params.cat !== "string") resolved.cat = lookup("items", "body_cat");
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
    const line: string = t(dynamicKey(moodKey ?? `logEvent.${key}`), { ...marked, context: logGenderContext(key, params), defaultValue: key });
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

  return { room, equipment, equipmentOf, equipmentDescription, item, itemDescription, built, itemOf, itemLabel, drone, droneUpgrade, hostile, hostileName, jukeboxSong, research, project, skill, title, gloryCause, rebelBase, action, character: characterName, characterGiven: characterGivenName, logLine, logPieces };
}
