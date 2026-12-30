import { Action, type ActionCost, isString } from "./action.ts";
import { gainMorale } from "../adjustStats.ts";
import { HOLO_TV_ITEM } from "../itemIds.ts";
import { canReachItem, isWorking } from "../items.ts";
import { logPrivate, logPublic } from "../log.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export type PublicProjectionActionData = { type: "public_projection"; item: string };

/**
 * Public projection (owner, 2026-11-29, eMushpedia "Télé holographique alien"): with a working Alien Holographic TV
 * you can reach (carried or on your room's floor), `holoTv.cost.ap` (2) AP. Every living person in the room, you
 * included, human or Mush, gains `holoTv.morale` (3) the first time they see that TV's show (`ItemState.watchedBy`);
 * anyone who has seen it gets the private `alreadySawShow` instead. No limit on uses. Public room line. The gain
 * keeps the usual `gainMorale` line: a room-wide one would tell who had already seen the show (owner, 2026-12-29, #867).
 */
export class PublicProjectionAction extends Action<PublicProjectionActionData> {
  constructor() {
    super("public_projection", { item: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): PublicProjectionActionData[] {
    return tvsFor(state, player).map((tv) => ({ type: "public_projection", item: tv.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: PublicProjectionActionData): string | null {
    return tvsFor(state, player).some((tv) => tv.id === target.item) ? null : "cant_project";
  }

  override getCost(state: Readonly<GameState>): ActionCost {
    return { ap: state.config.holoTv.cost.ap, mp: 0 };
  }

  override apply(state: GameState, player: PlayerState, target: PublicProjectionActionData): void {
    const tv = state.items.find((i) => i.id === target.item)!;
    logPublic(state, player.room, "publicProjection", { name: player.character });
    const watchedBy = (tv.watchedBy ??= []);
    for (const viewer of state.players.filter((p) => p.alive && p.room === player.room)) {
      if (watchedBy.includes(viewer.id)) {
        logPrivate(state, viewer.id, "alreadySawShow");
        continue;
      }
      watchedBy.push(viewer.id);
      gainMorale(state, viewer, state.config.holoTv.morale);
    }
  }
}

const tvsFor = (state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] =>
  state.items.filter((i) => i.type === HOLO_TV_ITEM && isWorking(i) && canReachItem(state, player, i));
