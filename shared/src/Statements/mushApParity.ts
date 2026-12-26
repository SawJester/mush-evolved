import type { GameState, PlayerState } from "../types.ts";
import { Statement, type StatementLine } from "./statement.ts";

/** "The Mush have an even (or odd) amount of AP": the living ones' AP now, together (owner, 2026-12-26). */
export class MushApParityStatement extends Statement {
  override readonly id = "mush_ap_parity";

  override available(state: Readonly<GameState>): boolean {
    return state.players.some((p) => p.alive && p.role === "mush");
  }

  override make(state: GameState, _player: Readonly<PlayerState>, truthful: boolean): StatementLine {
    const ap = state.players.reduce((sum, p) => (p.alive && p.role === "mush" ? sum + p.ap : sum), 0);
    const even = ap % 2 === 0;
    return { key: even === truthful ? "statementMushApEven" : "statementMushApOdd", params: {} };
  }
}
