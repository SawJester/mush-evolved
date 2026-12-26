import { Action, type ActionVisibility } from "./action.ts";
import { board } from "./takeoff.ts";
import { hasSpacesuit } from "../expeditions.ts";
import { shipAboard, shipsInFlight, spacePlace } from "../patrol.ts";
import type { GameState, PlayerState } from "../types.ts";

export type EjectActionData = { type: "eject" };

/**
 * A Mush carrying a working spacesuit ejects into space from a patrol ship or the Pasiphae in flight (owner, 2026-12-18,
 * #390): 1 AP, 25% injury, 25% dirty. Never offered to anyone else (not shown disabled). No log line and no announcement:
 * the player goes to their own space place (`spacePlace`) with everything they carry, and the empty ship floats where it
 * was, still in flight for the hunters and Magnetic Net. There is no way back aboard; a jump kills them (hunters.ts).
 */
export class EjectAction extends Action<EjectActionData> {
  override mushOnly = true;
  // Private: no busy bar for anyone else, and nothing in any room's history.
  override visibility: ActionVisibility = "private";

  // Nothing about it reaches anyone, so not in the action history either.
  override recorded = false;

  constructor() {
    super("eject");
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.patrol.eject.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): EjectActionData[] {
    return canEject(state, player) ? [{ type: "eject" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    return canEject(state, player) ? null : "cant_eject";
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.patrol.eject.dirtyChance;
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.patrol.eject.injuryChance;
  }

  override apply(state: GameState, player: PlayerState): void {
    board(state, player, spacePlace(player.id));
  }
}

/** A living Mush with a working spacesuit, aboard a ship in flight (out, not destroyed, not on a planet). */
function canEject(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  const ship = shipAboard(player);
  return player.alive && player.role === "mush" && ship !== undefined && shipsInFlight(state).includes(ship) && hasSpacesuit(state, player);
}
