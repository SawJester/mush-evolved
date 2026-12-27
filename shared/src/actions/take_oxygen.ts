import { Action, IN_PRESELECTION, NO_SPACE, type ActionVisibility, isString } from "./action.ts";
import { equipmentHere } from "../equipment.ts";
import { OXYGEN_CAPSULE_ITEM } from "../itemIds.ts";
import { hasSpace, produceItem } from "../items.ts";
import { logSecret } from "../log.ts";
import { recordPublicMoment } from "../moments.ts";
import { recordShipMin, recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";
import { OXYGEN_PER_CAPSULE } from "../itemTypes.ts";

export type TakeOxygenActionData = { type: "take_oxygen"; equipment: string };

/**
 * Take an oxygen capsule from an oxygen tank (the two central storages), like a fuel capsule (owner, 2026-10-24): 0 AP,
 * no injury chance (owner, 2026-11-25: eMush's; putting it back keeps one), secret, one slot, never dropped. It takes one oxygen from the ship's stock; return_oxygen puts it back.
 * Refused, shown disabled, during pre-selection, when oxygen can't drop (owner, 2026-11-27, as eMush).
 */
export class TakeOxygenAction extends Action<TakeOxygenActionData> {
  override visibility: ActionVisibility = "secret";

  constructor() {
    super("take_oxygen", { equipment: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): TakeOxygenActionData[] {
    return equipmentHere(state, player, "OXYGEN_TANK").map((tank): TakeOxygenActionData => ({ type: "take_oxygen", equipment: tank.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: TakeOxygenActionData): string | null {
    if (!equipmentHere(state, player, "OXYGEN_TANK").some((tank) => tank.id === target.equipment)) return "cant_take_oxygen";
    if (state.preselection) return IN_PRESELECTION;
    if (state.ship.oxygen < OXYGEN_PER_CAPSULE) return "empty";
    return hasSpace(state, { kind: "player", id: player.id }) ? null : NO_SPACE;
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.oxygenCapsule.cost.ap, mp: 0 };
  }

  override apply(state: GameState, player: PlayerState, _target: TakeOxygenActionData): void {
    state.ship.oxygen -= OXYGEN_PER_CAPSULE;
    if (state.ship.oxygen === 0) recordPublicMoment(state, "oxygenOut");
    recordShipMin(state, "lowest_oxygen_reached", state.ship.oxygen);
    produceItem(state, player, OXYGEN_CAPSULE_ITEM);
    recordStat(state, player, "oxygen_capsules_moved");
    logSecret(state, player.id, "tookOxygen", { name: player.character });
  }
}
