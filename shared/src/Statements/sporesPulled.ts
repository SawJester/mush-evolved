import type { GameState, MushDay } from "../types.ts";
import { DayStatement } from "./dayStatement.ts";

/** "X spores were pulled on day X": extracted or drawn from a Fairy Ring. */
export class SporesPulledStatement extends DayStatement {
  override readonly id = "spores_pulled";
  protected override readonly key = "statementSporesPulled";

  protected override count(day: Readonly<MushDay>): number {
    return day.pulled;
  }

  protected override spread(state: Readonly<GameState>): number {
    return state.config.fungalVision.falseSpread.spores;
  }

  /** The base daily cap, which the crew knows. Today's real one would hint at Fairy Rings. */
  protected override limit(state: Readonly<GameState>): number {
    return state.config.spores.perDay;
  }
}
