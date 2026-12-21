import { Action, type ActionVisibility, CREW_LOCK, isString, TRAVEL_UNDERWAY, TRAVELING } from "./action.ts";
import { endPushToLeave } from "./accommodate.ts";
import { criticalChoiceRefusal, type CriticalChoice, isCriticalChoice, leaveBehind, noticeLeftBehind } from "../critical.ts";
import { damage, withEndDeferred } from "../death.ts";
import { hullLostGlory } from "../glory.ts";
import { destroyPatrolShip, destroyShip } from "../hunters.ts";
import { logPrivate, logSecret } from "../log.ts";
import { isTraveling } from "../navigation.ts";
import { cleanManoeuvreChance } from "../modifiers.ts";
import { canTakeoff, dockedHere, groundedBy, interfaceId, PATROL_SHIPS, type PatrolShip } from "../patrol.ts";
import { roll, rollFloat } from "../rng.ts";
import { setRoom } from "../spot.ts";
import { recordShipMin, recordShipStat, recordStat } from "../stats.ts";
import { hasSkill } from "../skills.ts";
import type { GameState, PlayerState, RoomId } from "../types.ts";

/** `critical`: the launch dialog's choice (critical.ts); left out, the critical items are left behind. */
export type TakeoffActionData = { type: "takeoff"; equipment: string; critical?: CriticalChoice };

/**
 * Take off in a docked patrol ship or the Pasiphae from its interface in the bay (owner, 2026-10-24, docs/plans/archive/patrol.md):
 * 2 AP, always works, and moves the pilot alone into the ship's room. Gated by NERON's piloting crew lock unless the
 * actor is a Pilot or has `freeHacking` (owner, 2026-11-21). Secret: the line goes in the bay before the pilot leaves,
 * so whoever is there (or a camera) sees it. A push the pilot is part of ends. Critical items stay in the bay (critical.ts,
 * #517): a Mush may send `critical: "keep"`, a human may not.
 */
export class TakeoffAction extends Action<TakeoffActionData> {
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("takeoff", { equipment: isString, critical: isCriticalChoice });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.patrol.takeoff.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): TakeoffActionData[] {
    // Grounded (Chronic Vertigo; owner, 2026-11-22), the crew lock and a ship still traveling show disabled with the reason (owner, 2026-12-05).
    return dockedHere(state, player).map((ship): TakeoffActionData => ({ type: "takeoff", equipment: interfaceId(ship) }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: TakeoffActionData): string | null {
    if (!canTakeoff(state, player)) return groundedBy(player) ?? CREW_LOCK;
    if (state.launched !== null) return TRAVEL_UNDERWAY;
    if (isTraveling(state)) return TRAVELING;
    if (!dockedHere(state, player).some((ship) => interfaceId(ship) === target.equipment)) return "no_ship";
    return criticalChoiceRefusal(player, target.critical);
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.patrol.takeoff.injuryChance;
  }

  override apply(state: GameState, player: PlayerState, target: TakeoffActionData): void {
    const ship = PATROL_SHIPS.find((s) => interfaceId(s) === target.equipment)!; // checked, so it exists
    endPushToLeave(state, player);
    logSecret(state, player.id, "patrolTakeoff", { name: player.character, room: ship.id });
    state.patrolShips[ship.id]!.out = true;
    recordStat(state, player, "patrol_takeoffs");
    if (hasSkill(player, "pilot")) recordStat(state, player, "skill_pilot_piloting_actions");
    const bay = player.room;
    const left = leaveBehind(state, player, bay, target.critical === "keep");
    board(state, player, ship.id);
    noticeLeftBehind(state, player, bay, left);
    manoeuvre(state, player, ship);
  }
}

/** Into the ship's room (takeoff) or back to the bay (landing). Nobody stands at a door: a ship has none. */
export function board(state: GameState, player: PlayerState, room: RoomId): void {
  setRoom(state, player, room);
  delete player.spot;
  delete player.enteredFrom;
}

/**
 * A takeoff or landing: clean at `cleanManoeuvreChance` (eMush: 20%; a Pilot always), otherwise rough. Rough costs the
 * hull 2 to 4 straight through the shield, the ship 1 armor (destroying it at 0: owner, 2026-11-15), and the pilot 0 to 2
 * hp, told only to the pilot (owner, 2026-10-24); the crew sees the hull counter. Mutates a cloned state.
 */
export function manoeuvre(state: GameState, pilot: PlayerState, ship: PatrolShip): void {
  const chance = cleanManoeuvreChance(state, pilot);
  if (chance >= 1) return;
  if (rollFloat(state) < chance) return;
  const rough = state.config.patrol.rough;
  const hull = roll(state, rough.hull);
  const hp = roll(state, rough.hp);
  const shipState = state.patrolShips[ship.id]!;
  shipState.armor = Math.max(0, shipState.armor - rough.armor);
  const before = state.ship.hull;
  state.ship.hull = Math.max(0, state.ship.hull - hull);
  const hullLost = before - state.ship.hull;
  hullLostGlory(state, hullLost);
  if (hullLost > 0) recordShipStat(state, "hull_lost_total", hullLost);
  recordShipMin(state, "lowest_hull_reached", state.ship.hull);
  recordStat(state, pilot, "rough_manoeuvres");
  if (shipState.armor === 0) recordStat(state, pilot, "patrol_ships_destroyed_by_pilot");
  logPrivate(state, pilot.id, "patrolRough", { hull, armor: rough.armor, hp });
  if (state.ship.hull === 0) {
    withEndDeferred(() => {
      damage(state, pilot, hp, "patrol_ship_explosion");
      if (shipState.armor === 0) destroyPatrolShip(state, ship, "patrolDestroyed");
    });
    destroyShip(state);
    return;
  }
  damage(state, pilot, hp, "patrol_ship_explosion");
  if (shipState.armor === 0) destroyPatrolShip(state, ship, "patrolDestroyed");
}
