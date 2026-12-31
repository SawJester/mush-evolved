// The public list of finished games (#155): what `GET /api/games` sends. The server writes an entry to D1 when a game
// ends (server/src/gameStore.ts), so a game that hasn't ended is never listed. Single-player games are never on it
// (#332 lists them to their own player). An entry never holds an account ID: `name` is the
// account's name now, looked up when the entry is read (#968).

import type { CharacterId } from "./characters.ts";
import type { RebelStatuses } from "./comms.ts";
import type { LobbyLanguage } from "./lobby.ts";
import type { CrewReveal, Ending, FinalTrackers, HumansLeft, PlayerId, PlayerView, Role, Winner } from "./types.ts";

/** Most games one page holds; also the default. */
export const MAX_GAMES_PAGE = 20;

/** Longest `before` cursor accepted: a time, a colon, and a room ID. */
export const MAX_GAMES_CURSOR_LENGTH = 100;

/** Whose account played a seat, as a finished game shows it (#968). */
export interface SeatName {
  /** The account's current name after moderation (`moderateName`). Null when nothing of it survives, for a bot, and with `deleted`. */
  name: string | null;
  /** The account no longer exists. */
  deleted?: true;
}

/** Each seat's name, by seat (the player, not the body). */
export type SeatNames = Readonly<Record<PlayerId, SeatName>>;

/** One seat of a finished game. Its name is never translated. */
export interface FinishedCrewMember extends SeatName {
  /** The seat (the player, not the body: a Transfer moves a player to another character). */
  seat: PlayerId;
  isBot: boolean;
  /** The character the player started in, and the one they ended in (they differ after a Transfer). */
  startCharacter: CharacterId;
  endCharacter: CharacterId;
  /** The role when the Mush were chosen (Mush: an alpha Mush), and at the end (Mush from human: a beta Mush). */
  startRole: Role;
  endRole: Role;
  alive: boolean;
  /** The player's final post-game commentary (#634), or null if none (always null in single player). */
  commentary: string | null;
  /** Post-game upvotes received (#634); 0 when none (always 0 in single player). */
  upvotes: number;
  /** Final glory score; null for a staff-retired ship or a game recorded before glory was stored. */
  glory: number | null;
}

export interface FinishedGame {
  /** The game room's ID; a replay will be found by it (#156). */
  id: string;
  /** The lobby it was launched from; null for a game launched without one (tests). */
  language: LobbyLanguage | null;
  /** When the ship launched and when the game ended, Unix ms. */
  startedAt: number;
  endedAt: number;
  /** Cycles played, from launch. */
  cycles: number;
  /** The ship's cycles per day; null for a game recorded before it was stored. */
  cyclesPerDay: number | null;
  /** Who won, or null when staff retired the ship (#353: no winner). */
  winner: Winner | null;
  ending: Ending;
  crew: FinishedCrewMember[];
  /** A single-player game (only `GET /api/games/<id>` can return one; the list never does). Its replay page leads back to the lobby, not the list. */
  singlePlayer: boolean;
  /**
   * Staff disqualified the whole game (#663). Only ever about the whole game: when just some of its players are
   * disqualified this stays false, and nothing public says so.
   */
  disqualified: boolean;
}

/** A stat map as stored: stat id -> count. Read tolerantly (any string key), so new or renamed stat ids never fail. */
export type StoredStats = Record<string, number>;

/**
 * `GET /api/games/<id>/stats` (#568): the finished game's ship-wide stats and each seat's stats, by seat. Null where
 * nothing was recorded (a staff-retired ship, or a game recorded before stats were kept), unlike a recorded map with
 * no stats in it, which is `{}`.
 */
export interface FinishedGameStats {
  shipStats: StoredStats | null;
  crew: Record<PlayerId, StoredStats | null>;
}

/** One seat's post-game standing on the finished game's page: its final commentary and the upvotes it received. */
export interface FinishedPostGame {
  commentary: string | null;
  upvotes: number;
}

/**
 * `GET /api/games/<id>/end` (#792): what the ended post-game page shows every player, for the finished game's page at
 * `/games/<id>`. Built from the replay's last frame (the game's ended state), never from one seat's view, and holds
 * only what the end screen reveals to everyone: the crew reveal, the ship's stats, the final trackers and the comms
 * tracker's rebel bases. A staff-retired ship has none (its end screen shows no crew).
 */
export interface FinishedGameEnd {
  winner: Winner;
  ending: Exclude<Ending, "retired">;
  /** The last cycle (`GameState.cycle`) and the ship's cycles per day. */
  cycle: number;
  cyclesPerDay: number;
  /** Every seat, in seat order, as `PlayerView.crew` reveals it once the game has ended. */
  crew: CrewReveal[];
  shipStats: NonNullable<PlayerView["shipStats"]>;
  finalTrackers: FinalTrackers;
  /** The comms tracker's rebel bases (`PlayerView.comms.rebels`). */
  rebels: RebelStatuses;
  /** The count of living humans over the game (`PlayerView.humansLeft`, #912); null for a game from before it was kept. */
  humansLeft: HumansLeft | null;
  /**
   * Commentary and upvotes received, by body (`CrewReveal.id`) as the live post-game entries are: people only, never
   * a bot. Null in single player, which has no post-game.
   */
  postGame: Record<PlayerId, FinishedPostGame> | null;
  singlePlayer: boolean;
}

/**
 * `GET /api/games?before=<cursor>&limit=<n>`: finished multiplayer games, newest first. `next` is the cursor of the
 * page after this one (older games), or null when this is the last. A cursor marks a place in the list, so games
 * that end meanwhile don't shift the pages after it.
 */
export interface FinishedGamesResponse {
  games: FinishedGame[];
  next: string | null;
}

/** The names a finished game's viewers show, by seat, from its crew (`GET /api/games/<id>`). */
export function seatNamesOf(crew: readonly FinishedCrewMember[]): SeatNames {
  return Object.fromEntries(crew.map(({ seat, name, deleted }) => [seat, { name, ...(deleted && { deleted }) }]));
}

/**
 * `crew` (an ended game's reveal, keyed by body) with each player's name from `names`, by the seat playing the body.
 * A seat not in `names` gets no name at all, not a hidden one: the replay's names may still be loading.
 */
export function withCrewNames(crew: readonly CrewReveal[], bodies: readonly { id: PlayerId; mind: PlayerId }[], names: SeatNames): CrewReveal[] {
  const seatOf = new Map(bodies.map((b) => [b.id, b.mind]));
  return crew.map(({ name: _recorded, ...member }) => {
    const seat = seatOf.get(member.id);
    const known = seat === undefined ? undefined : names[seat];
    return { ...member, ...known };
  });
}

/** A seat's name, or a hidden one when it isn't known. */
export function seatNameOf(names: SeatNames, seat: PlayerId | undefined): SeatName {
  return (seat !== undefined && names[seat]) || { name: null };
}

/** What the list shows for a role: Mush from the start, converted during the game, or human at the end. */
export type CrewRoleLabel = "alpha_mush" | "beta_mush" | "human";

/** By the role at the end, like the end screen; a Mush is alpha if they were Mush when the Mush were chosen. */
export function crewRoleLabel(member: Pick<FinishedCrewMember, "startRole" | "endRole">): CrewRoleLabel {
  if (member.endRole === "human") return "human";
  return member.startRole === "mush" ? "alpha_mush" : "beta_mush";
}
