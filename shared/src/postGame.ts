// ---- Post-game commentary and upvotes (#630) --------------------------------
// Multiplayer only: dead players (while playing) and everyone (once ended) may leave one final commentary and up to 4
// upvotes. Not game state: while the room runs, the server keeps each seat's submission in its own storage (like notes,
// notes.ts), outside the snapshot, the input log, replays and `viewFor`, and sends the combined standing only to dead
// seats while playing and to every seat once ended. Once the game is listed they are also kept for good in D1 (#634,
// `gameStore.ts`) and shown to anyone on the finished game's page: each player's commentary and upvote count, never who
// upvoted whom. Single player keeps none. Keyed by seat (the mind), so commentary and upvotes follow a Transfer. Upvote counts
// stay hidden until the game has ended (owner, 2026-12-06): counted by mind while it runs, they would move between
// bodies on a Transfer and reveal it to the dead.

import type { CharacterId } from "./characters.ts";
import { MAX_CHAT_LINES } from "./chat.ts";
import { bodyOf } from "./mind.ts";
import type { GameState, PlayerId } from "./types.ts";

/** The most characters (UTF-16 code units) in a post-game commentary. */
export const MAX_POST_GAME_COMMENTARY_LENGTH = 500;
/** The most lines in a post-game commentary (as chat). */
export const MAX_POST_GAME_COMMENTARY_LINES = MAX_CHAT_LINES;
/** The most players a seat may upvote in its post-game submission. */
export const MAX_POST_GAME_UPVOTES = 4;

/** Stored per seat (`postGame:<seat>` in room storage): commentary after moderation, and upvoted seats (minds). */
export interface PostGameSubmission {
  commentary: string | null;
  /** Upvoted seats (`PlayerState.mind`), unique, never the submitter's own. */
  upvotes: PlayerId[];
}

/** One player's post-game standing as sent over the wire. */
export interface PostGameEntry {
  /** The body's id (`PlayerState.id`), matching `OtherPlayerView.id` and `CrewReveal.id`; never `PlayerState.mind`. */
  id: PlayerId;
  character: CharacterId;
  commentary: string | null;
  /** Upvotes this player has received; null until the game has ended, so a Transfer never shows in the counts. */
  upvotesReceived: number | null;
}

/** The receiver's own post-game submission as sent over the wire (never to anyone else). */
export interface PostGameSubmissionView {
  commentary: string | null;
  /** The body ids (`PlayerState.id`) the receiver upvoted. */
  upvotes: PlayerId[];
}

/** What a `postGame` server message carries for one seat. */
export interface PostGameView {
  entries: PostGameEntry[];
  mine: PostGameSubmissionView | null;
}

/** Stored submission from storage of unknown age or shape, or null if unusable. */
export function cleanPostGameSubmission(raw: unknown): PostGameSubmission | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const commentary = typeof obj.commentary === "string" ? obj.commentary.slice(0, MAX_POST_GAME_COMMENTARY_LENGTH) : null;
  const rawUpvotes = Array.isArray(obj.upvotes) ? obj.upvotes : [];
  const upvotes = [...new Set(rawUpvotes.filter((u): u is string => typeof u === "string" && u.length > 0 && u.length <= 64))].slice(0, MAX_POST_GAME_UPVOTES);
  return { commentary, upvotes };
}

/**
 * Builds the `postGame` payload for `seat` (a mind). Uses body ids (`PlayerState.id`) on the wire so it never reveals
 * `PlayerState.mind` (a Transfer), while attributing every commentary and upvote to its mind (so a Transferred player
 * is shown as the character they ended as).
 */
export function postGameViewFor(
  game: Readonly<GameState>,
  seat: PlayerId,
  submissions: ReadonlyMap<PlayerId, PostGameSubmission>,
): PostGameView {
  const ended = game.phase === "ended";
  const counts = new Map<PlayerId, number>();
  for (const sub of submissions.values()) {
    for (const targetMind of sub.upvotes) counts.set(targetMind, (counts.get(targetMind) ?? 0) + 1);
  }
  const entries: PostGameEntry[] = game.players
    .filter((p) => !p.isBot && !p.unclaimed)
    .map((p) => ({
      id: p.id,
      character: p.character,
      commentary: submissions.get(p.mind)?.commentary ?? null,
      upvotesReceived: ended ? (counts.get(p.mind) ?? 0) : null,
    }));
  const own = submissions.get(seat);
  const mine: PostGameSubmissionView | null = own
    ? {
        commentary: own.commentary,
        upvotes: own.upvotes.flatMap((mind) => {
          const id = bodyOf(game, mind);
          return id !== undefined ? [id] : [];
        }),
      }
    : null;
  return { entries, mine };
}
