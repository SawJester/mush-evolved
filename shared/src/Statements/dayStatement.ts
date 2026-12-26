import { finishedMushDays } from "../mushLedger.ts";
import { rollWeighted } from "../rng.ts";
import type { GameState, MushDay, PlayerState } from "../types.ts";
import { falseNumber, Statement, type StatementLine } from "./statement.ts";

/**
 * A statement about one finished day ("... on day X"). The day is random, weighted towards recent ones (owner,
 * 2026-12-26): the oldest recorded day has weight 1, the next 2, and so on up to yesterday.
 */
export abstract class DayStatement extends Statement {
  protected abstract readonly key: string;
  /** The real number for a day. */
  protected abstract count(day: Readonly<MushDay>): number;
  /** How far a wrong number may be from the real one. */
  protected abstract spread(state: Readonly<GameState>): number;
  /** The most a day normally allows; none by default. */
  protected limit(_state: Readonly<GameState>): number {
    return Number.POSITIVE_INFINITY;
  }

  override available(state: Readonly<GameState>): boolean {
    return finishedMushDays(state).length > 0;
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const days = finishedMushDays(state);
    const day = days[rollWeighted(state, days.map((_, i) => i + 1))]!;
    const real = this.count(day);
    const count = truthful ? real : falseNumber(state, real, this.spread(state), this.limit(state));
    return { key: this.key, params: { count, day: day.day } };
  }
}
