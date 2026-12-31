import { Action, AT_CAPACITY, peopleHere, isString, type ActionTag } from "./action.ts";
import { hearJoke, MAX_JOKE_LENGTH, newJokeId, type Joke } from "../jokes.ts";
import { logPublic } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type TellJokeActionData = { type: "tell_joke"; target: string; text: string };

/**
 * The Optimist's Tell joke (skill id `optimistic`; owner, 2026-11-28): `tellJoke.cost.ap` (2) AP, once a day
 * (`PlayerState.jokeToldToday`, cleared at day start; shown disabled once used), to a living roommate, human or Mush. The Optimist writes the
 * joke; its text reaches only the listener, as a private log line (jokes.ts `hearJoke`, which also gives the morale and
 * the calm). The room sees that a joke was told, not what it was.
 *
 * `text` is free text: the server moderates it before the action is queued (server/src/socialModeration.ts
 * `moderateActionText`), so the rules only cap its length. A candidate carries an empty text; the client asks for it.
 */
export class TellJokeAction extends Action<TellJokeActionData> {
  override tags: readonly ActionTag[] = ["talking"];
  constructor() {
    super("tell_joke", { target: isString, text: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.tellJoke.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): TellJokeActionData[] {
    if (!hasSkill(player, "optimistic")) return [];
    return peopleHere(state, player).map((o) => ({ type: "tell_joke", target: o.id, text: "" }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, action: TellJokeActionData): string | null {
    if (!hasSkill(player, "optimistic")) return "no_skill";
    if (action.text.length > MAX_JOKE_LENGTH) return "joke_invalid";
    if (!peopleHere(state, player).some((o) => o.id === action.target)) return "cant_see";
    return player.jokeToldToday ? AT_CAPACITY : null;
  }

  override apply(state: GameState, player: PlayerState, action: TellJokeActionData): void {
    const listener = state.players.find((o) => o.id === action.target)!; // checked, so it exists
    player.jokeToldToday = true;
    recordStat(state, player, "jokes_told");
    const joke: Joke = { id: newJokeId(state), text: action.text, tellerMind: player.mind, heard: [player.id], retellers: [] };
    state.jokes.push(joke);
    state.chatOutbox.texts.push({ kind: "joke", id: joke.id, writer: player.mind, cycle: state.cycle }); // for reports (#978)
    logPublic(state, player.room, "toldJoke", { name: player.character, target: listener.character });
    hearJoke(state, player, listener, joke);
  }
}
