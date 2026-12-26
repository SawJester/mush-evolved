import type { GameState, MushDay } from "../types.ts";
import { DayStatement } from "./dayStatement.ts";

/** "X humans ended a cycle in the same room as a Mush on day X": each human once, however often that day (owner, 2026-12-26). */
export class HumansMetStatement extends DayStatement {
  override readonly id = "humans_met";
  protected override readonly key = "statementHumansMet";

  protected override count(day: Readonly<MushDay>): number {
    return day.met.length;
  }

  protected override spread(state: Readonly<GameState>): number {
    return state.config.fungalVision.falseSpread.humans;
  }

  /** Everyone but one: at least one of them was a Mush. */
  protected override limit(state: Readonly<GameState>): number {
    return state.players.length - 1;
  }
}
