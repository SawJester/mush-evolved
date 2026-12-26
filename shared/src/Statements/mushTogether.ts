import { finishedMushCycles } from "../mushLedger.ts";
import type { GameState, PlayerState } from "../types.ts";
import { falseNumber, Statement, type StatementLine } from "./statement.ts";

/** "X cycles ended with 2 or more Mush in the same room on the ship": this whole game, a cycle once however many rooms had some. */
export class MushTogetherStatement extends Statement {
  override readonly id = "mush_together";

  override available(state: Readonly<GameState>): boolean {
    return state.mushTogether !== null && finishedMushCycles(state).length > 0;
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const real = state.mushTogether!;
    const count = truthful ? real : falseNumber(state, real, state.config.fungalVision.falseSpread.cycles, finishedMushCycles(state).length);
    return { key: "statementMushTogether", params: { count } };
  }
}
