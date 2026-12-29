import { Action, IN_PRESELECTION, type ActionVisibility, isString } from "./action.ts";
import { ITRACKIE_ITEM } from "../itemIds.ts";
import { isOwnITrackie, itemsIn } from "../items.ts";
import { logPrivate } from "../log.ts";
import { resetHacksOn } from "../radioPiracy.ts";
import { recordStat } from "../stats.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export type FactoryResetActionData = { type: "factory_reset"; item: string };

/** The iTrackies `player` can reset: any they carry, and their own on their room's floor. */
function resettable(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] {
  const carried = itemsIn(state, { kind: "player", id: player.id });
  const onFloor = itemsIn(state, { kind: "room", id: player.room });
  const carriedITrackies = carried.filter((item) => item.type === ITRACKIE_ITEM);
  const ownOnFloor = onFloor.filter((item) => isOwnITrackie(item, player));
  return [...carriedITrackies, ...ownOnFloor];
}

/**
 * Factory reset of an iTrackie you carry, yours or not, or your own on your room's floor (owner, 2026-11-18, 2026-12-27,
 * 2026-12-28, radioPiracy.ts):
 * `factoryReset.cost.ap` (1) AP. It ends every Radio Piracy hack on that one. Private: the resetter always gets the same
 * line, which never says whether there was a hack; each hacker who lost one gets a private line (`resetHacksOn`).
 */
export class FactoryResetAction extends Action<FactoryResetActionData> {
  override visibility: ActionVisibility = "private";

  constructor() {
    super("factory_reset", { item: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.factoryReset.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): FactoryResetActionData[] {
    return resettable(state, player).map((i) => ({ type: "factory_reset", item: i.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: FactoryResetActionData): string | null {
    if (state.preselection) return IN_PRESELECTION;
    const canReset = resettable(state, player).some((i) => i.id === target.item);
    return canReset ? null : "no_such_item";
  }

  override apply(state: GameState, player: PlayerState, target: FactoryResetActionData): void {
    resetHacksOn(state, state.items.find((i) => i.id === target.item)!, player); // checked, so it exists
    recordStat(state, player, "factory_resets");
    logPrivate(state, player.id, "factoryReset");
  }
}
