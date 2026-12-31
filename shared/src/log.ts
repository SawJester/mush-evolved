// ---- Room log -------------------------------------------------------------
// Four kinds of entry (rules from 2026-10-11; cameras and covert from 2026-10-17):
//   public:  part of the room's history; anyone in the room sees it, then or later.
//   private: only the actor ever sees it.
//   secret:  becomes room history if someone else was there to witness it, or
//            a camera was in the room; otherwise only the actor sees it.
//   covert:  bystanders don't see it; it becomes room history only if a camera
//            was in the room; otherwise only the actor sees it.
// A camera is `CAMERA` room equipment, put there by `install` (#35). A `camera`
// item, lying in a room or carried, is not a camera yet.
// Each entry records its kind (`LogEntry.kind`, from the writer, not the action type: a private research's completion
// line is public) and, for secret and covert, whether it leaked (owner, 2026-11-05, #366).
// A private list names bodies, which never change, so a private line stays with
// the body across a Transfer (owner, 2026-11-05, #281) and the log only grows.

import type { ActionVisibility } from "./actions/action.ts";
import type { CharacterId } from "./characters.ts";
import { inRanges, withSeq } from "./chat.ts";
import { SUPPORT_DRONE_ITEM } from "./itemIds.ts";
import { CAMERA_EQUIPMENT, hasCamera } from "./equipment.ts";
import { bodyOf } from "./mind.ts";
import { rollFloat } from "./rng.ts";
import { hasSkill } from "./skills.ts";
import { isComatose } from "./statuses.ts";
import { recordStat } from "./stats.ts";
import type { GameState, LogEntry, LogLevel, LogParams, PlayerId, PlayerState, RoomId } from "./types.ts";
import { DELOGGED_KEY, SOMEONE } from "./logSentinels.ts";
import { perceives, tracksOwnRoom } from "./watching.ts";

export { DELOGGED_KEY, SOMEONE };

/** Appends `entry` with the next id, per-scope seq, and current cycle. Every log line goes through here. Mutates a state the caller already cloned. */
export function pushLog(state: GameState, entry: Omit<LogEntry, "id" | "seq" | "cycle">): void {
  const masked = withoutCustomNames(ninjaMasked(state, entry));
  const swallowed = masked.room !== undefined && isDefaced(state, masked.room);
  if (masked.maskedActor !== entry.maskedActor && ninjaActorId !== null) {
    const ninja = state.players.find((p) => p.id === ninjaActorId);
    if (ninja) recordStat(state, ninja, "ninja_dodges");
    if (!swallowed && !ninjaActionMasked) {
      ninjaActionMasked = true;
      ninjaOnMasked?.();
    }
  }
  const aggressive = logAggressive ? { aggressive: true as const } : {};
  let stored = masked;
  if (swallowed) {
    recordDefacedLine(state, state.deloggedBy[masked.room!], { ...masked, ...aggressive });
    // Nobody sees a swallowed line in the live game: drop `leaked` (and the level that `spilled` paired with it).
    const { leaked, ...rest } = masked;
    const withoutSpill = leaked && (rest.level === "warning" || rest.level === "danger") ? (({ level: _level, ...r }) => r)(rest) : rest;
    stored = { ...withoutSpill, visibleTo: [], defaced: true };
  }
  const actor = logActorId !== null ? { actor: logActorId } : {};
  let seq = 0;
  let privateSeq: Partial<Record<PlayerId, number>> | undefined;
  if (stored.visibleTo === "all") {
    const scope = stored.room ?? "ship";
    seq = state.logSeq[scope] ?? 0;
    state.logSeq[scope] = seq + 1;
  } else if (stored.visibleTo.length > 0) {
    const map: Partial<Record<PlayerId, number>> = {};
    for (const p of state.players) {
      if (!isComatose(p) && stored.visibleTo.includes(p.id)) {
        map[p.id] = p.privateLogSeq;
        p.privateLogSeq += 1;
      }
    }
    if (Object.keys(map).length > 0) privateSeq = map;
  }
  const line: LogEntry = { id: state.nextLogId++, seq, ...(privateSeq && { privateSeq }), ...actor, ...aggressive, cycle: state.cycle, ...stored };
  state.log.push(line);
  for (const p of state.players) {
    if (isComatose(p)) p.missedLogs = withSeq(p.missedLogs ?? [], line.id);
    else if (seesLine(state, line, p)) {
      // Counted apart: a watched room's count goes when the watching does, and others may see `logSeen` (spectatorView.ts).
      if (p.watching && line.visibleTo === "all" && line.room !== undefined && line.room !== p.room) p.watching.seen += 1;
      else p.logSeen += 1;
    }
  }
}

/** Whether `room` is defaced this cycle (Defacer): nothing is written there until the cycle ends. */
export function isDefaced(state: Readonly<GameState>, room: RoomId): boolean {
  return state.deloggedRooms.includes(room);
}

function readableByOthers(e: Pick<LogEntry, "visibleTo" | "defaced">): boolean {
  return !e.defaced && (e.visibleTo === "all" || e.visibleTo.length > 1);
}

function recordDefacedLine(
  state: GameState,
  by: PlayerId | undefined,
  e: Pick<LogEntry, "visibleTo" | "defaced" | "kind" | "aggressive">,
): void {
  if (by === undefined || !readableByOthers(e)) return;
  const defacer = state.players.find((p) => p.id === bodyOf(state, by));
  if (!defacer) return;
  recordStat(state, defacer, "skill_defacer_lines_hidden");
  if (e.kind === "covert") recordStat(state, defacer, "skill_defacer_covert_hidden");
  if (e.kind === "secret") recordStat(state, defacer, "skill_defacer_secret_hidden");
  if (e.aggressive) recordStat(state, defacer, "skill_defacer_aggressive_hidden");
}

/**
 * Defacer's Clear the logs (owner, 2026-11-22, as in eMush): erases every line in `room`, whoever could see it
 * (private ones too — destructive on `state.log`, so it also clears a dead player's frozen log lines in that room,
 * owner 2026-12-06; room chat is unaffected), writes the public `delogged` notice (level `danger`, carrying `maskedActor` for
 * all-seeing replays, #486), and swallows every line written there until the cycle ends (`pushLog`, stored with
 * `visibleTo: []` and `defaced: true` for all-seeing replays, never sent in live views). The notice is not Nimble's
 * or a ninja's to change. Mutates a state the caller already cloned.
 */
export function deface(state: GameState, room: RoomId, actor?: CharacterId, byMind?: PlayerId): void {
  if (isDefaced(state, room)) return; // nothing but the notice is there
  for (const e of state.log) {
    if (e.room === room) recordDefacedLine(state, byMind, e);
  }
  state.log = state.log.filter((e) => e.room !== room);
  pushLog(state, { key: DELOGGED_KEY, room, visibleTo: "all", level: "danger", ...(actor !== undefined && { maskedActor: actor }) });
  state.deloggedRooms.push(room);
  if (byMind !== undefined) state.deloggedBy[room] = byMind;
}

/** As a cycle begins: defaced rooms record again, and their notice goes (eMush hides it then). Mutates a state the caller already cloned. */
export function endDefacing(state: GameState): void {
  if (state.deloggedRooms.length === 0) return;
  const rooms = new Set(state.deloggedRooms);
  state.log = state.log.filter((e) => !(e.key === DELOGGED_KEY && e.room !== undefined && rooms.has(e.room)));
  state.deloggedRooms = [];
  state.deloggedBy = {};
}

/**
 * Whether `you` see `e` at all, window aside: the public history of the rooms you perceive, every line private to
 * you, and the ship-wide lines. The dead keep ship-wide public lines plus their death room's public lines and their
 * own private lines up to the moment of death (`deathCutoff`, owner 2026-12-05, #605).
 */
export function seesLine(
  state: Readonly<GameState>,
  e: Readonly<LogEntry>,
  you: Readonly<PlayerState>,
): boolean {
  if (isComatose(you) || inRanges(you.missedLogs, e.id)) return false;
  if (!you.alive) {
    if (e.room === undefined && e.visibleTo === "all") return true;
    const cutoff = you.deathCutoff;
    if (!cutoff || e.id >= cutoff.log) return false;
    return e.visibleTo === "all" ? e.room === cutoff.room : e.visibleTo.includes(you.id);
  }
  return e.visibleTo === "all" ? e.room === undefined || perceives(state, you, e.room) : e.visibleTo.includes(you.id);
}

/**
 * How many cycles of your own room's log `you` see (#365): `logWindow.tracker` with the Tracker skill (`hunt`, picked or
 * from a book) or as a Watchman in a room with a working camera (`tracksOwnRoom`), else `logWindow.cycles`. A room line shows while its cycle is within the window (`inLogWindow`).
 */
export function logWindowOf(state: Readonly<GameState>, you: Readonly<PlayerState>): number {
  return tracksOwnRoom(state, you) ? state.config.logWindow.tracker : state.config.logWindow.cycles;
}

/**
 * How many cycles of your own private lines you see (owner, 2026-12-02, #578): `logWindow.tracker` for everyone, with
 * or without Tracker. A private line is one not sent to all (`visibleTo !== "all"`): `logPrivate`, and secret or covert
 * lines nobody else, or only some others, saw.
 */
export function privateLogWindow(state: Readonly<GameState>): number {
  return state.config.logWindow.tracker;
}

/** Whether `e` is inside its window for a reader whose room window is `roomWindow`: private lines use `privateLogWindow`. */
export function inReaderWindow(state: Readonly<GameState>, e: Readonly<LogEntry>, roomWindow: number): boolean {
  return inLogWindow(state, e, e.visibleTo === "all" ? roomWindow : privateLogWindow(state));
}

/**
 * A crew move or ship takeoff/landing line's ship/direction-free key, by its directional one (owner, 2026-11-21,
 * 2026-11-22; eMushpedia Traqueur): someone without Tracker sees "X left the room", "X entered the room",
 * "X took off in a ship", and "X landed a ship", never the room or ship. Drones and Schrödinger write their own keys
 * for a move and always show it; a Pilot drone's takeoff and landing hide the ship like a player's (#415).
 */
const UNDIRECTED_MOVE_KEYS: Readonly<Record<string, string>> = {
  left: "leftRoom",
  entered: "enteredRoom",
  patrolTakeoff: "patrolTakeoffShip",
  patrolLanded: "patrolLandedShip",
  droneTakeoff: "droneTakeoffShip",
  droneLanded: "droneLandedShip",
};

/**
 * `e` as `you` see it: a crew move or ship takeoff/landing line keeps where they came from, went to, or which ship
 * they flew only with the Tracker skill (`hunt`). Decided when the view is built, so a Tracker learned from a book
 * shows it on the older lines still in the window. No exception for your own moves, and a camera shows no direction
 * or ship (owner, 2026-11-21, 2026-11-22), except to a Watchman (`publicLogLine`'s `tracked`). The state keeps the room.
 */
export function moveLineFor(e: LogEntry, you: Readonly<PlayerState> | null): LogEntry {
  const key = UNDIRECTED_MOVE_KEYS[e.key];
  if (key === undefined || (you !== null && hasSkill(you, "hunt"))) return e;
  const { room: _room, ...params } = e.params ?? {};
  return { ...e, key, params };
}

/** Whether `e` is inside a window of `cycles`: the current cycle and the `cycles - 1` before it. Ship-wide lines always are. */
export function inLogWindow(state: Readonly<GameState>, e: Readonly<LogEntry>, cycles: number): boolean {
  return e.room === undefined || e.cycle > state.cycle - cycles;
}

/**
 * Drops room lines no window can show any more (owner, 2026-11-05, #365), so the state and every view stop growing
 * with the game. Ship-wide lines stay. The record keeps every line: each input's step in the history has it. Called as
 * each cycle begins. Mutates a state the caller already cloned.
 */
export function pruneLog(state: GameState): void {
  const longest = Math.max(state.config.logWindow.cycles, state.config.logWindow.tracker, privateLogWindow(state));
  state.log = state.log.filter((e) => inLogWindow(state, e, longest));
}

/**
 * Starts `p`'s `logSeen` at the lines their view shows now and resets `p`'s private log sequence numbers and prior
 * `actor` tags across all of `state.log`: at launch, on boarding in pre-selection, and for both bodies in a Transfer.
 * Clearing `actor` ensures a new mind never gets `own: true` on the previous mind's actions (including Ninja lines), and
 * renumbering `privateSeq` across the whole log prevents collisions or count leaks if Tracker later widens the window.
 * Mutates a state the caller already cloned.
 */
export function startLogSeen(state: GameState, p: PlayerState): void {
  const window = logWindowOf(state, p);
  let seen = 0;
  let priv = 0;
  for (const e of state.log) {
    if (e.actor === p.id) delete e.actor;
    if (seesLine(state, e, p) && inReaderWindow(state, e, window)) seen += 1;
    // Renumber private lines independent of current coma so pre-coma lines keep monotonic seqs on waking up.
    if (e.visibleTo !== "all" && p.alive && !inRanges(p.missedLogs, e.id) && e.visibleTo.includes(p.id)) {
      e.privateSeq = { ...e.privateSeq, [p.id]: priv };
      priv += 1;
    } else if (e.privateSeq && p.id in e.privateSeq) {
      const rest = { ...e.privateSeq };
      delete rest[p.id];
      e.privateSeq = rest;
    }
  }
  p.logSeen = seen;
  p.privateLogSeq = priv;
}

let nimbleActorId: PlayerId | null = null;
let ninjaActorId: PlayerId | null = null;
let ninjaOnMasked: (() => void) | null = null;
let ninjaActionMasked = false;
let logActorId: PlayerId | null = null;
let logAggressive = false;

/** Runs `fn` with `actor` recorded as the author of every log line written inside (auto-read for `actor`, never exposed to others). */
export function withLogActor<T>(actor: PlayerId | null, fn: () => T): T {
  const prev = logActorId;
  logActorId = actor;
  try {
    return fn();
  } finally {
    logActorId = prev;
  }
}

/** Runs `fn` with `aggressive` recorded on every log line written inside (server-only mark for Defacer stats). */
export function withLogAggressive<T>(aggressive: boolean, fn: () => T): T {
  const prev = logAggressive;
  logAggressive = aggressive;
  try {
    return fn();
  } finally {
    logAggressive = prev;
  }
}

/** The log params that name a character (the client's `logLine` resolves the same ones). */
const CHARACTER_PARAMS = ["name", "target", "body"] as const;

/**
 * Runs `fn` with `actor` acting as a ninja (Ninja, owner 2026-11-22), or `null` for no one: every room line written
 * meanwhile that anyone besides the actor can see names them `SOMEONE` instead (`ninjaMasked`). Ship-wide lines keep
 * their name, as NERON's do in eMush.
 */
export function withNinjaActor<T>(actor: PlayerId | null, fn: () => T, onMasked?: () => void): T {
  const prevActor = ninjaActorId;
  const prevOnMasked = ninjaOnMasked;
  const prevMasked = ninjaActionMasked;
  ninjaActorId = actor;
  ninjaOnMasked = onMasked ?? null;
  ninjaActionMasked = false;
  try {
    return fn();
  } finally {
    ninjaActorId = prevActor;
    ninjaOnMasked = prevOnMasked;
    ninjaActionMasked = prevMasked;
  }
}

/** Runs `fn` as no one's action: neither Nimble, Ninja, `actor`, nor `aggressive` applies to a death line or a line about someone pushed along. */
export function withoutActor<T>(fn: () => T): T {
  return withLogActor(null, () => withLogAggressive(false, () => withNimbleActor(null, () => withNinjaActor(null, fn))));
}

/** A log line as its writer has it, before `pushLog` numbers it. */
type NewEntry = Omit<LogEntry, "id" | "seq" | "cycle">;

/** Whether a ninja is acting and `entry` is a room line someone else may see. */
function hidesNinja(entry: NewEntry): boolean {
  if (ninjaActorId === null || entry.room === undefined) return false;
  return entry.visibleTo === "all" || entry.visibleTo.some((id) => id !== ninjaActorId);
}

/** The key for the same line without the custom name of the plant or drone it is about. */
const UNNAMED_KEYS: Readonly<Record<string, string>> = {
  wateredNamedPlant: "wateredPlant",
  treatedNamedPlant: "treatedPlant",
  droneUpgraded: "droneUpgradedUnnamed",
};

/**
 * `entry` with a renamed thing called by its type only, in a line that hides an acting ninja: the name could give away
 * who acted (owner, 2026-12-30, #965). A drone's own name and number stay, as nobody chose them.
 */
function withoutCustomNames(entry: NewEntry): NewEntry {
  if (!entry.params || !hidesNinja(entry)) return entry;
  let { key } = entry;
  const params = { ...entry.params };
  delete params.cat;
  if (params.itemName !== undefined && params.itemSerial === undefined) {
    delete params.itemName;
    delete params.itemSpecies;
  }
  const unnamedKey = UNNAMED_KEYS[key];
  const renamedDrone = params.drone !== undefined && params.serial === undefined;
  if (unnamedKey && (renamedDrone || params.plant !== undefined)) {
    key = unnamedKey;
    if (renamedDrone) params.item = SUPPORT_DRONE_ITEM;
    delete params.drone;
    delete params.plant;
  }
  return { ...entry, key, params };
}

/** `entry` with the acting ninja's character params replaced by `SOMEONE`, when it is a room line someone else may see. */
function ninjaMasked(state: Readonly<GameState>, entry: NewEntry): NewEntry {
  if (!entry.params || !hidesNinja(entry)) return entry;
  const actor = ninjaActorId;
  const character = state.players.find((p) => p.id === actor)?.character;
  if (!character || !CHARACTER_PARAMS.some((k) => entry.params![k] === character)) return entry;
  const params = { ...entry.params };
  for (const k of CHARACTER_PARAMS) if (params[k] === character) params[k] = SOMEONE;
  return { ...entry, params, maskedActor: character };
}

/**
 * Runs `fn` with `actor` marked as acting in Nimble mode (or `null` to suspend Nimble mode for a nested action or
 * non-actor event): any room-level `logPublic` call (`room !== undefined`) becomes `logSecretIn` for `actor` in that
 * room: hidden when no living witness or working camera in `room` sees it, and a revealed (leaked) secret line when
 * one does (owner, 2026-11-26). Ship-wide announcements (`room === undefined`) stay public.
 */
export function withNimbleActor<T>(actor: PlayerId | null, fn: () => T): T {
  const prev = nimbleActorId;
  nimbleActorId = actor;
  try {
    return fn();
  } finally {
    nimbleActorId = prev;
  }
}

/**
 * Mutates a state that the caller already cloned. Game events that concern the whole ship go to global chat instead
 * (`neronAnnounce` in chat.ts, #579); `room` undefined is kept for the log's own ship-wide lines.
 */
export function logPublic(state: GameState, room: RoomId | undefined, key: string, params?: LogParams, level?: LogLevel): void {
  if (room !== undefined && nimbleActorId !== null) {
    const nimble = state.players.find((p) => p.id === nimbleActorId);
    if (nimble) recordStat(state, nimble, "nimble_uses");
    logSecretIn(state, nimbleActorId, room, key, params);
    return;
  }
  pushLog(state, { key, ...(params && { params }), ...(room !== undefined && { room }), visibleTo: "all", ...(level && { level }) });
}

/** Mutates a state that the caller already cloned. */
export function logPrivate(state: GameState, actor: PlayerId, key: string, params?: LogParams): void {
  const p = state.players.find((pl) => pl.id === actor);
  pushLog(state, { key, ...(params && { params }), ...(p && { room: p.room }), visibleTo: [actor], kind: "private" });
}

/**
 * Mutates a state that the caller already cloned. `hideFrom` is someone who must
 * not see the entry even if present: when it is set and there are witnesses but no
 * camera, the entry goes to the actor and those witnesses only. A camera shows it
 * to everyone, `hideFrom` included.
 */
export function logSecret(state: GameState, actor: PlayerId, key: string, params?: LogParams, hideFrom?: PlayerId): void {
  const p = state.players.find((pl) => pl.id === actor);
  if (!p) return;
  logSecretIn(state, actor, p.room, key, params, hideFrom);
}

/**
 * Same as `logSecret`, but evaluates witnesses and cameras in `room` explicitly (used for `move` in Nimble mode,
 * where `left` is logged in `from` after `player.room` has already changed to `to`).
 */
export function logSecretIn(
  state: GameState,
  actor: PlayerId,
  room: RoomId,
  key: string,
  params?: LogParams,
  hideFrom?: PlayerId,
): void {
  const p = state.players.find((pl) => pl.id === actor);
  if (!p) return;
  if (p.outcastBy !== undefined) {
    recordStat(state, p, "secret_actions_leaked");
    outcastLine(state, room, "secret", key, params);
    return;
  }
  const witnesses = state.players.filter((o) => o.id !== actor && o.alive && o.room === room && o.id !== hideFrom);
  const witnessed = hideFrom === undefined ? state.players.some((o) => o.id !== actor && o.alive && o.room === room) : witnesses.length > 0;
  const visibleTo = cameraSees(state, room, params) ? "all" : !witnessed ? [actor] : hideFrom === undefined ? "all" : [actor, ...witnesses.map((o) => o.id)];
  if (visibleTo === "all" || visibleTo.length > 1) recordStat(state, p, "secret_actions_leaked");
  pushLog(state, { key, ...(params && { params }), room, visibleTo, kind: "secret", ...spilled(visibleTo, "secret") });
}

/**
 * Mutates a state that the caller already cloned. Room history only if a camera saw it, or an Observant noticed it:
 * each living Observant in the room other than the actor rolls `observant.revealChance` in turn (owner, 2026-11-14,
 * eMushpedia Observateur), and the first who succeeds makes it room history, like a camera, and adds a public line
 * naming them. No roll when a camera already shows it. A Mush Observant never reveals their own covert actions.
 */
export function logCovert(state: GameState, actor: PlayerId, key: string, params?: LogParams): void {
  const p = state.players.find((pl) => pl.id === actor);
  if (!p) return;
  if (p.outcastBy !== undefined) {
    recordStat(state, p, "secret_actions_leaked");
    outcastLine(state, p.room, "covert", key, params);
    return;
  }
  const noticer = cameraSees(state, p.room, params) ? undefined : observantNotices(state, p);
  const visibleTo = cameraSees(state, p.room, params) || noticer ? "all" : [actor];
  if (visibleTo === "all") recordStat(state, p, "secret_actions_leaked");
  pushLog(state, { key, ...(params && { params }), room: p.room, visibleTo, kind: "covert", ...spilled(visibleTo, "covert") });
  if (noticer) {
    recordStat(state, noticer, "skill_observant_covert_revealed");
    withoutActor(() => logPublic(state, p.room, "observantNoticed", { name: noticer.character }));
  }
}

/** The first living Observant in the actor's room, other than the actor, whose reveal roll succeeds. Rolls the seeded RNG once per Observant tried. */
function observantNotices(state: GameState, actor: Readonly<PlayerState>): PlayerState | undefined {
  const observants = state.players.filter((o) => o.id !== actor.id && o.alive && o.room === actor.room && hasSkill(o, "observant"));
  return observants.find(() => rollFloat(state) < state.config.observant.revealChance);
}

/**
 * Whether a camera in the room shows this secret or covert entry. Not when the entry's `equipment` is an installed
 * camera: a camera can't reveal an action aimed at itself (owner, 2026-11-07), e.g. sabotaging or jellying it.
 */
function cameraSees(state: Readonly<GameState>, room: RoomId, params?: LogParams): boolean {
  return hasCamera(state, room) && params?.equipment !== CAMERA_EQUIPMENT;
}

/** A secret entry that reached anyone besides the actor is leaked and a warning; a leaked covert entry is danger (malicious). One only the actor sees is neither. */
function spilled(visibleTo: LogEntry["visibleTo"], kind: "secret" | "covert"): { leaked?: true; level?: LogLevel } {
  return visibleTo === "all" || visibleTo.length > 1 ? { leaked: true, level: kind === "covert" ? "danger" : "warning" } : {};
}

/**
 * An Outcast's secret or covert entry: their stealth is gone (anathema.ts), so it is public room history, leaked but
 * not a warning (owner, 2026-11-08, #366: "leaks and nothing else").
 */
function outcastLine(state: GameState, room: RoomId, kind: "secret" | "covert", key: string, params?: LogParams): void {
  pushLog(state, { key, ...(params && { params }), room, visibleTo: "all", kind, leaked: true });
}

/**
 * Whether someone in the actor's room sees them busy with an action of this visibility (its bar): exactly when the
 * action's log entry could reach them. A witness always sees public and secret entries, covert ones only on camera.
 */
export function activitySeen(state: Readonly<GameState>, room: RoomId, visibility: ActionVisibility, actor?: Readonly<PlayerState>): boolean {
  // An Outcast's stealth is gone (anathema.ts): their covert and secret entries are public room history.
  if (actor?.outcastBy !== undefined && visibility !== "private") return true;
  return visibility === "public" || visibility === "secret" || (visibility === "covert" && hasCamera(state, room));
}
