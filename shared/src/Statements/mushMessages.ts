import { dayOf } from "../helpers.ts";
import { finishedMushCycles } from "../mushLedger.ts";
import { rollWeighted } from "../rng.ts";
import type { GameState, PlayerState } from "../types.ts";
import { falseNumber, Statement, type StatementLine } from "./statement.ts";

/**
 * "X messages were sent in Mush chat during day X, cycle X": by players, not the game's own lines there. Any finished
 * cycle since the Mush were chosen, today's included and silent ones too (owner, 2026-12-26), weighted towards recent
 * ones as the days are (`DayStatement`).
 */
export class MushMessagesStatement extends Statement {
  override readonly id = "mush_messages";

  override available(state: Readonly<GameState>): boolean {
    return finishedMushCycles(state).length > 0;
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const cycles = finishedMushCycles(state);
    const { cycle, sent } = cycles[rollWeighted(state, cycles.map((_, i) => i + 1))]!;
    const count = truthful ? sent : falseNumber(state, sent, state.config.fungalVision.falseSpread.messages);
    const at = dayOf({ cycle, config: state.config });
    return { key: "statementMushMessages", params: { count, day: at.day, cycle: at.cycleOfDay } };
  }
}
