import type { GameState, MushDay } from "../types.ts";
import { DayStatement } from "./dayStatement.ts";

/** "X AP was spent on Mush actions on day X": paid for actions only a Mush can do (`Action.mushOnly`). */
export class MushApSpentStatement extends DayStatement {
  override readonly id = "mush_ap_spent";
  protected override readonly key = "statementMushApSpent";

  protected override count(day: Readonly<MushDay>): number {
    return day.ap;
  }

  protected override spread(state: Readonly<GameState>): number {
    return state.config.fungalVision.falseSpread.ap;
  }
}
