import type { GameState, PlayerState } from "../types.ts";
import { falseNumber, Statement, type StatementLine } from "./statement.ts";

/** "X Mush are alive." */
export class MushAliveStatement extends Statement {
  override readonly id = "mush_alive";

  override make(state: GameState, player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const living = state.players.filter((p) => p.alive);
    const real = living.filter((p) => p.role === "mush").length;
    // A human knows they aren't one, so "everyone is" would give itself away.
    const most = living.filter((p) => p.role === "mush" || p.id !== player.id).length;
    const count = truthful ? real : falseNumber(state, real, state.config.fungalVision.falseSpread.mush, most);
    return { key: "statementMushAlive", params: { count } };
  }
}
