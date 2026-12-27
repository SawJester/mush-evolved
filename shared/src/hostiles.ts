// Hostile NPCs (owner, 2026-11-22): the registry of kinds and what the rest of the rules do with them. The base class
// and its actions are in hostiles/; each kind is a file there extending `HostileNpc`, plus an entry in `hostileKinds()`
// and its numbers in `config.hostiles.kinds`. They are kept apart from `players`, so victory, crew-size scaling, morale
// and the views' crew lists never count them. For now only tests and the Superkube make one (no natural spawn).

import { neronAnnounce } from "./chat.ts";
import { recordPublicMoment } from "./moments.ts";
import { logPublic, withoutActor } from "./log.ts";
import { recordShipStat, recordStat } from "./stats.ts";
import { rollInt } from "./rng.ts";
import { coldBloodDeath } from "./modifiers/skills/cold_blood.ts";
import { HOSTILE_ID_PREFIX, hostileWho, type HostileNpc, type HostileState } from "./hostiles/hostile.ts";
import { INTRUDER, Intruder } from "./hostiles/intruder.ts";
import { PIRATE, Pirate } from "./hostiles/pirate.ts";
import { VERMIN, Vermin } from "./hostiles/vermin.ts";
import type { GameState, ItemState, PlayerState, RoomId } from "./types.ts";

export { HOSTILE_ID_PREFIX, HostileNpc, hostileWho, isHostileId, markVisited, type HostileState } from "./hostiles/hostile.ts";
export { HostileAction, type HostileActionData, type HostileOption } from "./hostiles/actions/action.ts";
export { HOSTILE_MOVE } from "./hostiles/actions/move.ts";
export { HOSTILE_PUNCH } from "./hostiles/actions/punch.ts";
export { HOSTILE_ATTACK, hostileWeapons } from "./hostiles/actions/attack.ts";
export { HOSTILE_DEPART } from "./hostiles/actions/depart.ts";
export { hostileAimFactor, hostileCombatDamage } from "./hostiles/gear.ts";
export { INTRUDER } from "./hostiles/intruder.ts";
export { PIRATE } from "./hostiles/pirate.ts";
export { VERMIN } from "./hostiles/vermin.ts";
export { HOSTILE_BITE } from "./hostiles/actions/bite.ts";
export { HOSTILE_EAT, isVerminFood } from "./hostiles/actions/eat.ts";
export { HOSTILE_MATE } from "./hostiles/actions/mate.ts";
export { HOSTILE_BIRTH } from "./hostiles/actions/birth.ts";

let kinds: Readonly<Record<string, HostileNpc>> | undefined;

/**
 * Each hostile kind's class, by `kind`. A kind is permanent once stored: rename what players see in the locales, not the
 * id. Built on first use, not at load: the pirate's Attack reaches `damageHostile` here through actions/attack.ts, so
 * this module and pirate.ts are in an import cycle, and `new Pirate()` at load would run before its class exists.
 */
export const hostileKinds = (): Readonly<Record<string, HostileNpc>> => (kinds ??= { [INTRUDER]: new Intruder(), [PIRATE]: new Pirate(), [VERMIN]: new Vermin() });

export const isHostileKind = (kind: string): boolean => Object.hasOwn(hostileKinds(), kind);

/**
 * At each cycle change, right after the hunters act (rules.ts): every hunter whose countdown has run out and that has a
 * `boarding` party (the pirate ship; owner, 2026-12-06) puts it aboard, all together in one room drawn from its
 * `boarding.rooms`, and stays in the fight with no countdown, never boarding again. NERON tells the whole crew, without
 * saying where. Here rather than in hunters.ts, which can't import this module without an import cycle. Mutates a
 * state the caller already cloned.
 */
export function boardingCycle(state: GameState): void {
  for (const ship of state.hunters.list) {
    const boarding = state.config.hunters.types[ship.type].boarding;
    if (!boarding || ship.countdown !== 0) continue;
    const room = boarding.rooms[rollInt(state, boarding.rooms.length)]!;
    for (let i = 0; i < boarding.count; i++) spawnHostile(state, boarding.hostile, room);
    if (boarding.hostile === PIRATE) recordShipStat(state, "pirates_boarded", boarding.count);
    ship.countdown = null;
    neronAnnounce(state, "piratesBoarded");
    recordPublicMoment(state, "piratesBoarded");
  }
}

/** Makes a hostile of `kind` in `room` and returns it. Mutates a state the caller already cloned. */
export function spawnHostile(state: GameState, kind: string, room: RoomId): HostileState {
  const def = hostileKinds()[kind];
  if (!def) throw new Error(`Unknown hostile kind ${kind}`);
  const hostile = def.create(state, `${HOSTILE_ID_PREFIX}${state.nextHostileId++}`, room);
  state.hostiles.push(hostile);
  def.onSpawn(state, hostile);
  return hostile;
}

/** The hostiles in a living player's room (none for the dead). */
export const hostilesHere = (state: Readonly<GameState>, player: Readonly<PlayerState>): HostileState[] =>
  player.alive ? state.hostiles.filter((h) => h.room === player.room) : [];

/** The hostile with this id in the player's room, if any. */
export const hostileHere = (state: Readonly<GameState>, player: Readonly<PlayerState>, id: string): HostileState | undefined =>
  hostilesHere(state, player).find((h) => h.id === id);

/** The items a hostile holds (owner, 2026-12-06). Never sent to anyone: they show only once dropped. */
export const hostileItems = (state: Readonly<GameState>, hostile: Readonly<HostileState>): ItemState[] =>
  state.items.filter((i) => i.at.kind === "hostile" && i.at.id === hostile.id);

/** Whether a hostile has a free slot: fewer held items than its kind's `inventorySlots`. */
export const hostileHasRoom = (state: Readonly<GameState>, hostile: Readonly<HostileState>): boolean =>
  hostileItems(state, hostile).length < (hostileKinds()[hostile.kind]?.inventorySlots(state) ?? 0);

/**
 * Puts an item (one already in `state.items`, wherever it is) into a hostile's inventory. False, and nothing changes,
 * when it has no free slot. Mutates a state the caller already cloned.
 */
export function giveHostileItem(state: GameState, hostile: Readonly<HostileState>, item: ItemState): boolean {
  if (!hostileHasRoom(state, hostile)) return false;
  item.at = { kind: "hostile", id: hostile.id };
  return true;
}

/**
 * The one way a hostile's HP goes down. Floors at 0; at 0 it dies: it is removed, what it held lands on its room's
 * floor (owner, 2026-12-06: no log line of its own), its death is public in its room, and its kind's `onDeath` runs. Mutates a state the caller already cloned.
 */
export function damageHostile(state: GameState, hostile: HostileState, amount: number, killer?: PlayerState): void {
  if (!state.hostiles.includes(hostile) || amount <= 0) return;
  const before = hostile.hp;
  hostile.hp = Math.max(0, hostile.hp - amount);
  const lost = before - hostile.hp;
  if (killer && lost > 0) recordStat(state, killer, "damage_dealt_to_hostiles", lost);
  if (hostile.hp > 0) return;
  if (killer) recordStat(state, killer, "hostiles_killed");
  for (const item of hostileItems(state, hostile)) item.at = { kind: "room", id: hostile.room };
  state.hostiles = state.hostiles.filter((h) => h !== hostile);
  logPublic(state, hostile.room, "hostileDied", hostileWho(hostile));
  coldBloodDeath(state, hostile.room);
  hostileKinds()[hostile.kind]?.onDeath(state, hostile);
}

/**
 * A player's action against a hostile is resolved, hit or miss: its kind may answer (the intruder punches back at a
 * melee attack). Nothing if it died of it, or the game ended. Mutates a state the caller already cloned.
 */
export function hostileAttacked(state: GameState, id: string, attacker: Readonly<PlayerState>, melee: boolean): void {
  const hostile = state.hostiles.find((h) => h.id === id);
  if (!hostile || state.phase !== "playing") return;
  // Its answer is its own act, not the attacker's: Nimble and Ninja don't hide or rename its lines.
  withoutActor(() => hostileKinds()[hostile.kind]?.onAttacked(state, hostile, attacker, melee));
}

/**
 * At each cycle change, after the item NPCs (npcs.ts): each hostile takes its turn, in spawn order, except that kinds may
 * put some first (`actsEarly`: full vermin). One killed before
 * its turn skips it. Mutates a state the caller already cloned.
 */
export function hostileCycle(state: GameState): void {
  // Those whose kind says so act first (a full vermin, owner 2026-12-08), each group in spawn order.
  const early = (h: HostileState) => hostileKinds()[h.kind]?.actsEarly(h) === true;
  const order = [...state.hostiles.filter(early), ...state.hostiles.filter((h) => !early(h))];
  for (const id of order.map((h) => h.id)) {
    if (state.phase !== "playing") return;
    const hostile = state.hostiles.find((h) => h.id === id);
    if (hostile) hostileKinds()[hostile.kind]?.turn(state, id);
  }
}
