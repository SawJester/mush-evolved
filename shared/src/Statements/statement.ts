import { type HasRng, rollInt } from "../rng.ts";
import type { GameState, LogParams, PlayerState } from "../types.ts";

/** A statement as the player reads it: a log key and its numbers. It never says whether it is true. */
export interface StatementLine {
  key: string;
  params: LogParams;
}

/**
 * One type of statement about the Mush, for Fungal Vision (actions/fungal_vision.ts; owner, 2026-12-26). To add one:
 * extend this, or `DayStatement` for one about a past day, add it to `STATEMENTS` (index.ts), and write its log line in
 * the locales.
 */
export abstract class Statement {
  /** Stored in `PlayerState.statementsUsed`, so permanent once shipped. */
  abstract readonly id: string;

  /** Whether a player sees this type at most once in a game, instead of again in a later round. */
  readonly once: boolean = false;

  /** Whether there is anything to state now. */
  available(_state: Readonly<GameState>): boolean {
    return true;
  }

  /**
   * Words the statement, with the real facts if `truthful` and believable wrong ones if not. Rolls the game's RNG.
   * `player` is the one asking.
   * `other` is what the use's other statement says, if already worded: this one must name another Mush action or skill
   * than it does, or return null if it can't.
   */
  abstract make(state: GameState, player: Readonly<PlayerState>, truthful: boolean, other?: LogParams): StatementLine | null;
}

/**
 * A wrong but believable number: within `spread` of the real one, never equal to it, never negative, and no higher than
 * `limit`, the most the game normally allows. If the real one is past the limit, or the limit is 0, the highest is one
 * more than the real one, so there is always a wrong number and a high one doesn't prove itself true.
 */
export function falseNumber(holder: HasRng, real: number, spread: number, limit = Number.POSITIVE_INFINITY): number {
  const max = real > limit || limit === 0 ? real + 1 : Math.min(limit, real + spread);
  const min = Math.max(0, real - spread);
  // Every whole number from min to max but the real one: roll one fewer, and step over it.
  const pick = min + rollInt(holder, max - min);
  return pick >= real ? pick + 1 : pick;
}
