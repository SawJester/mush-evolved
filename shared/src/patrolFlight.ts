// What a patrol ship does the same whoever flies it, a player (actions/land.ts, actions/patrol_attack.ts) or a Pilot
// drone (drones.ts, #415): docking and a shot's damage. Kept out of actions/ so drones.ts needn't import an action class.

import { patrolDamageBonus } from "./comms.ts";
import { retargetHunters } from "./hunters.ts";
import { sameContainer } from "./items.ts";
import { patrolBlasterBonus, type PatrolShip } from "./patrol.ts";
import { roll } from "./rng.ts";
import type { GameState, ItemState } from "./types.ts";

/** A patrol ship's hit: 3 to 6, with the Cygni and Blaster gun bonuses. One seeded roll. */
export const patrolShotDamage = (state: GameState): number => roll(state, state.config.patrol.shot.damage) + patrolDamageBonus(state) + patrolBlasterBonus(state);

/**
 * The ship back in its bay, without a manoeuvre, a line or its pilot: hunters aiming at it turn to the Daedalus, what lies
 * in it goes to the bay's floor, and a drone that flew it no longer does. Returns what was unloaded. Mutates a cloned state.
 */
export function dockShip(state: GameState, ship: PatrolShip): ItemState[] {
  const shipState = state.patrolShips[ship.id]!;
  shipState.out = false;
  shipState.onPlanet = null;
  retargetHunters(state, ship, { kind: "ship" });
  for (const { drone } of state.items) if (drone?.flight?.ship === ship.id) delete drone.flight;
  const cargo = state.items.filter((item) => sameContainer(item.at, { kind: "room", id: ship.id }));
  for (const item of cargo) item.at = { kind: "room", id: ship.bay };
  return cargo;
}
