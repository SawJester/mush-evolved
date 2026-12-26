import type { GameState, PlayerState } from "../types.ts";
import { falseNumber, Statement, type StatementLine } from "./statement.ts";

/** "X spores are currently held by the Mush": by the living ones, together. */
export class SporesHeldStatement extends Statement {
  override readonly id = "spores_held";

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const mush = state.players.filter((p) => p.alive && p.role === "mush");
    const real = mush.reduce((sum, p) => sum + p.spores, 0);
    const { falseSpread } = state.config.fungalVision;
    const count = truthful ? real : falseNumber(state, real, falseSpread.spores, state.config.spores.max * mush.length);
    return { key: "statementSporesHeld", params: { count } };
  }
}
