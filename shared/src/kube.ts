// The Superkube (#170): the cheat room's testing machine. Each option is a `kube` cheat input, never an action, so it is
// not in `view.actions` and a bot (which only ever returns an Action) can't use it. The server refuses it unless cheats
// are allowed and the sender is a human in the cheat room; `applyKube` checks the last two again. Test tooling, not a
// game rule. Adding an option is one entry in `KUBE_OPS` plus its translations.

import { pushing } from "./accommodation.ts";
import { warpToNewPlanet } from "./actions/warp_to_planet.ts";
import { board } from "./actions/takeoff.ts";
import { updateMaxValues } from "./adjustStats.ts";
import { cheatItem } from "./cheatStock.ts";
import { CHEAT_ROOM } from "./cheatRoom.ts";
import { addDisease, removeDisease } from "./diseases.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { allDoors, breakDoor } from "./doors.ts";
import { revealHybrid } from "./fruits.ts";
import { INTRUDER, PIRATE, VERMIN, giveHostileItem, spawnHostile } from "./hostiles.ts";
import { newHunter } from "./hunters.ts";
import { contaminate } from "./infection.ts";
import { ITEM_TYPES, isItemTypeId } from "./itemTypes.ts";
import { newItemId } from "./items.ts";
import { startCharges } from "./charges.ts";
import { becameDirty, enterRoom, enteredRoom } from "./modifiers.ts";
import { neronAnnounce } from "./chat.ts";
import { PLANET_TAG_IDS, type PlanetTag } from "./planets.ts";
import { inCraft } from "./patrol.ts";
import { addStatus, isImmune, type StatusId } from "./statuses.ts";
import { endGame, winnerOnArrival } from "./victory.ts";
import type { DeepReadonly, DoorId, GameConfig, GameState, PlayerId, PlayerState, RoomId } from "./types.ts";

/** What an option's argument is: nothing, a whole number, one of the ship's ailments, an item type, a room, a door, or a planet sector's tag. */
export type KubeArgKind = "none" | "number" | "ailment" | "item" | "room" | "door" | "sector";

/** The window's tabs. */
export type KubeGroup = "health" | "items" | "hostiles" | "travel" | "destinations";

interface KubeOp {
  group: KubeGroup;
  arg: KubeArgKind;
  /** Mutates a cloned state for the player, with `arg` already checked against `arg`'s kind. An error code refuses. */
  apply: (state: GameState, me: PlayerState, arg: string | number | undefined) => string | null;
}

/** Sets a stat to `value`, between `min` and the player's max for it. */
const setStat = (stat: "hp" | "morale" | "ap" | "mp", min: number): KubeOp => ({
  group: "health",
  arg: "number",
  apply: (_state, me, arg) => {
    const max = { hp: me.maxHp, morale: me.maxMorale, ap: me.maxAp, mp: me.maxMp }[stat];
    me[stat] = Math.max(min, Math.min(max, arg as number));
    return null;
  },
});

/** Ends the game by arriving at `ending`, logging `logKey` publicly with the player's character. */
const arriveAt = (ending: "sol" | "eden", logKey: "returnedToSol" | "returnedToEden"): KubeOp => ({
  group: "destinations",
  arg: "none",
  apply: (state, me) => {
    neronAnnounce(state, logKey, { name: me.character });
    // Eden is a human win even with Mush alive (#478); Sol goes to whoever is alive (victory.ts).
    endGame(state, ending === "eden" ? "humans" : winnerOnArrival(state), ending);
    return null;
  },
});

/** Where the Superkube's `spawnHostile`, `spawnPirate` and `spawnVermin` put the hostile. */
export const HOSTILE_SPAWN_ROOM: RoomId = "SPACESHIP_BAY_A";

export const KUBE_OPS = {
  // A disease, disorder or injury of the ship's (`config.diseases`). One you already have is refused.
  ailment: {
    group: "health",
    arg: "ailment",
    apply: (state, me, arg) => {
      const name = arg as StatusId;
      if (me.modifiers.includes(name)) return "already_has";
      addDisease(state, me, name);
      return null;
    },
  },
  // Every disease, disorder and injury, and a human's contamination. A Mush stays Mush (that is the role cheat's job).
  cure: {
    group: "health",
    arg: "none",
    apply: (state, me) => {
      for (const name of ailments(state.config)) {
        removeDisease(state, me, name);
        me.diseaseTrackers = me.diseaseTrackers.filter((d) => d.name !== name);
      }
      delete state.contamination[me.id];
      updateMaxValues(state, me);
      return null;
    },
  },
  // HP never below 1: dying is not this option's job.
  hp: setStat("hp", 1),
  morale: setStat("morale", 0),
  ap: setStat("ap", 0),
  mp: setStat("mp", 0),
  // Dirty at once, past an apron or the Stickler skill, and with no log line.
  dirty: {
    group: "health",
    arg: "none",
    apply: (state, me) => {
      const wasDirty = me.statuses.includes("dirty");
      addStatus(me, "dirty");
      if (!wasDirty) becameDirty(state, me);
      return null;
    },
  },
  // One more contamination, as a spike gives: at capacity the human converts. Refused for a Mush or the immune.
  contaminate: {
    group: "health",
    arg: "none",
    apply: (state, me) => {
      if (me.role !== "human" || isImmune(state, me)) return "cannot_contaminate";
      contaminate(state, me);
      return null;
    },
  },
  // One item of the type, on the room's floor, with its start charges.
  // A hostile NPC (hostiles.ts) in Alpha Bay (owner, 2026-11-23), where it has doors to wander through (the cheat
  // room has none): the intruder.
  spawnHostile: {
    group: "hostiles",
    arg: "none",
    apply: (state) => {
      spawnHostile(state, INTRUDER, HOSTILE_SPAWN_ROOM);
      return null;
    },
  },
  // A pirate (owner, 2026-12-06), in Alpha Bay as the intruder, with a name and empty hands: arm it with `armHostile`.
  spawnPirate: {
    group: "hostiles",
    arg: "none",
    apply: (state) => {
      spawnHostile(state, PIRATE, HOSTILE_SPAWN_ROOM);
      return null;
    },
  },
  // A vermin (owner, 2026-12-08), in Alpha Bay as the intruder. No natural spawning yet.
  spawnVermin: {
    group: "hostiles",
    arg: "none",
    apply: (state) => {
      spawnHostile(state, VERMIN, HOSTILE_SPAWN_ROOM);
      return null;
    },
  },
  // A pirate ship among the hunters (owner, 2026-12-06), which no wave draws yet: it boards pirates 2 cycle changes on.
  spawnPirateShip: {
    group: "hostiles",
    arg: "none",
    apply: (state) => {
      state.hunters.list.push(newHunter(state, "pirate_ship"));
      return null;
    },
  },
  // One item of the type, with its start charges, into the newest hostile's inventory (owner, 2026-12-06), to test
  // what it drops on death. Refused with no hostile aboard or when its slots are full.
  armHostile: {
    group: "hostiles",
    arg: "item",
    apply: (state, _me, arg) => {
      if (typeof arg !== "string" || !isItemTypeId(arg)) return "bad_argument";
      const hostile = state.hostiles.at(-1);
      if (!hostile) return "no_hostile";
      const charges = startCharges(state.config, arg);
      const item = { ...cheatItem(arg, hostile.room), id: newItemId(state), ...(charges !== undefined && { charges }) };
      if (!giveHostileItem(state, hostile, item)) return "hostile_full";
      state.items.push(item);
      revealHybrid(state, arg);
      return null;
    },
  },
  spawn: {
    group: "items",
    arg: "item",
    apply: (state, me, arg) => {
      if (typeof arg !== "string" || !isItemTypeId(arg)) return "bad_argument";
      const type = arg;
      const charges = startCharges(state.config, type);
      state.items.push({ ...cheatItem(type, me.room), id: newItemId(state), ...(charges !== undefined && { charges }) });
      // A graft hybrid gets its stats now, as grafting would give them (#438).
      revealHybrid(state, type);
      return null;
    },
  },
  // Out of the cheat room, to any room of the Daedalus.
  teleport: {
    group: "travel",
    arg: "room",
    apply: (state, me, arg) => {
      const blocked = teleportBlocked(state, me);
      if (blocked) return blocked;
      teleport(state, me, arg as RoomId);
      return null;
    },
  },
  // Breaks a working door of the Daedalus (#330), silently, as a stuck door would.
  breakDoor: {
    group: "travel",
    arg: "door",
    apply: (state, _me, arg) => (breakDoor(state, arg as DoorId) ? null : "door_broken"),
  },
  // A new planet of 20 known sectors of the picked tag that never run out, and the ship in its orbit at once
  // (warpToNewPlanet). Replaced the fuelPlanet cheat.
  warpToPlanet: {
    group: "destinations",
    arg: "sector",
    apply: (state, me, arg) => {
      warpToNewPlanet(state, me, arg as PlanetTag);
      return null;
    },
  },
  // End the game immediately by arriving at Sol or Eden (development route to a finished game and its replay).
  returnToSol: arriveAt("sol", "returnedToSol"),
  returnToEden: arriveAt("eden", "returnedToEden"),
} satisfies Record<string, KubeOp>;

export type KubeOpId = keyof typeof KUBE_OPS;

export const isKubeOp = (value: unknown): value is KubeOpId => typeof value === "string" && Object.hasOwn(KUBE_OPS, value);

/**
 * What `kubeChoices` reads: the ship's rooms and its disease lists. A `GameConfig` fits; so does the client's
 * `{ rooms: view.rooms, diseases: DEFAULT_CONFIG.diseases }` (the view carries no disease lists).
 */
export interface KubeChoiceSource {
  readonly rooms: Readonly<Record<RoomId, readonly RoomId[]>>;
  readonly diseases: { readonly allDiseases: readonly StatusId[]; readonly allDisorders: readonly StatusId[]; readonly allInjuries: readonly StatusId[] };
}

/** The ship's diseases, disorders and injuries, in that order. */
const ailments = (config: KubeChoiceSource): StatusId[] => [...config.diseases.allDiseases, ...config.diseases.allDisorders, ...config.diseases.allInjuries];

/**
 * What an argument of `kind` may be on a ship with this config, in the order the window lists them: the ship's
 * ailments, every item type, the Daedalus's rooms with the Laboratory first (the cheat room and the crafts left out),
 * the Daedalus's doors, or every planet sector tag.
 */
export function kubeChoices(config: KubeChoiceSource, kind: Exclude<KubeArgKind, "none" | "number">): string[] {
  if (kind === "ailment") return ailments(config);
  if (kind === "item") return Object.keys(ITEM_TYPES);
  if (kind === "door") return allDoors(config.rooms);
  if (kind === "sector") return [...PLANET_TAG_IDS];
  const rooms = Object.keys(config.rooms).filter((room) => room !== CHEAT_ROOM && !inCraft(room));
  return [...rooms.filter((r) => r === "LABORATORY"), ...rooms.filter((r) => r !== "LABORATORY")];
}

/** The largest number a number option takes. */
const MAX_KUBE_NUMBER = 999;

function argError(config: DeepReadonly<GameConfig>, kind: KubeArgKind, arg: string | number | undefined): string | null {
  if (kind === "none") return arg === undefined ? null : "bad_argument";
  if (kind === "number") return Number.isInteger(arg) && (arg as number) >= 0 && (arg as number) <= MAX_KUBE_NUMBER ? null : "bad_argument";
  return typeof arg === "string" && kubeChoices(config, kind).includes(arg) ? null : "bad_argument";
}

/**
 * Where the player may use `op` from: the cheat room, or for `teleport` anywhere with the infiniteMp cheat on (the
 * minimap's double-click teleport). Unknown options pass here; applyKube refuses them.
 */
export function kubeRoomError(p: Readonly<PlayerState>, op: string): "not_in_cheat_room" | null {
  if (p.room === CHEAT_ROOM) return null;
  return op === "teleport" && p.cheats.includes("infiniteMp") ? null : "not_in_cheat_room";
}

/**
 * Applies one Superkube option for the player (#170, development cheat). The server has checked that cheats are
 * allowed; this checks the rest again: a ship with the cheat room, a living human player (not a bot) standing in it
 * (or teleporting with infiniteMp, `kubeRoomError`), a known option and a fitting argument. Mutates nothing it was given.
 */
export function applyKube(state: GameState, playerId: PlayerId, op: KubeOpId, arg?: string | number): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p) return fail("unknown_player");
  if (state.phase !== "playing") return fail("game_over");
  if (!state.config.cheatRoom) return fail("no_cheat_room");
  if (p.isBot) return fail("bot");
  if (!p.alive) return fail("dead");
  const away = kubeRoomError(p, op);
  if (away) return fail(away);
  const def: KubeOp | undefined = isKubeOp(op) ? KUBE_OPS[op] : undefined;
  if (!def) return fail("unknown_option");
  const bad = argError(state.config, def.arg, arg);
  if (bad) return fail(bad);
  const next = cloneState(state);
  const error = def.apply(next, findPlayer(next, playerId)!, arg);
  return error ? fail(error) : { ok: true, state: next };
}

/** Whether the player can be teleported now: not off the ship, not pushing or being pushed (ending a push logs). */
export function teleportBlocked(state: Readonly<GameState>, p: Readonly<PlayerState>): string | null {
  if (p.pushedBy !== undefined || pushing(state, p)) return "being_pushed";
  return null;
}

/**
 * Moves the player to `room` with no door, cost or log line, so the room they leave sees them vanish in place: out of
 * bed first, then the room hooks a move runs. The cheat room's way in (`cheatRoomCheat`) and out (`teleport`). Mutates
 * a cloned state; the caller checked `teleportBlocked`.
 */
export function teleport(state: GameState, me: PlayerState, room: RoomId): void {
  board(state, me, room);
  enteredRoom(state, me);
  enterRoom(state, me);
}
