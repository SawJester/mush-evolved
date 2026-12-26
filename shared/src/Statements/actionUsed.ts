import type { GameState, LogParams, PlayerState } from "../types.ts";
import { anyActionDay, pickDayAction } from "./mushActions.ts";
import { Statement, type StatementLine } from "./statement.ts";

/** "A was used on day X": on a finished day. */
export class ActionUsedStatement extends Statement {
  override readonly id = "action_used";

  override available(state: Readonly<GameState>): boolean {
    return anyActionDay(state);
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean, other?: LogParams): StatementLine | null {
    const params = pickDayAction(state, truthful, other?.action);
    return params && { key: "statementActionUsed", params };
  }
}
