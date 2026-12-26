import type { GameState, MushDay } from "../types.ts";
import { DayStatement } from "./dayStatement.ts";

/** "X spores were used on day X": spent by a Mush on anything. */
export class SporesUsedStatement extends DayStatement {
  override readonly id = "spores_used";
  protected override readonly key = "statementSporesUsed";

  protected override count(day: Readonly<MushDay>): number {
    return day.used;
  }

  protected override spread(state: Readonly<GameState>): number {
    return state.config.fungalVision.falseSpread.spores;
  }
}
