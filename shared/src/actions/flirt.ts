import { Action, peopleHere, type ActionVisibility, isString } from "./action.ts";
import { bondedBothWays } from "./bond.ts";
import { sameFamily } from "../characters.ts";
import { logPrivate } from "../log.ts";
import type { GameState, PlayerState } from "../types.ts";

export type FlirtActionData = { type: "flirt"; target: string };

/**
 * Flirt (owner, 2026-12-16): one step up from a bond. Free, timed like any action, one way, once per pair. Offered only
 * with someone you are bonded with both ways (hidden otherwise, and hidden for an Antisocial actor, who can't bond
 * anyway) and never with a relative (`sameFamily`; owner, 2026-12-24, as in eMush). A flirt both ways unlocks Do the thing. Private: the actor and the target each get a line.
 */
export class FlirtAction extends Action<FlirtActionData> {
  override visibility: ActionVisibility = "private";

  constructor() {
    super("flirt", { target: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.flirt.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): FlirtActionData[] {
    return peopleHere(state, player).map((other) => ({ type: "flirt", target: other.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: FlirtActionData): string | null {
    if (player.modifiers.includes("antisocial")) return "antisocial";
    const other = peopleHere(state, player).find((o) => o.id === target.target);
    if (!other) return "cant_see";
    if (sameFamily(player.character, other.character)) return "same_family";
    if (!bondedBothWays(state, player.id, target.target)) return "not_bonded";
    if (state.flirts[player.id]?.includes(target.target)) return "already_flirted";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: FlirtActionData): void {
    (state.flirts[player.id] ??= []).push(target.target);
    const other = state.players.find((o) => o.id === target.target)!;
    logPrivate(state, player.id, "flirted", { name: other.character });
    logPrivate(state, other.id, "flirtedWithYou", { name: player.character });
  }
}
