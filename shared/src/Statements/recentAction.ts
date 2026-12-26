import type { GameState, LogParams, PlayerState } from "../types.ts";
import { MUSH_ACTIONS, pickAction } from "./mushActions.ts";
import { Statement, type StatementLine } from "./statement.ts";

/** "The most recent Mush action was A": today's included. */
export class RecentActionStatement extends Statement {
  override readonly id = "recent_action";

  override available(state: Readonly<GameState>): boolean {
    return state.mushActions.last !== null;
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean, other?: LogParams): StatementLine | null {
    const { last } = state.mushActions;
    const pool = truthful ? [last!] : MUSH_ACTIONS.filter((a) => a !== last);
    const action = pickAction(state, pool.filter((a) => a !== other?.action));
    return action === null ? null : { key: "statementRecentAction", params: { action } };
  }
}
