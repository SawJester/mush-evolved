import { rollInt } from "../rng.ts";
import { hasImmunityTrait } from "../statuses.ts";
import type { GameState, PlayerState } from "../types.ts";
import { Statement, type StatementLine } from "./statement.ts";

/**
 * "A had a starting spore": one of the humans contaminated when the Mush were chosen (`GameState.startingSpores`). The
 * dead and the one asking can be named. A false one never names a player with the Immunity trait, who can't have had one.
 */
export class StartingSporeStatement extends Statement {
  override readonly id = "starting_spore";
  override readonly once = true;

  override available(state: Readonly<GameState>): boolean {
    return named(state, true).length > 0 && named(state, false).length > 0;
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const pool = named(state, truthful);
    return { key: "statementStartingSpore", params: { name: pool[rollInt(state, pool.length)]!.character } };
  }
}

/** Who had one, or who believably might have; nobody if it isn't on record. */
function named(state: Readonly<GameState>, had: boolean): PlayerState[] {
  const { startingSpores } = state;
  if (startingSpores === null) return [];
  return state.players.filter((p) => (had ? startingSpores.includes(p.id) : !startingSpores.includes(p.id) && !hasImmunityTrait(p)));
}
