// The Optimist's jokes (skill id `optimistic`; owner, 2026-11-28). A Optimist tells one new joke
// a day (actions/tell_joke.ts); each player who hears a joke may retell it once (actions/retell_joke.ts) to someone who
// hasn't heard it, so a joke spreads along a chain. Every right to retell ends at the next day, so the day's jokes are
// dropped then (`newDay` in rules.ts). The joke's text is free text the server moderated before it reached the rules.

import { gainMorale, updateMaxValues } from "./adjustStats.ts";
import { logPrivate } from "./log.ts";
import { bodyOf } from "./mind.ts";
import { roll } from "./rng.ts";
import { recordStat } from "./stats.ts";
import type { GameState, PlayerId, PlayerState } from "./types.ts";

/** Longest joke, in characters and lines: the same as a chat message (moderation enforces it). */
export const MAX_JOKE_LENGTH = 300;
export const MAX_JOKE_LINES = 12;

/** A joke told today. Never sent: only its text reaches a listener, as a private log line, and a reteller's view. */
export interface Joke {
  /** `d<day>.<n>`: unique for the whole game, so a queued retell from yesterday never names a joke told today. */
  id: string;
  text: string;
  /** The mind (`PlayerState.mind`) of the Optimist who first told it, credited for every retell through a Transfer. */
  tellerMind: PlayerId;
  /** Everyone who has heard it, the Optimist who told it included. Nobody hears the same joke twice. */
  heard: PlayerId[];
  /** Who may still retell it: each listener once, until the day ends. */
  retellers: PlayerId[];
}

/** A joke you may retell, as your own view has it (`PlayerView.jokes`). */
export interface JokeView {
  id: string;
  text: string;
}

/** The jokes this player may still retell today. */
export function retellableJokes(state: Readonly<GameState>, player: Readonly<PlayerState>): readonly Joke[] {
  return state.jokes.filter((j) => j.retellers.includes(player.id));
}

/** A new joke's id: the day it was told and its place among the day's jokes. */
export function newJokeId(state: Readonly<GameState>): string {
  const day = Math.floor((state.cycle - 1) / state.config.cyclesPerDay) + 1;
  return `d${day}.${state.jokes.length}`;
}

/**
 * `listener` hears `joke` from `teller` (owner, 2026-11-28): the text reaches them as a private log line; their active
 * disorders are all calmed for `tellJoke.disorderPauseCycles` (2-4, one roll for all), then they gain
 * `tellJoke.morale` (1-3) morale, after the calm so it counts against the raised cap (as Comfort does). They may then
 * retell it once. The morale they actually gained is credited to the joke's first teller, whoever told it this time.
 * Mutates a state the caller already cloned.
 */
export function hearJoke(state: GameState, teller: Readonly<PlayerState>, listener: PlayerState, joke: Joke): void {
  joke.heard.push(listener.id);
  joke.retellers.push(listener.id);
  // Which joke this line tells goes to the server's storage, not on the line (#978).
  state.chatOutbox.texts.push({ kind: "heard", line: state.nextLogId, joke: joke.id });
  logPrivate(state, listener.id, "heardJoke", { name: teller.character, text: joke.text });
  const { disorderPauseCycles, morale } = state.config.tellJoke;
  const active = listener.modifiers.filter((id) => state.config.diseases.allDisorders.includes(id) && (listener.calmedDisorders?.[id] ?? 0) <= 0);
  if (active.length > 0) {
    const cycles = roll(state, [disorderPauseCycles.min, disorderPauseCycles.max]);
    const calmed = (listener.calmedDisorders ??= {});
    for (const id of active) {
      calmed[id] = cycles;
      logPrivate(state, listener.id, "disorderCalmedJoke", { status: id });
    }
    updateMaxValues(state, listener);
  }
  recordJokeStat(state, joke, "skill_optimistic_morale_generated", gainMorale(state, listener, roll(state, [morale.min, morale.max])));
}

/** Records a stat for whoever first told `joke`, in the body they play now, dead or alive. */
export function recordJokeStat(state: GameState, joke: Readonly<Joke>, stat: "jokes_retold" | "skill_optimistic_morale_generated", n = 1): void {
  const teller = state.players.find((p) => p.id === bodyOf(state, joke.tellerMind));
  if (teller) recordStat(state, teller, stat, n);
}
