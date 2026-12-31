// Fire (owner, 2026-10-25, #184; the original's FIRE_* numbers in Gameplay.hx and eMush's DifficultyConfigData.php).
// `GameState.fires` lists the burning rooms. A new fire is always announced in global chat, without the room (owner,
// 2026-11-01); only the living in a burning room see that it burns (`PlayerView.roomOnFire`). Fire burns no oxygen.
// Putting one out is actions/extinguish.ts.

import { inGarden, isPlanted, plantControllerWorking } from "./botany.ts";
import { breakEquipment, breakItem, workingBreakable } from "./breakage.ts";
import { isFireproof } from "./drones.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { isWorking, itemsIn, namedItemParams, plantParams } from "./items.ts";
import { CHEAT_ROOM } from "./cheatRoom.ts";
import { shipInvincible } from "./cheats.ts";
import { neronAnnounce } from "./chat.ts";
import { damage } from "./death.ts";
import { damageHostile } from "./hostiles.ts";
import { grantGloryToMind, hullLostGlory } from "./glory.ts";
import { destroyShip } from "./hunters.ts";
import { logPublic } from "./log.ts";
import { bodyOf } from "./mind.ts";
import { projectActive } from "./projects.ts";
import { forgetReports } from "./reports.ts";
import { inCraft } from "./patrol.ts";
import { roll, rollFloat, rollInt } from "./rng.ts";
import { recordShipMax, recordShipMin, recordShipStat, recordStat } from "./stats.ts";
import type { GameState, ItemState, PlayerId, RoomId } from "./types.ts";

/** The Daedalus's own rooms: every room but the patrol ships' (incidents and fire stay aboard). */
export const daedalusRooms = (state: Readonly<GameState>): RoomId[] => Object.keys(state.config.rooms).filter((room) => !inCraft(room) && room !== CHEAT_ROOM);

export const isOnFire = (state: Readonly<GameState>, room: RoomId): boolean => state.fires.includes(room);

/** Whether the Hydroponics center (`PLANT_CONTROLLER`) in the garden room is working, protecting plants there from fire. */
export const isGardenProtected = plantControllerWorking;

/**
 * At a cycle change, before incidents and fires act: lights each room a Pyromaniac set (actions/ignite.ts), carrying
 * the mind a Mush Pyromaniac left in `fireBy`.
 */
export function ignitePending(state: GameState): void {
  const rooms = state.pendingFires;
  state.pendingFires = [];
  for (const room of rooms) startFire(state, room, state.fireBy[room]);
}

/**
 * Sets a room on fire, if it isn't already, and NERON announces it. `by` is the mind that started the fire's chain
 * (a Mush Pyromaniac's): it earns `FIRE_CASCADE` for this fire, whether set or spread (owner, 2026-11-30, #541; whole
 * chain, 2026-12-03, #545). Mutates a state the caller already cloned.
 */
export function startFire(state: GameState, room: RoomId, by?: PlayerId): void {
  if (isOnFire(state, room)) return;
  state.fires.push(room);
  recordShipMax(state, "peak_simultaneous_fires", state.fires.length);
  if (by === undefined) delete state.fireBy[room];
  else {
    state.fireBy[room] = by;
    grantGloryToMind(state, "FIRE_CASCADE", by);
    const pyro = state.players.find((p) => p.id === bodyOf(state, by));
    if (pyro) recordStat(state, pyro, "skill_pyromane_fires_caused");
  }
  forgetReports(state, { room }); // A relit fire starts unreported (#444).
  neronAnnounce(state, "fireStarted");
}

/**
 * At each cycle change, after incidents (so a fire acts in the cycle it starts): each room that was burning either
 * spreads to a neighbour not on fire (`spreadChance`, at most `maxSpreads` a cycle; a fire it starts acts from the next
 * cycle) or does damage: each breakable piece of equipment and each breakable item on the floor (with a room log line)
 * breaks with `breakChance`, each planted hydropot on the floor loses its plant (leaving an empty pot) unless it is in
 * the garden room while the Hydroponics center was working before incidents/fire, the hull loses `hullDamage` with
 * `hullChance`, and everyone present, hostiles included, loses `damage` HP. Mutates a state the caller already cloned.
 */
export function fireCycle(state: GameState, gardenProtected = isGardenProtected(state)): void {
  if (state.phase !== "playing") return;
  if (projectActive(state, "AUTO_WATERING")) {
    const chance = state.config.project.autoWatering.extinguishChance;
    state.fires = state.fires.filter((room) => {
      if (rollFloat(state) >= chance) return true;
      neronAnnounce(state, "fireExtinguishedSprinklers");
      return false;
    });
  }
  if (state.fires.length > 0) recordShipStat(state, "cycles_with_active_fires");
  const config = state.config.fire;
  let spreads = 0;
  for (const room of [...state.fires]) {
    if (state.phase !== "playing") return;
    const neighbours = (state.config.rooms[room] ?? []).filter((r) => !isOnFire(state, r) && !inCraft(r));
    if (rollFloat(state) < config.spreadChance && spreads < config.maxSpreads && neighbours.length > 0) {
      spreads += 1;
      startFire(state, neighbours[rollInt(state, neighbours.length)]!, state.fireBy[room]);
      recordShipStat(state, "fires_spread");
      continue;
    }
    for (const equipment of workingBreakable(state, room)) if (rollFloat(state) < config.breakChance) breakEquipment(state, equipment);
    // Owner, 2026-11-07: the same chance for each working item that can break and lies on the floor (not what people
    // carry); public room line `fireBrokeItem`, or `fireDestroyedItem` for one that is destroyed when broken. A
    // Firefighter drone is never broken by fire, so it doesn't roll (#412, owner, 2026-11-12).
    for (const item of itemsIn(state, { kind: "room", id: room }).filter((i) => isWorking(i) && ITEM_TYPES[i.type]?.canBreak && !isFireproof(i))) {
      // A shell's blast earlier in this loop may have broken or destroyed it already, or ended the game.
      if (state.phase !== "playing") return;
      if (!isWorking(item) || !state.items.includes(item)) continue;
      if (rollFloat(state) >= config.breakChance) continue;
      breakItem(state, item);
      logPublic(state, room, ITEM_TYPES[item.type]!.isDestroyedWhenBroken ? "fireDestroyedItem" : "fireBrokeItem", namedItemParams(item));
    }
    if (state.phase !== "playing") return;
    // Hydropots (`tree_pot`) are immune to fire and breakage, but fire kills the plant inside (leaving an empty pot)
    // unless the pot is in the garden room and the Hydroponics center was working before incidents and fire ran.
    for (const pot of itemsIn(state, { kind: "room", id: room }).filter(isPlanted)) {
      if (gardenProtected && inGarden(state, pot)) continue;
      if (rollFloat(state) >= config.breakChance) continue;
      const { species } = pot.plant;
      delete (pot as ItemState).plant;
      logPublic(state, room, "fireKilledPlant", plantParams(species, pot.customName));
    }
    if (rollFloat(state) < config.hullChance) {
      const loss = roll(state, config.hullDamage);
      if (!shipInvincible(state)) {
        const before = state.ship.hull;
        state.ship.hull = Math.max(0, state.ship.hull - loss);
        const hullLost = before - state.ship.hull;
        hullLostGlory(state, hullLost);
        if (hullLost > 0) {
          recordShipStat(state, "hull_lost_total", hullLost);
          recordShipStat(state, "hull_lost_to_fires", hullLost);
        }
        recordShipMin(state, "lowest_hull_reached", state.ship.hull);
      }
      if (state.ship.hull === 0) {
        destroyShip(state);
        return;
      }
    }
    const present = state.players.filter((p) => p.alive && p.room === room);
    if (present.length > 0) logPublic(state, room, "fireBurns");
    for (const p of present) damage(state, p, config.damage, "burnt");
    // Hostiles burn like players (owner, 2026-12-09), with no line of their own beyond a death.
    for (const h of state.hostiles.filter((x) => x.room === room)) damageHostile(state, h, config.damage);
  }
}
