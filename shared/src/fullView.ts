// The full-state view for replays (#334, docs/rules/rules-design.md "Replay history and storage"): everything in the
// game (roles, every room, hidden stats, every channel), and each seat's own view rebuilt from it with `perspective`.
// It shows all hidden information, so it may only leave the server for a game that has ended, through the replay
// route (#337). Nothing sends one yet.
//
// Its shape is the game state without the RNG (owner, 2026-11-01): `perspective` runs `viewFor` on it, so a seat's
// view of a replay is the view the seat had. The RNG is left out because no view may depend on it.

import type { CharacterId } from "./characters.ts";
import { clone } from "./helpers.ts";
import { songAt } from "./jukebox.ts";
import { bodyOf } from "./mind.ts";
import { blankPlayerNames } from "./replayNames.ts";
import { seatViewFor } from "./rules.ts";
import type { TheListState } from "./theList.ts";
import type { DeepReadonly, GameConfig, GameCore, GameState, PlayerId, Role, SeatView } from "./types.ts";
import { HistoryError } from "./viewHistory.ts";

/** A seat as it was when the Mush were chosen: Mush then means an alpha Mush, Mush later a beta Mush. */
export interface SeatStart {
  role: Role;
  character: CharacterId;
}

/** Every seat's start, by seat (the player, not the body: a Transfer moves a player to another character). */
export type SeatStarts = Record<PlayerId, SeatStart>;

/** The game as a replay shows it. */
export interface FullView extends GameCore {
  /** The game's whole resolved config as it was at this step, not just its overrides. */
  readonly config: DeepReadonly<GameConfig>;
  /** Each seat's role and character when the Mush were chosen; null before they are (pre-selection). */
  starts: SeatStarts | null;
  /** THE List's public part, for the tabulator's shown size (theList.ts `shownListSize`): not its stream or starting bodies. Absent in frames recorded before 2026-12-16. */
  theList?: Pick<TheListState, "selectedAt" | "printed">;
  /** Whose song the jukebox plays this cycle (jukebox.ts `songAt`), in place of the seed, which would tell every song to come. Absent with nobody alive, and in frames recorded before 2026-12-25. */
  jukeboxSong?: PlayerId;
}

/** Each seat's role and character now, by seat. The server keeps this from the moment the Mush are chosen. */
export function seatStarts(state: Readonly<GameState>): SeatStarts {
  return Object.fromEntries(state.players.map((p) => [p.mind, { role: p.role, character: p.character }]));
}

/**
 * The full view of `state`: mutable fields are copied while `config` is shared by reference (never mutated).
 * `starts` is what the server noted when the Mush were chosen (`seatStarts`); the state doesn't keep it.
 * Every player's `name` is blank (#968): a replay holds no account names, and its viewer looks them up by seat.
 */
export function fullViewFor(state: Readonly<GameState>, starts: Readonly<SeatStarts> | null): FullView {
  // The outbox only carries copies of pages already in the history, on their way to storage. The NPCs' queue lists
  // names not yet given (npcs.ts). The lost analysis's stream and rows are server-only until printed (#394). THE List keeps only when the Mush were chosen and whether it was printed. The
  // graft hybrids (#438) are server-only until grafted, when they join `fruits`. The key moments (#913) go in the replay's index.
  const { config, rng: _rng, npcs: _npcs, lostAnalysis: _lostAnalysis, theList: list, merchantRng: _merchantRng, jukeboxSeed: _jukeboxSeed, hybrids: _hybrids, keyMoments: _keyMoments, chatOutbox: _outbox, ...rest } = state;
  const theList = { selectedAt: list.selectedAt, printed: list.printed };
  const jukeboxSong = songAt(state)?.id;
  const copied = clone({ ...rest, starts, theList, ...(jukeboxSong !== undefined && { jukeboxSong }) });
  return { ...copied, players: blankPlayerNames(copied.players), config } as FullView;
}

/**
 * `full` as a game state for a view function (`viewFor`, `readableFrom`): a shallow copy without `starts`, whose `rng`
 * throws when read (after calling `onRngRead`), since no view may depend on the RNG the full view leaves out.
 * It is not enumerable, so a view may still copy the state (`{ ...state, players }`): the copy has no `rng`.
 */
export function stateOfFull(full: Readonly<FullView>, onRngRead?: () => void): GameState {
  const { starts: _starts, ...rest } = full;
  const state = { ...rest } as GameState;
  Object.defineProperty(state, "rng", {
    enumerable: false,
    get: () => {
      onRngRead?.();
      throw new Error("A view read the RNG, which the full view leaves out");
    },
  });
  return state;
}

/**
 * What `seat` (the mind, across a Transfer) saw: equal to `viewFor` on the body `seat` played in `full`, plus each log
 * line's id (`SeatView`) and minus the account names in an ended game's crew (#968). Give it a frame through
 * `readFrame` (viewHistory.ts, #384), which brings a frame recorded by an older build to this one's shape. Throws `HistoryError` when `viewFor` still can't read it.
 */
export function perspective(full: Readonly<FullView>, seat: PlayerId): SeatView {
  let rngRead = false;
  const state = stateOfFull(full, () => (rngRead = true));
  const by = Array.isArray(state.players) ? bodyOf(state, seat) : undefined;
  if (!by && Array.isArray(state.players)) throw new Error(`Unknown player ${seat}`);
  try {
    return seatViewFor(state, by ?? seat);
  } catch (e) {
    if (rngRead) throw e;
    throw new HistoryError(`Full view cannot be read by current rules: ${e instanceof Error ? e.message : String(e)}`);
  }
}
