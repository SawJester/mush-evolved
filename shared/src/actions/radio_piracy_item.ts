import { Action, BROKEN, IN_PRESELECTION, type ActionVisibility, isString } from "./action.ts";
import { ITRACKIE_ITEM } from "../itemIds.ts";
import { iTrackieOwner, isWorking, visibleItemsIn } from "../items.ts";
import { logPrivate } from "../log.ts";
import { placeHack } from "../radioPiracy.ts";
import { hasSkill } from "../skills.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export type RadioPiracyItemActionData = { type: "radio_piracy_item"; item: string };

/** The iTrackies `player` can get at themselves: on their room's floor or in their inventory, but never their own. */
const withinReach = (state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] =>
  [...visibleItemsIn(state, { kind: "room", id: player.room }, player), ...visibleItemsIn(state, { kind: "player", id: player.id }, player)].filter(
    (i) => i.type === ITRACKIE_ITEM && i.owner !== player.id && iTrackieOwner(state, i) !== undefined,
  );

/**
 * Radio Piracy on an iTrackie lying in the hacker's room or in their own inventory (owner, 2026-12-27), its owner alive
 * or dead: the same hack as the other two (actions/radio_piracy.ts, radio_piracy_room.ts), for
 * `radioPiracy.inRoomCost.ap` (2) AP. It shares their once-a-day limit (`PlayerState.radioHackToday`), is private like
 * them, and has the same name for players; it sits on the item's own panel. A broken one shows it disabled.
 */
export class RadioPiracyItemAction extends Action<RadioPiracyItemActionData> {
  override mushOnly = true;
  override visibility: ActionVisibility = "private";

  constructor() {
    super("radio_piracy_item", { item: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.radioPiracy.inRoomCost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): RadioPiracyItemActionData[] {
    if (player.role !== "mush" || !hasSkill(player, "radio_piracy") || player.radioHackToday) return [];
    return withinReach(state, player).map((i) => ({ type: "radio_piracy_item", item: i.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: RadioPiracyItemActionData): string | null {
    if (state.preselection) return IN_PRESELECTION;
    if (player.role !== "mush") return "not_mush";
    if (!hasSkill(player, "radio_piracy")) return "no_skill";
    const item = withinReach(state, player).find((i) => i.id === target.item);
    if (!item) return "no_such_item";
    if (player.radioHackToday) return "daily_cap";
    return isWorking(item) ? null : BROKEN;
  }

  override apply(state: GameState, player: PlayerState, target: RadioPiracyItemActionData): void {
    const item = state.items.find((i) => i.id === target.item)!; // checked, so it exists and has an owner
    placeHack(state, player, item);
    logPrivate(state, player.id, "radioHacked", { target: iTrackieOwner(state, item)! });
  }
}
