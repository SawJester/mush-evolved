// Support drones (#411, phase 1 of #410; owner, 2026-11-11, from eMushpedia "Drone de soutien"). A drone is an NPC
// item (npcs.ts) with its own state in `ItemState.drone`. Each cycle change, a working drone aboard the Daedalus
// repairs the first broken thing in its room it can repair, or else moves to a neighbouring room. A carried drone
// acts in its carrier's room, and with nothing to repair it leaves the inventory for a neighbouring room too (owner,
// 2026-11-11, as eMush). Upgrades (#412, actions/upgrade_drone.ts): a Firefighter drone puts out its room's fire before
// anything else and fire never breaks it; a Turbo drone has `config.drones.turboChance` of a second turn (a full one,
// which may move it again), never a third (owner, 2026-11-12); a Sensor drone (#413) steps along `shortestPath` toward
// the nearest trouble (fire if Firefighter, else broken repairable equipment or floor item, else, if Pilot, a bay with a
// ship it would take off in, #924) with ties broken by door order, falling back to a random move. It never repairs a hidden item (no new way to learn
// of one) nor anything someone carries (inventories are private). A broken drone does nothing. Its lines are public in
// the room; NERON says nothing.
// A Pilot drone (#415, owner, 2026-12-27) in a bay takes off in a docked patrol ship when hunters are around, shoots one
// hunter a turn and lands in the ship's bay when it is done or in danger. `DroneState.flight` says which ship it flies; a
// drone in a ship it didn't take off in itself does nothing. NERON's crew lock doesn't stop it, and its manoeuvres are clean.
// The wiki's NPC page words this behaviour by hand (`wiki.npc.drone.*` in wiki/src/content/i18n/, #893): change it there too.

import { repairEquipment } from "./gravity.ts";
import { isBreakable } from "./breakage.ts";
import { isOnFire } from "./fire.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { itemsIn, namedItemParams } from "./items.ts";
import { logPublic } from "./log.ts";
import { newDrone } from "./droneIdentity.ts";
import { damageHunter, shootingHunters } from "./hunters.ts";
import { isTraveling } from "./navigation.ts";
import type { Npc } from "./npcs.ts";
import { shortestPath } from "./paths.ts";
import { doorOtherRoom, doorsOf, isDoorBroken, openDoors, repairDoor } from "./doors.ts";
import { offShip, PATROL_SHIPS, patrolShip, type PatrolShip } from "./patrol.ts";
import { dockShip, patrolShotDamage } from "./patrolFlight.ts";
import { rollFloat, rollInt } from "./rng.ts";
import { recordShipStat } from "./stats.ts";
import type { DoorId, DroneState, Equipment, GameState, ItemState, LogParams, RoomId } from "./types.ts";

export { DRONE_MAX_SERIAL, DRONE_NAMES, newDrone } from "./droneIdentity.ts";

/**
 * The upgrades a Robotics Expert can fit (#412, #413, #415). Permanent ids.
 */
export const DRONE_UPGRADES = ["firefighter", "turbo", "sensor", "pilot"] as const;
export type DroneUpgrade = (typeof DRONE_UPGRADES)[number];

export const isDroneUpgrade = (x: unknown): x is DroneUpgrade => typeof x === "string" && (DRONE_UPGRADES as readonly string[]).includes(x);

export const hasUpgrade = (item: Readonly<ItemState>, upgrade: DroneUpgrade): boolean => item.drone?.upgrades.includes(upgrade) ?? false;

/** Fire never breaks a Firefighter drone (fire.ts). */
export const isFireproof = (item: Readonly<ItemState>): boolean => hasUpgrade(item, "firefighter");

/** A drone in a log line: its custom name alone when renamed, else `drone` + `serial`, which the client puts together. */
export const droneParams = (item: Readonly<ItemState>, drone: Readonly<DroneState>): LogParams =>
  item.customName ? { drone: item.customName } : { drone: drone.name, serial: drone.serial };

/** A drone task's chance: the base x `failureMultiplier` per failure in a row, capped at `maxChance`. */
export function droneChance(state: Readonly<GameState>, base: number, failures: number): number {
  const { failureMultiplier, maxChance } = state.config.drones;
  return Math.min(maxChance, base * failureMultiplier ** failures);
}

type RepairTarget = { equipment: Equipment; chance: number } | { door: DoorId; chance: number } | { item: ItemState; chance: number };

/**
 * What a drone in `room` would repair: the room's first broken repairable equipment, in the room's order, else its
 * first broken door, else the first broken repairable item on its floor, in creation order, never one someone hid
 * (owner, 2026-11-11).
 */
export function droneRepairTarget(state: Readonly<GameState>, room: RoomId): RepairTarget | undefined {
  const equipment = (state.equipment[room] ?? []).find((e) => e.broken && isBreakable(state, e.type));
  if (equipment) return { equipment, chance: state.config.repair.chance[equipment.type]! };
  const door = doorsOf(state, room).find((d) => d.broken);
  if (door) return { door: door.id, chance: state.config.repair.chance.DOOR! };
  const item = itemsIn(state, { kind: "room", id: room }).find((i) => i.broken && i.hiddenBy === undefined && ITEM_TYPES[i.type]?.repairChance !== undefined);
  return item && { item, chance: ITEM_TYPES[item.type]!.repairChance! };
}

/** One repair try, if there is something to repair: one seeded roll, Repair's effect on a success. Returns whether it tried. */
function repair(state: GameState, item: ItemState, drone: DroneState, room: RoomId): boolean {
  const target = droneRepairTarget(state, room);
  if (!target) return false;
  const success = rollFloat(state) < droneChance(state, target.chance, drone.failures.repair);
  // Owner, 2026-11-11: a success resets the count, as for the crew (eMush keeps it).
  drone.failures.repair = success ? 0 : drone.failures.repair + 1;
  if ("door" in target) {
    if (success) {
      repairDoor(state, target.door);
      recordShipStat(state, "drone_repairs");
    }
    logPublic(state, room, success ? "droneRepairedDoor" : "droneRepairFailedDoor", {
      ...droneParams(item, drone),
      room: doorOtherRoom(target.door, room)!,
    });
    return true;
  }
  const what: LogParams = "equipment" in target ? { equipment: target.equipment.type } : namedItemParams(target.item);
  const key = "equipment" in target ? (success ? "droneRepaired" : "droneRepairFailed") : success ? "droneRepairedItem" : "droneRepairFailedItem";
  // A repaired turret gets its charges back on its own (hunters.ts reads `broken`), as with Repair.
  if (success) {
    if ("equipment" in target) repairEquipment(state, target.equipment);
    else delete target.item.broken;
    recordShipStat(state, "drone_repairs");
  }
  logPublic(state, room, key, { ...droneParams(item, drone), ...what });
  return true;
}

/**
 * A Firefighter drone's try at its room's fire, if there is one: one seeded roll at Extinguish's base chance raised by
 * its own failure count, which a success resets (owner, 2026-11-12, as for repair). Returns whether it tried.
 */
function extinguish(state: GameState, item: ItemState, drone: DroneState, room: RoomId): boolean {
  if (!hasUpgrade(item, "firefighter") || !isOnFire(state, room)) return false;
  const success = rollFloat(state) < droneChance(state, state.config.extinguish.chance, drone.failures.extinguish);
  drone.failures.extinguish = success ? 0 : drone.failures.extinguish + 1;
  if (success) state.fires = state.fires.filter((r) => r !== room);
  logPublic(state, room, success ? "droneExtinguished" : "droneExtinguishFailed", droneParams(item, drone));
  return true;
}

/**
 * The next room along `shortestPath` toward the highest-priority trouble a Sensor drone (#413) can handle:
 * a burning room (only with Firefighter), then a room with broken repairable equipment or floor item, then a bay with a
 * ship it would take off in (only with Pilot, #924). Ties go by door order in `config.rooms`; undefined if no target is reachable.
 */
function sensorStep(state: Readonly<GameState>, item: Readonly<ItemState>, room: RoomId): RoomId | undefined {
  const targets: ((r: RoomId) => boolean)[] = [];
  if (hasUpgrade(item, "firefighter")) targets.push((r) => isOnFire(state, r));
  targets.push((r) => droneRepairTarget(state, r) !== undefined);
  if (hasUpgrade(item, "pilot")) targets.push((r) => shipToFly(state, item, r) !== undefined);
  for (const match of targets) {
    const step = shortestPath(state.config.rooms, room, (r) => r !== room && !offShip(r) && match(r), openDoors(state))?.[0];
    if (step) return step;
  }
  return undefined;
}

/** Moves a drone in `room` (on its floor, or carried there) to a neighbouring room's floor aboard the Daedalus (Sensor pathfinding first if upgraded, else random), with public lines in both. Returns where it ends up. */
function wander(state: GameState, item: ItemState, drone: DroneState, room: RoomId): RoomId {
  // A broken door (#330) stops a drone like anyone else.
  const neighbours = (state.config.rooms[room] ?? []).filter((r) => !offShip(r) && !isDoorBroken(state, room, r));
  if (neighbours.length === 0) return room;
  const to = (hasUpgrade(item, "sensor") && sensorStep(state, item, room)) || neighbours[rollInt(state, neighbours.length)]!;
  item.at = { kind: "room", id: to };
  recordShipStat(state, "drone_moves");
  logPublic(state, room, "droneLeft", { ...droneParams(item, drone), room: to });
  logPublic(state, to, "droneEntered", { ...droneParams(item, drone), room });
  return to;
}

/** The patrol ship a drone is flying: one it took off in itself and is still in. */
function shipFlown(item: Readonly<ItemState>): PatrolShip | undefined {
  const flight = item.drone?.flight;
  return flight && item.at.kind === "room" && item.at.id === flight.ship ? patrolShip(flight.ship) : undefined;
}

/**
 * The docked patrol ship a Pilot drone in `room` would take off in: never the Pasiphae, with enough charges and armor, the
 * fewest charges first and ties by ship order. None without hunters, with a swarm of them, or while the ship travels.
 */
function shipToFly(state: Readonly<GameState>, item: Readonly<ItemState>, room: RoomId): PatrolShip | undefined {
  const { takeoffCharges, landingArmor, swarm } = state.config.drones.pilot;
  if (!hasUpgrade(item, "pilot") || state.launched !== null || isTraveling(state)) return undefined;
  if (state.hunters.list.length === 0 || shootingHunters(state) >= swarm) return undefined;
  const charges = (s: PatrolShip) => state.patrolShips[s.id]!.charges;
  return PATROL_SHIPS.filter((s) => {
    const { out, destroyed, armor } = state.patrolShips[s.id]!;
    return s.kind === "patrol" && s.bay === room && !out && !destroyed && charges(s) >= takeoffCharges && armor > landingArmor;
  }).sort((a, b) => charges(a) - charges(b))[0];
}

/** Takes off, always cleanly (carried, it leaves the inventory, as when it moves), with a public line in the bay. */
function takeOff(state: GameState, item: ItemState, drone: DroneState, ship: PatrolShip): RoomId {
  state.patrolShips[ship.id]!.out = true;
  drone.flight = { ship: ship.id, since: state.cycle };
  item.at = { kind: "room", id: ship.id };
  logPublic(state, ship.bay, "droneTakeoff", { ...droneParams(item, drone), room: ship.id });
  return ship.id;
}

/** Whether the ship a drone flies is in too much danger to stay out: low armor, a swarm, or a crowd for some cycles. */
function inDanger(state: Readonly<GameState>, drone: Readonly<DroneState>, ship: PatrolShip): boolean {
  const { landingArmor, crowd, swarm } = state.config.drones.pilot;
  const hunters = shootingHunters(state);
  return state.patrolShips[ship.id]!.armor <= landingArmor || hunters >= swarm || (hunters >= crowd.hunters && state.cycle - drone.flight!.since >= crowd.cycles);
}

/**
 * One shot at the oldest hunter, if there is one and a charge left: the charge goes hit or miss, a miss raises the next
 * shot's chance and a hit resets it. A kill's line goes in the ship's own room, so the crew only sees the hunter count
 * drop. Returns whether it shot.
 */
function shoot(state: GameState, item: ItemState, drone: DroneState, ship: PatrolShip): boolean {
  const shipState = state.patrolShips[ship.id]!;
  const hunter = state.hunters.list[0];
  if (!hunter || shipState.charges === 0) return false;
  shipState.charges -= 1;
  const base = state.config.patrol.shot.chance * state.config.drones.pilot.accuracyFactor;
  const hit = rollFloat(state) < droneChance(state, base, drone.failures.shoot);
  drone.failures.shoot = hit ? 0 : drone.failures.shoot + 1;
  if (hit && damageHunter(state, hunter.id, patrolShotDamage(state))) logPublic(state, ship.id, "dronePatrolKill", { ...droneParams(item, drone), hunter: hunter.type });
  return true;
}

/** Lands in the ship's own bay, always cleanly, with a public line there. */
function land(state: GameState, item: ItemState, drone: DroneState, ship: PatrolShip): RoomId {
  dockShip(state, ship);
  logPublic(state, ship.bay, "droneLanded", { ...droneParams(item, drone), room: ship.id });
  return ship.bay;
}

/** The Daedalus jumps: every ship a drone flies docks first (`pullShipsAboard`, actions/land.ts). Mutates a cloned state. */
export function dockDroneShips(state: GameState): void {
  for (const item of state.items) {
    const ship = shipFlown(item);
    if (ship) land(state, item, item.drone!, ship);
  }
}

/**
 * One turn: put out a fire (Firefighter), else repair, else fly (Pilot): take off, or in flight land if in danger, shoot,
 * or land with nothing left to shoot (at or with). Else wander. Returns the room it ends the turn in.
 */
function turn(state: GameState, item: ItemState, drone: DroneState, room: RoomId): RoomId {
  if (extinguish(state, item, drone, room) || repair(state, item, drone, room)) return room;
  const flown = shipFlown(item);
  if (flown) return !inDanger(state, drone, flown) && shoot(state, item, drone, flown) ? room : land(state, item, drone, flown);
  const ship = shipToFly(state, item, room);
  if (ship) return takeOff(state, item, drone, ship);
  return wander(state, item, drone, room);
}

/** The support drone's behaviour (npcs.ts). */
export const supportDrone: Npc = {
  create: (state, item) => {
    item.drone = newDrone(state);
  },
  act: (state, item, room) => {
    if (item.broken || (offShip(room) && !shipFlown(item))) return;
    // A drone made before drones had state (a game started before #411 landed) gets it on its first turn.
    const drone = (item.drone ??= newDrone(state));
    const now = turn(state, item, drone, room);
    // Turbo (owner, 2026-11-12): one roll for a full second turn, in the room the first left it in; never a third.
    if (hasUpgrade(item, "turbo") && state.phase === "playing" && rollFloat(state) < state.config.drones.turboChance) turn(state, item, drone, now);
  },
};
