import { Action, type ActionCost, type ActionVisibility, isString } from "./action.ts";
import { combustionLevel } from "./capsule.ts";
import { jarOf } from "./ultraheal.ts";
import { equipmentHere } from "../equipment.ts";
import { removeItem } from "../items.ts";
import { logSecret } from "../log.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type InjectFuelActionData = { type: "inject_fuel"; equipment: string };

/**
 * Inject fuel (owner, 2026-11-28, eMushpedia "Jar of Alien Oil"): use up a carried jar of alien oil in a fuel tank or
 * the combustion chamber in your room, adding `alienOil.fuel` (5), like that many fuel capsules returned or loaded at
 * once. Offered while the target isn't full; what doesn't fit is lost. Priced and logged like a capsule: `fuel`'s AP,
 * dirt and injury chances, a secret line.
 */
export class InjectFuelAction extends Action<InjectFuelActionData> {
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("inject_fuel", { equipment: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): InjectFuelActionData[] {
    if (!jarOf(state, player)) return [];
    return targets(state, player).map((e): InjectFuelActionData => ({ type: "inject_fuel", equipment: e.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: InjectFuelActionData): string | null {
    const equipment = targets(state, player).find((e) => e.id === target.equipment);
    if (!equipment) return "cant_inject_fuel";
    if (!jarOf(state, player)) return "no_alien_oil";
    const { fuel, combustion } = state.config.ship;
    return equipment.type === "FUEL_TANK" ? (state.ship.fuel >= fuel.max ? "full" : null) : state.ship.combustion >= combustion.max ? "full" : null;
  }

  override getCost(state: Readonly<GameState>): ActionCost {
    return { ap: state.config.fuel.cost.ap, mp: 0 };
  }

  override dirtChance(state: Readonly<GameState>): number {
    return state.config.fuel.dirtyChance;
  }

  override injuryChance(state: Readonly<GameState>): number {
    return state.config.fuel.injuryChance;
  }

  override apply(state: GameState, player: PlayerState, target: InjectFuelActionData): void {
    removeItem(state, jarOf(state, player)!.id);
    const amount = state.config.alienOil.fuel;
    if (targets(state, player).find((e) => e.id === target.equipment)!.type === "FUEL_TANK") {
      state.ship.fuel = Math.min(state.config.ship.fuel.max, state.ship.fuel + amount);
      logSecret(state, player.id, "injectedFuelTank", { name: player.character });
    } else {
      const before = state.ship.combustion;
      state.ship.combustion = Math.min(state.config.ship.combustion.max, state.ship.combustion + amount);
      recordStat(state, player, "fuel_injected", state.ship.combustion - before);
      logSecret(state, player.id, "injectedFuelChamber", { name: player.character, ...combustionLevel(state) });
    }
  }
}

/** The working fuel tanks and combustion chamber in the player's room. */
const targets = (state: Readonly<GameState>, player: Readonly<PlayerState>) =>
  [...equipmentHere(state, player, "FUEL_TANK"), ...equipmentHere(state, player, "COMBUSTION_CHAMBER_ACCESS")];
