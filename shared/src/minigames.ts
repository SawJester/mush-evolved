// ---- Comms Officer minigames (#741, #742, #745; owner, 2026-12-19) -------------------------------------------------
// A player with Comms Officer access (`hasTitleAccess`: the holder, a hacker at the Com center, the freeHacking cheat)
// schedules a minigame at a working Com center terminal for the next ship day (0 AP, no Sol link needed). Anyone with
// Comms Officer access at the Com center sees a scheduled minigame (including its form contents, e.g. Hangman's word)
// and can cancel it before it starts; nobody else ever sees it. At cycle 1 of that day the scheduled minigame starts,
// counts as one use of its type, and posts a ship-wide system announcement in the Announcements channel (not a General
// Announcement). It runs until the end of the day's last cycle (`cyclesPerDay`), surviving the scheduler dying or
// losing the title. While running, any living, awake player carrying a working iTrackie gets a free action on it to
// open the minigame panel.

import type { CharacterId } from "./characters.ts";
import { pushChat } from "./chat.ts";
import { comTerminalsHere } from "./comms.ts";
import { isBrokenIn } from "./equipment.ts";
import { grantGlory } from "./glory.ts";
import { cloneState, dayOf, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { ITRACKIE_ITEM } from "./itemIds.ts";
import { isWorking, itemsIn } from "./items.ts";
import { INVISIBLE } from "./moderation.ts";
import { isMute } from "./modifiers.ts";
import { rollInt } from "./rng.ts";
import { isComatose } from "./statuses.ts";
import { hasTitleAccess } from "./titles.ts";
import { ANNOUNCEMENTS_CHANNEL, type DeepReadonly, type GameState, type PlayerId, type PlayerState } from "./types.ts";

/** Registry of minigame types. Permanent internal ids; player-facing names live in the locales. */
export const MINIGAME_TYPES = {
  ship_naming: { maxUses: 1, hasWord: false },
  hangman: { maxUses: null, hasWord: true },
} as const;

export type MinigameType = keyof typeof MINIGAME_TYPES;
export const MINIGAME_TYPE_IDS = Object.keys(MINIGAME_TYPES) as MinigameType[];

export const isMinigameType = (value: unknown): value is MinigameType =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(MINIGAME_TYPES, value);

/** Hangman word bounds (#745, owner 2026-12-19): 3 to 40 characters, letters and spaces only. */
export const MIN_HANGMAN_WORD_LENGTH = 3;
export const MAX_HANGMAN_WORD_LENGTH = 40;
/** Wrong letter guesses allowed before Hangman ends in a loss (#745). */
export const MAX_HANGMAN_WRONG = 7;

/** Ship naming bounds (#743, #744): up to 2 names during cycles 1..4; ranked 3/2/1 votes during cycles 5..8. */
export const MAX_SHIP_NAME_LENGTH = 40;
export const MAX_SHIP_NAME_SUBMISSIONS = 2;
export const SHIP_NAMING_SUBMISSION_LAST_CYCLE = 4;
export const SHIP_NAMING_VOTING_LAST_CYCLE = 8;

export const SHIP_NAMING_RANKS = [1, 2, 3] as const;
export type ShipNamingRank = (typeof SHIP_NAMING_RANKS)[number];
export const SHIP_NAMING_RANK_POINTS: Record<ShipNamingRank, number> = { 1: 3, 2: 2, 3: 1 };

/** A voter's ranked picks: rank 1 = 3 pts, rank 2 = 2 pts, rank 3 = 1 pt; each maps to a distinct entry id (#744). */
export interface ShipNamingPicks {
  1?: number;
  2?: number;
  3?: number;
}

/** One submitted ballot in a Ship naming minigame (#744). Public once submitted. */
export interface ShipNamingBallot {
  voter: PlayerId;
  picks: ShipNamingPicks;
}

/** Result of a finished Ship naming vote (#744). */
export type ShipNamingOutcome =
  | { kind: "won"; entryId: number; name: string; winner: CharacterId; points: number; gloryAwarded: boolean }
  | { kind: "no_votes" };

/** Canonical duplicate-detection key for a ship name: ignores case and surrounding spaces (#743 invariant 3). */
export function normalizeShipNameKey(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Normalizes and validates a Ship naming submission (single line, trimmed, 1..MAX_SHIP_NAME_LENGTH). */
export function validateShipName(raw: string): string | null {
  const cleaned = raw.normalize("NFC").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length > MAX_SHIP_NAME_LENGTH) return null;
  return cleaned;
}

/** One submitted name in a Ship naming minigame (#743). `by` stays server-side until voting ends (#744). */
export interface ShipNamingEntry {
  id: number;
  name: string;
  by: PlayerId;
}

/** State of a running Ship naming minigame (#743, #744). Server-only; projected per viewer by `shipNamingView`. */
export interface ShipNamingState {
  entries: ShipNamingEntry[];
  nextEntryId: number;
  ballots: ShipNamingBallot[];
  outcome: ShipNamingOutcome | null;
}

export const HANGMAN_LETTERS = [
  "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m",
  "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z",
] as const;

const HANGMAN_WORD_RE = /^[\p{L} ]+$/u;
const HANGMAN_ASCII_WORD_RE = /^[a-z ]+$/;

/** Folds accented letters to their base letter (é -> e, ñ -> n) and lowercases (#745 invariant 10). */
export function normalizeHangmanText(raw: string): string {
  return raw.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Normalizes a single Hangman letter guess to lowercase ASCII `a`–`z`, or null if invalid. */
export function normalizeHangmanLetter(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const folded = normalizeHangmanText(trimmed);
  return /^[a-z]$/.test(folded) ? folded : null;
}

/**
 * Normalizes and validates a Hangman word: collapses whitespace to single spaces, trims, checks length (3..40),
 * that every character is a Unicode letter or space, and that every letter folds to an ASCII `a`–`z` base letter.
 * Returns null when invalid.
 */
export function validateHangmanWord(raw: string): string | null {
  const cleaned = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  if (cleaned.length < MIN_HANGMAN_WORD_LENGTH || cleaned.length > MAX_HANGMAN_WORD_LENGTH) return null;
  if (!HANGMAN_WORD_RE.test(cleaned)) return null;
  if (!HANGMAN_ASCII_WORD_RE.test(normalizeHangmanText(cleaned))) return null;
  return cleaned;
}

/** Outcome of a finished Hangman game (#745). */
export type HangmanOutcome =
  | { kind: "won"; winner: CharacterId }
  | { kind: "solved_no_winner" }
  | { kind: "lost" };

/** State of a running Hangman minigame (#745). Server-only; projected per viewer by `hangmanView`. */
export interface HangmanState {
  /** Base letters (`a`–`z`) guessed so far, in order. */
  guessed: string[];
  /** Number of wrong letter guesses so far (`0..MAX_HANGMAN_WRONG`). */
  wrong: number;
  /** Seat that made the most recent letter guess (cannot make two in a row). */
  lastLetterGuesser?: PlayerId;
  /** Last cycle on which each seat made a whole-word guess (at most one per cycle). */
  wordGuessCycle: Record<PlayerId, number>;
  /** Seats that held the Comms Officer title at any point while this Hangman ran (cannot guess whole word or win). */
  officers: PlayerId[];
  /** Set once the game ends (completed or out of HP); stays visible for the rest of the day. */
  outcome: HangmanOutcome | null;
}

/** A minigame scheduled to start on `day`. Server-only except for Comms Officer access at the Com center. */
export interface ScheduledMinigame {
  type: MinigameType;
  /** Ship day it starts on (1-indexed, `dayOf(state).day + 1` when scheduled). */
  day: number;
  /** Seat that scheduled it (kept for Hangman's scheduler rule; never sent publicly). */
  by: PlayerId;
  /** Hangman's word (secret: only Comms Officer access at the Com center sees it). */
  word?: string;
}

/** The minigame running today. `by`, `word`, raw `hangman`, and `shipNaming.entries[].by` stay hidden from ordinary views. */
export interface RunningMinigame {
  type: MinigameType;
  day: number;
  by: PlayerId;
  word?: string;
  hangman?: HangmanState;
  shipNaming?: ShipNamingState;
}

export interface MinigameState {
  scheduled: ScheduledMinigame | null;
  running: RunningMinigame | null;
  /** How many times each type has started this game (counted when it starts, not when scheduled). */
  uses: Partial<Record<MinigameType, number>>;
}

/** One letter already guessed in Hangman, with whether it appeared in the word. */
export interface HangmanGuessedLetter {
  letter: string;
  hit: boolean;
}

/** Viewer-specific view of a running Hangman minigame (#745). */
export interface HangmanView {
  /** One entry per character of the word: `" "` for a space, `null` for an unrevealed letter, or the revealed character. */
  masked: (string | null)[];
  /** Letters guessed so far (base `a`–`z`), in order. */
  guessed: HangmanGuessedLetter[];
  /** Remaining health points (`maxHp - wrong`). */
  hp: number;
  maxHp: number;
  /** Set once the game ends (completed or out of HP). */
  outcome: HangmanOutcome | null;
  /** The full word: sent only once the game has ended, or to a viewer with Comms Officer access. */
  word?: string;
  /** Whether the viewer can guess a letter right now. */
  canGuessLetter: boolean;
  /** Whether the viewer can submit a whole-word guess right now. */
  canGuessWord: boolean;
  /** Whether the viewer is mute (cannot play Hangman). */
  mute: boolean;
  /** Whether the viewer made the most recent letter guess and must wait for someone else. */
  waitForOther: boolean;
  /** Whether the viewer already used their whole-word guess this cycle. */
  wordUsedThisCycle: boolean;
  /** Whether the viewer is the scheduler or held the Comms Officer title while it ran (letters only, cannot win). */
  officer: boolean;
}

/** One public ranked vote cast on a ship name entry (#744). */
export interface ShipNamingEntryVoteView {
  voter: CharacterId;
  rank: ShipNamingRank;
}

/** One submitted ship name as seen by a player (#743, #744): anonymous until voting ends, then reveals `by` and `points`. */
export interface ShipNamingEntryView {
  id: number;
  name: string;
  mine: boolean;
  /** Public votes cast on this entry during voting and after (#744). */
  votes: ShipNamingEntryVoteView[];
  /** Submitter's character: sent only once voting has ended (`phase === "ended"`). */
  by?: CharacterId;
  /** Total points earned: sent only once voting has ended (`phase === "ended"`). */
  points?: number;
}

/** Viewer-specific view of a running Ship naming minigame (#743, #744). */
export interface ShipNamingView {
  phase: "submitting" | "voting" | "ended";
  entries: ShipNamingEntryView[];
  submittedCount: number;
  maxSubmissions: number;
  canSubmit: boolean;
  canVote: boolean;
  myBallot: ShipNamingPicks;
  hasSubmittedBallot: boolean;
  outcome: ShipNamingOutcome | null;
  mute: boolean;
}

/** Public/viewer view of the currently running minigame. */
export interface RunningMinigameView {
  type: MinigameType;
  day: number;
  /** Cycles remaining in this minigame's day, including the current cycle (e.g. 8 at cycle 1, 1 at cycle 8). */
  cyclesLeft: number;
  hangman?: HangmanView;
  shipNaming?: ShipNamingView;
}

/** What every player's `PlayerView.minigame` carries. */
export interface PlayerMinigameView {
  running: RunningMinigameView | null;
  /** Whether the viewer can open the minigame panel now (alive, awake, in play, running, carrying a working iTrackie). */
  canOpen: boolean;
}

/** Scheduled minigame as shown in the Com center terminal to viewers with Comms Officer access. */
export interface ScheduledMinigameView {
  type: MinigameType;
  day: number;
  word?: string;
}

/** What `CommsTerminalView.minigame` carries for a viewer with Comms Officer access at the Com center. */
export interface CommsMinigameView {
  scheduled: ScheduledMinigameView | null;
  /** When Hangman is running today, its secret word (shown only with Comms Officer access at the Com center). */
  runningWord?: string;
  uses: Partial<Record<MinigameType, number>>;
  canSchedule: boolean;
  canCancel: boolean;
}

export function newMinigameState(): MinigameState {
  return { scheduled: null, running: null, uses: {} };
}

export function newHangmanState(officer: PlayerId | null): HangmanState {
  return {
    guessed: [],
    wrong: 0,
    wordGuessCycle: {},
    officers: officer !== null ? [officer] : [],
    outcome: null,
  };
}

export function newShipNamingState(): ShipNamingState {
  return { entries: [], nextEntryId: 1, ballots: [], outcome: null };
}

/** How many uses of `type` remain this game, or null if unlimited. */
export function minigameUsesLeft(state: DeepReadonly<Pick<GameState, "minigame">>, type: MinigameType): number | null {
  const max = MINIGAME_TYPES[type].maxUses;
  if (max === null) return null;
  return Math.max(0, max - (state.minigame.uses[type] ?? 0));
}

/** Whether `player` can schedule or cancel a minigame right now: alive, awake, in play, at a working Com center with Comms Officer access. */
export function canManageMinigame(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  if (state.phase !== "playing" || state.preselection || !player.alive || isComatose(player)) return false;
  if (!comTerminalsHere(state, player).some((e) => !isBrokenIn(state, player.room, e.id))) return false;
  return hasTitleAccess(state, player, "comms_officer");
}

/** Whether `player` can open the minigame panel now: alive, awake, in play, a minigame is running, and carrying a working iTrackie. */
export function canOpenMinigame(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  if (state.phase !== "playing" || state.preselection || !player.alive || isComatose(player)) return false;
  if (state.minigame.running === null) return false;
  return itemsIn(state, { kind: "player", id: player.id }).some((i) => i.type === ITRACKIE_ITEM && isWorking(i));
}

/** Whether `playerId` is ineligible to guess the whole word or win Hangman (scheduler or Comms Officer while running). */
export function isHangmanOfficer(state: Readonly<GameState>, running: Readonly<RunningMinigame>, playerId: PlayerId): boolean {
  if (running.by === playerId) return true;
  if (state.titles.comms_officer === playerId) return true;
  return running.hangman?.officers.includes(playerId) === true;
}

function hangmanWordSolved(word: string, guessed: readonly string[]): boolean {
  const norm = normalizeHangmanText(word);
  for (const ch of norm) {
    if (ch === " ") continue;
    if (!guessed.includes(ch)) return false;
  }
  return true;
}

function hangmanView(
  state: Readonly<GameState>,
  running: Readonly<RunningMinigame>,
  viewer?: Readonly<PlayerState>,
  options?: { allSeeing?: boolean },
): HangmanView | undefined {
  if (running.type !== "hangman" || running.word === undefined) return undefined;
  const hm = running.hangman ?? newHangmanState(null);
  const word = running.word;
  const norm = normalizeHangmanText(word);
  const revealAll = hm.outcome?.kind === "won";
  const masked: (string | null)[] = [];
  for (const ch of word) {
    if (ch === " ") {
      masked.push(" ");
    } else if (revealAll || hm.guessed.includes(normalizeHangmanText(ch))) {
      masked.push(ch);
    } else {
      masked.push(null);
    }
  }
  const guessed: HangmanGuessedLetter[] = hm.guessed.map((letter) => ({
    letter,
    hit: norm.includes(letter),
  }));
  const hp = Math.max(0, MAX_HANGMAN_WRONG - hm.wrong);
  const canSeeWord =
    options?.allSeeing === true ||
    hm.outcome !== null ||
    (viewer !== undefined && hasTitleAccess(state, viewer, "comms_officer"));
  const mute = viewer !== undefined && isMute(viewer);
  const officer = viewer !== undefined && isHangmanOfficer(state, running, viewer.id);
  const waitForOther = viewer !== undefined && hm.lastLetterGuesser === viewer.id;
  const wordUsedThisCycle = viewer !== undefined && hm.wordGuessCycle[viewer.id] === state.cycle;
  const canPlay = viewer !== undefined && hm.outcome === null && !mute && canOpenMinigame(state, viewer);
  return {
    masked,
    guessed,
    hp,
    maxHp: MAX_HANGMAN_WRONG,
    outcome: hm.outcome,
    ...(canSeeWord && { word }),
    canGuessLetter: canPlay && !waitForOther,
    canGuessWord: canPlay && !officer && !wordUsedThisCycle,
    mute,
    waitForOther,
    wordUsedThisCycle,
    officer,
  };
}

function shipNamingPoints(sn: Readonly<ShipNamingState>): Map<number, number> {
  const totals = new Map<number, number>(sn.entries.map((e) => [e.id, 0]));
  for (const ballot of sn.ballots) {
    for (const rank of SHIP_NAMING_RANKS) {
      const entryId = ballot.picks[rank];
      if (entryId !== undefined && totals.has(entryId)) {
        totals.set(entryId, totals.get(entryId)! + SHIP_NAMING_RANK_POINTS[rank]);
      }
    }
  }
  return totals;
}

function shipNamingView(
  state: Readonly<GameState>,
  running: Readonly<RunningMinigame>,
  viewer?: Readonly<PlayerState>,
  options?: { allSeeing?: boolean },
): ShipNamingView | undefined {
  if (running.type !== "ship_naming") return undefined;
  const sn = running.shipNaming ?? newShipNamingState();
  const cycleOfDay = dayOf(state).cycleOfDay;
  const phase: ShipNamingView["phase"] =
    sn.outcome !== null
      ? "ended"
      : cycleOfDay <= SHIP_NAMING_SUBMISSION_LAST_CYCLE
        ? "submitting"
        : "voting";
  const charById = new Map(state.players.map((p) => [p.id, p.character]));
  const votesByEntry = new Map<number, ShipNamingEntryVoteView[]>(sn.entries.map((e) => [e.id, []]));
  for (const ballot of sn.ballots) {
    const voter = charById.get(ballot.voter);
    if (!voter) continue;
    for (const rank of SHIP_NAMING_RANKS) {
      const entryId = ballot.picks[rank];
      if (entryId !== undefined) votesByEntry.get(entryId)?.push({ voter, rank });
    }
  }
  const totals = phase === "ended" ? shipNamingPoints(sn) : null;
  const entries: ShipNamingEntryView[] = sn.entries.map((e) => {
    const by = phase === "ended" || options?.allSeeing === true ? charById.get(e.by) : undefined;
    const points = totals !== null ? (totals.get(e.id) ?? 0) : undefined;
    return {
      id: e.id,
      name: e.name,
      mine: viewer !== undefined && e.by === viewer.id,
      votes: votesByEntry.get(e.id) ?? [],
      ...(by !== undefined && { by }),
      ...(points !== undefined && { points }),
    };
  });
  const submittedCount = viewer !== undefined ? sn.entries.filter((e) => e.by === viewer.id).length : 0;
  const mute = viewer !== undefined && isMute(viewer);
  const open = viewer !== undefined && canOpenMinigame(state, viewer);
  const canSubmit = phase === "submitting" && !mute && submittedCount < MAX_SHIP_NAME_SUBMISSIONS && open;
  const canVote = phase === "voting" && !mute && sn.entries.length > 0 && open;
  const ownBallot = viewer !== undefined ? sn.ballots.find((b) => b.voter === viewer.id) : undefined;
  return {
    phase,
    entries,
    submittedCount,
    maxSubmissions: MAX_SHIP_NAME_SUBMISSIONS,
    canSubmit,
    canVote,
    myBallot: ownBallot ? { ...ownBallot.picks } : {},
    hasSubmittedBallot: ownBallot !== undefined,
    outcome: sn.outcome,
    mute,
  };
}

/** Public/viewer view of the currently running minigame, or null. */
export function runningMinigameView(
  state: Readonly<GameState>,
  viewer?: Readonly<PlayerState>,
  options?: { allSeeing?: boolean },
): RunningMinigameView | null {
  const running = state.minigame.running;
  if (!running) return null;
  const { cycleOfDay } = dayOf(state);
  const cyclesLeft = Math.max(1, state.config.cyclesPerDay - cycleOfDay + 1);
  const hangman = hangmanView(state, running, viewer, options);
  const shipNaming = shipNamingView(state, running, viewer, options);
  return {
    type: running.type,
    day: running.day,
    cyclesLeft,
    ...(hangman !== undefined && { hangman }),
    ...(shipNaming !== undefined && { shipNaming }),
  };
}

/** What `viewFor` puts in `PlayerView.minigame`. */
export function playerMinigameView(state: Readonly<GameState>, viewer: Readonly<PlayerState>): PlayerMinigameView {
  return {
    running: runningMinigameView(state, viewer),
    canOpen: canOpenMinigame(state, viewer),
  };
}

/**
 * What `commsTerminalView` puts in `CommsTerminalView.minigame`: only for a viewer with Comms Officer access at the
 * Com center; undefined for everyone else so neither the scheduled minigame nor its form leaks.
 */
export function commsMinigameView(state: Readonly<GameState>, viewer: Readonly<PlayerState>): CommsMinigameView | undefined {
  if (!hasTitleAccess(state, viewer, "comms_officer")) return undefined;
  const { scheduled, running, uses } = state.minigame;
  const canManage = canManageMinigame(state, viewer);
  const runningWord = running?.type === "hangman" ? running.word : undefined;
  return {
    scheduled: scheduled ? { type: scheduled.type, day: scheduled.day, ...(scheduled.word !== undefined && { word: scheduled.word }) } : null,
    ...(runningWord !== undefined && { runningWord }),
    uses: { ...uses },
    canSchedule: canManage && scheduled === null,
    canCancel: canManage && scheduled !== null,
  };
}

/** Schedules `type` (with optional moderated `word`) for the next ship day. Free; no Sol link needed. */
export function scheduleMinigame(state: GameState, playerId: PlayerId, type: MinigameType, word?: string): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  if (!canManageMinigame(state, player)) return fail("minigame_forbidden");
  if (!isMinigameType(type)) return fail("minigame_invalid");
  if (state.minigame.scheduled !== null) return fail("minigame_already_scheduled");
  const left = minigameUsesLeft(state, type);
  if (left !== null && left <= 0) return fail("minigame_uses_exhausted");

  let cleanWord: string | undefined;
  if (MINIGAME_TYPES[type].hasWord) {
    const validated = validateHangmanWord(word ?? "");
    if (validated === null) return fail("minigame_word_invalid");
    cleanWord = validated;
  }

  const next = cloneState(state);
  next.minigame.scheduled = {
    type,
    day: dayOf(next).day + 1,
    by: player.id,
    ...(cleanWord !== undefined && { word: cleanWord }),
  };
  return { ok: true, state: next };
}

/** Cancels the currently scheduled minigame before it starts. */
export function cancelMinigame(state: GameState, playerId: PlayerId): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  if (!canManageMinigame(state, player)) return fail("minigame_forbidden");
  if (state.minigame.scheduled === null) return fail("minigame_none_scheduled");

  const next = cloneState(state);
  next.minigame.scheduled = null;
  return { ok: true, state: next };
}

function checkHangmanPlayable(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
  if (!canOpenMinigame(state, player)) return "minigame_cant_play";
  if (isMute(player)) return "cant_speak";
  const running = state.minigame.running;
  if (!running || running.type !== "hangman" || running.word === undefined) return "minigame_not_hangman";
  if (running.hangman?.outcome !== null && running.hangman !== undefined) return "hangman_ended";
  return null;
}

/**
 * Guesses a single letter in a running Hangman minigame (#745). Free, no per-cycle cap, never two in a row by the
 * same player. Accented letters fold to their base letter. Correct letters fill every occurrence; a wrong letter costs
 * 1 game HP. Completing the word awards +2 glory (`MINIGAME_HANGMAN`, both ledgers) unless the guesser is ineligible.
 */
export function guessHangmanLetter(state: GameState, playerId: PlayerId, rawLetter: string): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  const blocked = checkHangmanPlayable(state, player);
  if (blocked !== null) return fail(blocked);
  const letter = normalizeHangmanLetter(rawLetter);
  if (letter === null) return fail("hangman_letter_invalid");

  const running = state.minigame.running!;
  const hm = running.hangman ?? newHangmanState(state.titles.comms_officer);
  if (hm.lastLetterGuesser === player.id) return fail("hangman_wait_turn");
  if (hm.guessed.includes(letter)) return fail("hangman_letter_already_guessed");

  const next = cloneState(state);
  const nextRunning = next.minigame.running!;
  const nextHm = (nextRunning.hangman ??= newHangmanState(next.titles.comms_officer));
  nextHm.guessed.push(letter);
  nextHm.lastLetterGuesser = player.id;

  const word = nextRunning.word!;
  if (normalizeHangmanText(word).includes(letter)) {
    if (hangmanWordSolved(word, nextHm.guessed)) {
      if (isHangmanOfficer(next, nextRunning, player.id)) {
        nextHm.outcome = { kind: "solved_no_winner" };
      } else {
        nextHm.outcome = { kind: "won", winner: player.character };
        grantGlory(next, "MINIGAME_HANGMAN", player.id);
      }
    }
  } else {
    nextHm.wrong += 1;
    if (nextHm.wrong >= MAX_HANGMAN_WRONG) {
      nextHm.outcome = { kind: "lost" };
    }
  }
  return { ok: true, state: next };
}

/**
 * Guesses the whole word in a running Hangman minigame (#745). Once per cycle per player; does not count for the
 * two-in-a-row letter rule; a wrong guess costs nothing. The scheduler and anyone who held the Comms Officer title
 * while it ran can never guess the whole word. Accents are ignored.
 */
export function guessHangmanWord(state: GameState, playerId: PlayerId, rawWord: string): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  const blocked = checkHangmanPlayable(state, player);
  if (blocked !== null) return fail(blocked);

  const running = state.minigame.running!;
  if (isHangmanOfficer(state, running, player.id)) return fail("hangman_officer_cant_guess_word");
  const hm = running.hangman ?? newHangmanState(state.titles.comms_officer);
  if (hm.wordGuessCycle[player.id] === state.cycle) return fail("hangman_word_already_guessed");

  const cleaned = validateHangmanWord(rawWord);
  if (cleaned === null) return fail("hangman_word_invalid");

  const next = cloneState(state);
  const nextRunning = next.minigame.running!;
  const nextHm = (nextRunning.hangman ??= newHangmanState(next.titles.comms_officer));
  nextHm.wordGuessCycle[player.id] = next.cycle;

  if (normalizeHangmanText(cleaned) === normalizeHangmanText(nextRunning.word!)) {
    nextHm.outcome = { kind: "won", winner: player.character };
    grantGlory(next, "MINIGAME_HANGMAN", player.id);
  }
  return { ok: true, state: next };
}

/**
 * Submits a ship name during the Ship naming submission phase (cycles 1..4, #743). Each living, awake, non-mute
 * player carrying a working iTrackie (including the officer) may submit up to 2 unique names (case- and
 * surrounding-space-insensitive). Entries stay anonymous in all views and logs until voting ends (#744).
 */
export function submitShipName(state: GameState, playerId: PlayerId, rawName: string): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  if (!canOpenMinigame(state, player)) return fail("minigame_cant_play");
  if (isMute(player)) return fail("cant_speak");
  const running = state.minigame.running;
  if (!running || running.type !== "ship_naming") return fail("minigame_not_ship_naming");
  if (dayOf(state).cycleOfDay > SHIP_NAMING_SUBMISSION_LAST_CYCLE) return fail("ship_naming_submissions_closed");

  const sn = running.shipNaming ?? newShipNamingState();
  if (sn.entries.filter((e) => e.by === player.id).length >= MAX_SHIP_NAME_SUBMISSIONS) {
    return fail("ship_naming_limit_reached");
  }
  const cleaned = validateShipName(rawName);
  if (cleaned === null) return fail("ship_name_invalid");
  const key = normalizeShipNameKey(cleaned);
  if (sn.entries.some((e) => normalizeShipNameKey(e.name) === key)) {
    return fail("ship_name_duplicate");
  }

  const next = cloneState(state);
  const nextRunning = next.minigame.running!;
  const nextSn = (nextRunning.shipNaming ??= newShipNamingState());
  nextSn.entries.push({ id: nextSn.nextEntryId++, name: cleaned, by: player.id });
  return { ok: true, state: next };
}

/**
 * Submits or updates a player's ranked ballot during the Ship naming voting phase (cycles 5..8, #744).
 * Ranks 1, 2, 3 are worth 3, 2, 1 points respectively. Each rank must pick a distinct existing entry; any subset of
 * ranks may be used (including on one's own name). Submitting an empty ballot withdraws the player's previous ballot.
 * Submitted ballots are public immediately; the last submitted ballot before voting ends counts.
 */
export function voteShipName(state: GameState, playerId: PlayerId, picks: ShipNamingPicks): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  if (!canOpenMinigame(state, player)) return fail("minigame_cant_play");
  if (isMute(player)) return fail("cant_speak");
  const running = state.minigame.running;
  if (!running || running.type !== "ship_naming") return fail("minigame_not_ship_naming");
  const sn = running.shipNaming ?? newShipNamingState();
  const { cycleOfDay } = dayOf(state);
  if (sn.outcome !== null || cycleOfDay <= SHIP_NAMING_SUBMISSION_LAST_CYCLE || cycleOfDay > SHIP_NAMING_VOTING_LAST_CYCLE) {
    return fail("ship_naming_voting_closed");
  }

  const validIds = new Set(sn.entries.map((e) => e.id));
  const seen = new Set<number>();
  const cleanPicks: ShipNamingPicks = {};
  for (const rank of SHIP_NAMING_RANKS) {
    const entryId = picks[rank];
    if (entryId === undefined) continue;
    if (!Number.isSafeInteger(entryId) || !validIds.has(entryId)) return fail("ship_naming_entry_invalid");
    if (seen.has(entryId)) return fail("ship_naming_duplicate_entry");
    seen.add(entryId);
    cleanPicks[rank] = entryId;
  }

  const next = cloneState(state);
  const nextSn = (next.minigame.running!.shipNaming ??= newShipNamingState());
  const idx = nextSn.ballots.findIndex((b) => b.voter === player.id);
  if (seen.size === 0) {
    if (idx !== -1) nextSn.ballots.splice(idx, 1);
  } else if (idx !== -1) {
    nextSn.ballots[idx] = { voter: player.id, picks: cleanPicks };
  } else {
    nextSn.ballots.push({ voter: player.id, picks: cleanPicks });
  }
  return { ok: true, state: next };
}

/**
 * Settles a running Ship naming vote once voting ends (#744): tallies 3/2/1 points across submitted ballots, breaks
 * ties with the seeded RNG, sets `state.shipName`, awards +1 glory (`MINIGAME_SHIP_NAMING`, both ledgers, officer
 * included), and posts a ship-wide announcement in Announcements. Does nothing if no ballot was submitted.
 */
function settleShipNaming(state: GameState): void {
  const running = state.minigame.running;
  if (!running || running.type !== "ship_naming") return;
  const sn = (running.shipNaming ??= newShipNamingState());
  if (sn.outcome !== null) return;
  if (sn.entries.length === 0 || sn.ballots.length === 0) {
    sn.outcome = { kind: "no_votes" };
    return;
  }
  const totals = shipNamingPoints(sn);
  let maxPoints = 0;
  for (const pts of totals.values()) {
    if (pts > maxPoints) maxPoints = pts;
  }
  if (maxPoints <= 0) {
    sn.outcome = { kind: "no_votes" };
    return;
  }
  const tied = sn.entries.filter((e) => (totals.get(e.id) ?? 0) === maxPoints);
  const winnerEntry = tied.length === 1 ? tied[0]! : tied[rollInt(state, tied.length)]!;
  const submitter = findPlayer(state, winnerEntry.by);
  if (!submitter) {
    sn.outcome = { kind: "no_votes" };
    return;
  }
  state.shipName = winnerEntry.name;
  const gloryAwarded = submitter.alive && submitter.unclaimed !== true && !state.preselection;
  sn.outcome = {
    kind: "won",
    entryId: winnerEntry.id,
    name: winnerEntry.name,
    winner: submitter.character,
    points: maxPoints,
    gloryAwarded,
  };
  grantGlory(state, "MINIGAME_SHIP_NAMING", winnerEntry.by);
  pushChat(state, ANNOUNCEMENTS_CHANNEL, {
    from: null,
    isBot: false,
    text: "",
    system: { key: "shipRenamed", params: { shipName: winnerEntry.name, name: submitter.character } },
  });
}

/**
 * Advances minigames on an intra-day cycle change (called from `advanceCycle` when `newDay` is false):
 * settles Ship naming if voting has just ended (on days with more than 8 cycles) so the reveal stays visible
 * for the rest of the day.
 */
export function minigameCycle(state: GameState): void {
  const running = state.minigame.running;
  if (!running || running.type !== "ship_naming") return;
  if (dayOf(state).cycleOfDay > SHIP_NAMING_VOTING_LAST_CYCLE) {
    settleShipNaming(state);
  }
}

/**
 * Advances minigames at the start of a new ship day (called from `advanceCycle` when `newDay` is true):
 * settles any running Ship naming vote, ends yesterday's running minigame, then starts the scheduled one if its day
 * has arrived, counting one use and posting the ship-wide announcement in the Announcements channel.
 */
export function minigameDay(state: GameState): void {
  settleShipNaming(state);
  state.minigame.running = null;
  const scheduled = state.minigame.scheduled;
  if (!scheduled) return;
  const today = dayOf(state).day;
  if (scheduled.day < today) {
    state.minigame.scheduled = null;
    return;
  }
  if (scheduled.day !== today) return;
  state.minigame.running = {
    type: scheduled.type,
    day: scheduled.day,
    by: scheduled.by,
    ...(scheduled.word !== undefined && { word: scheduled.word }),
    ...(scheduled.type === "hangman" && { hangman: newHangmanState(state.titles.comms_officer) }),
    ...(scheduled.type === "ship_naming" && { shipNaming: newShipNamingState() }),
  };
  state.minigame.scheduled = null;
  state.minigame.uses[scheduled.type] = (state.minigame.uses[scheduled.type] ?? 0) + 1;
  pushChat(state, ANNOUNCEMENTS_CHANNEL, {
    from: null,
    isBot: false,
    text: "",
    system: { key: "minigameStarted", params: { minigame: scheduled.type } },
  });
}

/**
 * Updates mind-bound minigame tracking when two bodies swap minds (`swapMinds` in mind.ts):
 * - Ship naming submissions, ballots, and +1 glory stay on the body (owner, 2026-12-21) so public vote chips and
 *   winner reveals never leak Body Transfer.
 * - For Hangman, `running.by` stays on the body and `officers` is additive: a mind that already saw the word makes
 *   its new body ineligible without removing any body that publicly scheduled or held Comms Officer, so a former
 *   officer's character can never publicly win Hangman; if either body currently holds Comms Officer, that body is
 *   also added because its new occupant now sees the word.
 * - Private Hangman cooldowns (`lastLetterGuesser`, `wordGuessCycle`) and secret `scheduled.by` follow their minds.
 */
export function swapMinigameMinds(state: GameState, a: PlayerId, b: PlayerId): void {
  const swapId = (id: PlayerId): PlayerId => (id === a ? b : id === b ? a : id);
  if (state.minigame.scheduled) {
    state.minigame.scheduled.by = swapId(state.minigame.scheduled.by);
  }
  const running = state.minigame.running;
  if (!running) return;
  const hm = running.hangman;
  if (!hm) return;
  if (hm.lastLetterGuesser !== undefined) {
    hm.lastLetterGuesser = swapId(hm.lastLetterGuesser);
  }
  const [wa, wb] = [hm.wordGuessCycle[a], hm.wordGuessCycle[b]];
  delete hm.wordGuessCycle[a];
  delete hm.wordGuessCycle[b];
  if (wb !== undefined) hm.wordGuessCycle[a] = wb;
  if (wa !== undefined) hm.wordGuessCycle[b] = wa;
  const wasOfficerA = running.by === a || hm.officers.includes(a);
  const wasOfficerB = running.by === b || hm.officers.includes(b);
  const nextOfficers = new Set(hm.officers);
  if (wasOfficerA || wasOfficerB) {
    nextOfficers.add(a);
    nextOfficers.add(b);
  }
  if (state.titles.comms_officer === a || state.titles.comms_officer === b) {
    nextOfficers.add(state.titles.comms_officer);
  }
  hm.officers = [...nextOfficers];
}
