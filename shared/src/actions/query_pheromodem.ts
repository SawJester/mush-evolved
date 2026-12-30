import { Action, AT_CAPACITY, isString, type ActionCost, type ActionVisibility } from "./action.ts";
import { canReachItem, isWorking } from "../items.ts";
import { PHEROMODEM_ITEM } from "../itemIds.ts";
import { neronAnnounce } from "../chat.ts";
import { logPublic } from "../log.ts";
import { recordStat } from "../stats.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

export type QueryPheromodemActionData = { type: "query_pheromodem"; item: string };

/**
 * Query the Pheromodem (#518, owner, 2026-11-28): with a working one you can reach (carried or on your room's floor),
 * anywhere, any living player spends `queryPheromodem.cost.ap` AP to have NERON tell the whole ship whether any living
 * player is Mush (#957, owner, 2026-12-29), never how many or who. Once a day for the whole ship
 * (`GameState.pheromodemUsedToday`, cleared at day start); once used it is shown disabled to everyone. The use itself is
 * a public line in the room, so the announcement names nobody, not even who asked.
 */
export class QueryPheromodemAction extends Action<QueryPheromodemActionData> {
  override visibility: ActionVisibility = "public";

  constructor() {
    super("query_pheromodem", { item: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): QueryPheromodemActionData[] {
    return pheromodemsFor(state, player).map((i) => ({ type: "query_pheromodem", item: i.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: QueryPheromodemActionData): string | null {
    if (!pheromodemsFor(state, player).some((i) => i.id === target.item)) return "cant_reach";
    return state.pheromodemUsedToday ? AT_CAPACITY : null;
  }

  override getCost(state: Readonly<GameState>): ActionCost {
    return { ap: state.config.queryPheromodem.cost.ap, mp: 0 };
  }

  override apply(state: GameState, player: PlayerState): void {
    state.pheromodemUsedToday = true;
    recordStat(state, player, "pheromodem_queries");
    logPublic(state, player.room, "pheromodemQueried", { name: player.character });
    const mushAlive = state.players.some((p) => p.alive && p.role === "mush");
    neronAnnounce(state, mushAlive ? "pheromodemYes" : "pheromodemNo");
  }
}

const pheromodemsFor = (state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] =>
  state.items.filter((i) => i.type === PHEROMODEM_ITEM && isWorking(i) && canReachItem(state, player, i));
