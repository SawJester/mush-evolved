import { Action, peopleHere, isString, type ActionTag } from "./action.ts";
import { hearJoke, recordJokeStat, retellableJokes } from "../jokes.ts";
import { logPublic } from "../log.ts";
import type { GameState, PlayerState } from "../types.ts";

export type RetellJokeActionData = { type: "retell_joke"; target: string; joke: string };

/**
 * Retell a joke you heard today (owner, 2026-11-28): `tellJoke.retellCost.ap` (1) AP, once per joke you heard, to a
 * living roommate who hasn't heard that joke. They get what any listener gets (jokes.ts `hearJoke`), including one
 * retell of their own, so a joke spreads along a chain. The right ends at the next day. Public room line, like Tell
 * joke; the text reaches only the listener.
 *
 * Only roommates who haven't heard it are offered, so the offer tells the reteller who has heard this joke already
 * (accepted: the rule is defined by who has heard it).
 */
export class RetellJokeAction extends Action<RetellJokeActionData> {
  override tags: readonly ActionTag[] = ["talking"];
  constructor() {
    super("retell_joke", { target: isString, joke: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.tellJoke.retellCost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): RetellJokeActionData[] {
    const jokes = retellableJokes(state, player);
    if (jokes.length === 0) return [];
    const here = peopleHere(state, player);
    return jokes.flatMap((j) => here.filter((o) => !j.heard.includes(o.id)).map((o): RetellJokeActionData => ({ type: "retell_joke", target: o.id, joke: j.id })));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, action: RetellJokeActionData): string | null {
    const joke = retellableJokes(state, player).find((j) => j.id === action.joke);
    if (!joke) return "no_joke";
    if (!peopleHere(state, player).some((o) => o.id === action.target)) return "cant_see";
    return joke.heard.includes(action.target) ? "heard_joke" : null;
  }

  override apply(state: GameState, player: PlayerState, action: RetellJokeActionData): void {
    const joke = state.jokes.find((j) => j.id === action.joke)!; // checked, so it exists
    const listener = state.players.find((o) => o.id === action.target)!;
    joke.retellers = joke.retellers.filter((id) => id !== player.id);
    recordJokeStat(state, joke, "jokes_retold"); // the first teller's, not the reteller's
    logPublic(state, player.room, "retoldJoke", { name: player.character, target: listener.character });
    hearJoke(state, player, listener, joke);
  }
}
