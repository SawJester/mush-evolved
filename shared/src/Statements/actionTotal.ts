import type { GameState, LogParams, PlayerState } from "../types.ts";
import { MUSH_ACTIONS, pickAction } from "./mushActions.ts";
import { falseNumber, Statement, type StatementLine } from "./statement.ts";

/** "A has been used X times on the ship": this whole game, 0 included. */
export class ActionTotalStatement extends Statement {
  override readonly id = "action_total";

  /** Not in a game that was under way before the totals were kept. */
  override available(state: Readonly<GameState>): boolean {
    return state.mushActions.totals !== null;
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean, other?: LogParams): StatementLine | null {
    const action = pickAction(state, MUSH_ACTIONS.filter((a) => a !== other?.action));
    if (action === null) return null;
    const real = state.mushActions.totals![action] ?? 0;
    const count = truthful ? real : falseNumber(state, real, state.config.fungalVision.falseSpread.uses);
    return { key: "statementActionTotal", params: { action, count } };
  }
}
