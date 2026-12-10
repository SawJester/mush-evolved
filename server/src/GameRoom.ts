// One authoritative game. Wraps the pure rules from @mush2/shared and sends
// each connection only the PlayerView for its own seat. Records every accepted
// input so the game can be replayed after it ends (docs/rules/rules-design.md, "Replays").

import { Server, getServerByName, type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import {
  applyInput,
  parseGameEnvelope,
  PING_FRAME,
  TOO_MANY_SOCKETS_CLOSE,
  STANDING_CLOSE,
  standingRefusal,
  PONG_FRAME,
  isCheatMessage,
  isSocialMessage,
  type SocialMessage,
  type DirectInputType,
  type RoomMessageType,
  startGame,
  stampEntries,
  takeChatOutbox,
  chatPageKey,
  chatMarkKey,
  chatPageSource,
  chatPageView,
  chatSearchResults,
  chatSearchScan,
  reportContextScan,
  type ReportContextMessage,
  type ReportTargetBy,
  type SeatHolder,
  type ChatSearchFilter,
  bodyOf,
  baseLineup,
  CHARACTERS,
  RANDOM_CHARACTER,
  randomFreeCharacter,
  type CharacterChoice,
  CHEAT_ROOM,
  DEFAULT_CONFIG,
  nextDue,
  preselectionDeadline,
  resolveConfig,
  setupOverrides,
  STANDARD_SETUP,
  STANDARD_SETUP_ID,
  validateSetup,
  singlePlayerGame,
  SINGLE_PLAYER_HUMAN,
  viewFor,
  seatStarts,
  fullViewFor,
  historyStep,
  inReadableBounds,
  isRoomChannel,
  readableFrom,
  isComatose,
  chatReadFor,
  mergeChatRead,
  pruneChatRead,
  logReadFor,
  mergeLogRead,
  type LogRead,
  type LogReadMap,
  applyNoteDelete,
  applyNoteEdit,
  cleanNotes,
  type Note,
  cleanPostGameSubmission,
  MAX_POST_GAME_COMMENTARY_LENGTH,
  MAX_POST_GAME_COMMENTARY_LINES,
  MAX_POST_GAME_UPVOTES,
  moderateChat,
  postGameViewFor,
  type PostGameSubmission,
  type ChannelId,
  type ChatRead,
  type ChatMessage,
  type FullView,
  type SeatStart,
  type CharacterId,
  type ConfigOverrides,
  type GameClientMessage,
  type GameServerMessage,
  type GameSetup,
  type GameState,
  type Input,
  type LobbyLanguage,
  type RecordedInput,
  type BlockedText,
  type PlayerId,
  type PlayerState,
  type Role,
  type Seat,
  type Setup,
  normalizeGame,
  normalizeOverrides,
  normalizeSeatStarts,
  hasQueues,
  MIN_STATE_VERSION,
  STATE_VERSION,
  upgrade,
  type BuildStamp,
  type RateLimitCount,
} from "@mush2/shared";
import { accountStoreFor } from "./accountStore.ts";
import { BotDriver } from "./botDriver.ts";
import { isMachineLine } from "./bots/machineLines.ts";
import { BOT_MEMORY_PREFIX } from "./bots/memoryStore.ts";
import { finishedEntry, gameStoreFor, hasFinishedRow } from "./gameStore.ts";
import { sanctionStoreFor } from "./sanctionStore.ts";
import { shipRow, shipStoreFor } from "./shipStore.ts";
import { clockCycle, clockCycleStart, cycleMs, cycleOfDay } from "./cycleClock.ts";
import { devModelCredentials, playerModelCredentials } from "./model.ts";
import { clientKey, overSocketCap, RateLimiter } from "./rateLimit.ts";
import { hasActionText, moderateActionText, moderateSocial } from "./socialModeration.ts";
import { Backoff } from "./backoff.ts";
import { copyReplay, verifyReplay } from "./replayStore.ts";
import { countRateLimited, holderAt, loadRateLimited } from "./seatHolders.ts";
import { failure, logError, logWarn, snapshotFailure } from "./log.ts";

declare global {
  interface Env {
    /** Cheats and End cycle: `npm run dev` passes it with `--var`, and only the test deployment sets it. */
    ALLOW_CHEATS?: "true";
    /** Local development only: `npm run dev` passes it with `--var`, and no deployment sets it. */
    DEV_SERVER?: string;
  }
}

/** Error code (not text) for a cheat input on a server that doesn't allow them. */
const CHEATS_DISABLED = "cheats_disabled";

/** Who sent a message: the connection, its seat, and the body the seat plays. */
interface Sender {
  connection: Connection<SeatState>;
  playerId: PlayerId;
  by: PlayerId;
  /**
   * For a message with a `reqId` (#587): a handler that applies it with one `act()` passes these to that call, so the
   * id is remembered in the input's own commit and the ack goes out before the new views. Empty otherwise.
   */
  hooks: ActHooks;
}
/** What `act()` runs in its commit block (`onCommit`) and once the input is saved, before any view (`onSaved`). */
interface ActHooks {
  onCommit?: () => void;
  onSaved?: () => void;
}

/**
 * How long a seat's accepted `reqId`s are remembered (#587): a resend comes within the client's ~15 s, so two minutes
 * is ample, and keeps them a few bytes of the snapshot written on every input.
 */
const ACK_MEMORY_MS = 2 * 60 * 1000;
/** At most this many remembered ids per seat, newest kept: a backstop under the time limit. */
const ACK_MEMORY_PER_SEAT = 16;
/** Pings a connection may send, one per this many ms; extra ones get no pong. */
const PING_INTERVAL_MS = 1000;
/**
 * Acked types that succeed without exactly one `act()`, so their `reqId` is remembered once the handler returns
 * (persisted with the next write): `noteDelete` (stored on its own) and `spawnBot` (several joins).
 * `note` isn't here (#591): setting a tab is idempotent (last write wins), so a resend applying again is harmless and
 * its `reqId` only routes the ack. `leaveShip` isn't either: it frees the seat, whose remembered ids go with it, and
 * closes the sender's sockets.
 */
const REMEMBER_AFTER: ReadonlySet<GameClientMessage["type"]> = new Set(["noteDelete", "spawnBot"]);
/** One handler per message type that isn't social; each returns an error code for the sender, or nothing. */
type MessageHandlers = {
  [T in RoomMessageType | DirectInputType]: (msg: Extract<GameClientMessage, { type: T }>, sender: Sender) => Promise<string | null | void>;
};
/** The one refusal for a `chatPage` request (#355), whatever the reason. */
const CHAT_PAGE_UNAVAILABLE = "chat_page_unavailable";

/** Where a seat's chat read counts are kept (#400): Durable Object storage, outside the snapshot and the record. */
const CHAT_READ_PREFIX = "chatRead:";
const chatReadKey = (seat: PlayerId) => `${CHAT_READ_PREFIX}${seat}`;
/** Where a seat's room log read state is kept (#513, logRead.ts): beside chat's, outside the snapshot and the record. */
const LOG_READ_PREFIX = "logRead:";
const logReadKey = (seat: PlayerId) => `${LOG_READ_PREFIX}${seat}`;
/** Where a seat's private notes are kept (#503): the same storage, outside the snapshot, the record and every view. */
const NOTES_PREFIX = "notes:";
const notesKey = (seat: PlayerId) => `${NOTES_PREFIX}${seat}`;
/** Where a seat's post-game commentary and upvotes are kept (#630): outside the snapshot, the record and `viewFor`. */
const POST_GAME_PREFIX = "postGame:";
/** `standingCheck:<accountId>`: that account's next game socket reads its standing from D1 first (#659, `checkStanding`). */
const STANDING_CHECK_PREFIX = "standingCheck:";
const postGameKey = (seat: PlayerId) => `${POST_GAME_PREFIX}${seat}`;
/** The one refusal for a `note` the rules of notes.ts don't allow (a gap, a 17th tab). */
const NOTE_REFUSED = "note_refused";

/** A dev server (`DEV_SERVER`) allows this many times the usual message rate, so testing and scripted clients don't trip it. */
export const DEV_RATE_SCALE = 10;
/** How long an account that left a multiplayer ship during pre-selection must wait to board another (#627, owner 2026-12-05). */
export const JOIN_COOLDOWN_MS = 5 * 60_000;

/** A finished game whose entry in the list (#155) couldn't be written is tried again after this, doubling up to the max. */
const LIST_RETRY_MS = 60_000;
const LIST_RETRY_MAX_MS = 60 * 60_000;
/** Consecutive failed post-game saves (#634) after which each failure is logged as an error, not a warning (~30 minutes). */
const POST_GAME_LOUD_AFTER = 5;
/** The same for its history's copy to R2 (#336). */
const REPLAY_RETRY_MS = 60_000;
const REPLAY_RETRY_MAX_MS = 60 * 60_000;
/** How long after a finished game is both listed (#155) and in R2 (#336) before its room storage is deleted (#339). */
export const RECLAIM_DELAY_MS = 48 * 60 * 60_000;
/** A finished game whose room storage couldn't be deleted is tried again after this, doubling up to the max. */
const RECLAIM_RETRY_MS = 60_000;
const RECLAIM_RETRY_MAX_MS = 60 * 60_000;
/** A failed clock input (`tick`, `cycle`) is tried again after 2 s, doubling up to 5 minutes (#607). */
const CLOCK_RETRY_MS = 2_000;
const CLOCK_RETRY_MAX_MS = 5 * 60_000;
/** Clock failures in a row before `alarm_stuck` is logged: about two minutes of backoff. */
const CLOCK_STUCK_AFTER = 6;
/** The tombstone a reclaimed room keeps (#339): marks it retired, so a stale join can't overwrite its R2 replay. */
const RECLAIMED_KEY = "reclaimed";

/**
 * A ship's overrides from its setup (#232): the knobs, plus the setup's id for the record and the view. The setup is
 * checked again rather than trusted from the RPC; one that doesn't validate gives the standard setup.
 */
export function shipOverrides(setup: unknown): ConfigOverrides {
  const valid = validateSetup(setup);
  // The matchmaker learns the setup the ship really has from `status().setupId` (#236).
  if (!valid) logWarn("setup_invalid");
  const used = valid ?? STANDARD_SETUP;
  return { ...setupOverrides(used.knobs), setupId: used.id };
}

/** The room's snapshot in Durable Object storage, under "game". */
interface StoredRoom {
  version?: number;
  /** Without its config, which is resolved from `overrides` on each load, so live games pick up balance changes. */
  game: Omit<GameState, "config">;
  overrides: ConfigOverrides;
  /** Seat token -> seat id. Tokens are secrets handed out by the matchmaker. */
  tokens: Record<string, PlayerId>;
  /** How many inputs are recorded; the next one is stored at `inputKey(inputs)`. */
  inputs: number;
  /**
   * Per seat and the account holding it at the time (#531), messages the rate limits rejected. Moderators see the
   * count, never the messages. Older games stored a per-seat record (`loadRateLimited`).
   */
  rateLimited: RateLimitCount[] | Record<PlayerId, number>;
  /** The clock cycle (cycleClock.ts) the game is in. Each boundary past it becomes a `cycle` input. */
  clockCycle: number;
  /** Model calls made so far (ModelGate.used), so a restart doesn't refill the budget. Missing on older games. */
  modelCalls?: number;
  /** A single-player game (shared/src/singlePlayer.ts): no clock, cycles end by End cycle. Missing on older games. */
  singlePlayer?: boolean;
  /** Seat -> the account that took it (#285). Its name at the time is the seat's `name`. Never in a view. */
  accounts: Record<PlayerId, string>;
  /** The seats in `accounts` whose `account_ships` row is still open; freed on leave, post-game submit, single-player end, or reclaim. */
  aboard: Record<PlayerId, string>;
  /** Seat token -> the hash of the session it was handed to, so ending that session (logout, or another account signing in) revokes them. */
  tokenSessions: Record<string, string>;
  /** The lobby it was launched from (the matchmaker's), for the list of finished games (#155). Missing on older games and in tests. */
  language?: LobbyLanguage;
  /** Per seat, its role and character when the Mush were chosen (#155); missing until then. */
  starts?: Record<PlayerId, SeatStart>;
  /** The finished game is in the list (#155), or needs no entry. */
  listed: boolean;
  /**
   * The running-ships row is written (#431). Saved with the next input, not on its own: a room that restarts without
   * it writes the row again, which changes nothing. Missing on older games, which write theirs on their next start.
   */
  shipRecorded?: boolean;
  /** When the game ended (the time of the input that ended it); missing while it runs. */
  endedAt?: number;
  /** The finished game's history is in R2, every chunk and the index confirmed (#336). */
  replayReady: boolean;
  /** When the ended game's room storage may be deleted (48 hours after both `listed` and `replayReady` are set, #339). */
  reclaimAt?: number;
  /**
   * Per seat (the mind, so a Transfer keeps them apart), the `reqId`s of its accepted messages and when (#587), for
   * `ACK_MEMORY_MS` (expired ones are dropped on every save): a resend is acked again, never applied twice. Missing on older games. Never in a view or the record.
   */
  ackedIds?: Record<PlayerId, AckedId[]>;
}

/** One remembered `reqId` (#587). */
interface AckedId {
  id: string;
  at: number;
}

// The game's record, beside the snapshot in this room's storage:
//   "setup"         GameSetup, written once
//   "input:<seq>"   RecordedInput, one per accepted input, never rewritten, with its change to the full view for
//                   the replay (`history`, shared/src/viewHistory.ts)
//   "blocked:<seq>" BlockedText, text moderation refused (moderators only)
//   "account:<seat>" the account that took the seat (#292), written with its join and never rewritten, so moderators
//                    can tell who played a seat after a rename or once the snapshot is gone. Moderators only.
//   "holder:<seq>"  { seat, accountId, at } (#531): a later account taking over a seat that already has
//                   "account:<seat>" (a body left behind, #529), written with that `join` input ("input:<seq>"). Leaving
//                   writes nothing. Who held a seat at an input or a time: `holderAt` (seatHolders.ts). Moderators only.
//   "sender:<id>"   the seat that sent player message `<id>` (#74), written with its input, so a report credits the
//                   sender even after a Transfer moved the body to another seat. Never sent to a client or copied to
//                   the replay.

/** Close code for a ship whose snapshot this build can't read (#384): kept for a later build, distinct from 4001. */
const UNAVAILABLE_CLOSE = 4002;

/** Zero-padded so keys list in order. */
const inputKey = (seq: number) => `input:${String(seq).padStart(9, "0")}`;
const blockedKey = (seq: number) => `blocked:${String(seq).padStart(9, "0")}`;

/** The record's seat-to-account entry (#292). */
const accountKey = (seat: PlayerId) => `account:${seat}`;
/** The record's takeover entry (#531), keyed by its `join` input's seq like `inputKey`, so takeovers list in order. */
const holderKey = (seq: number) => `holder:${String(seq).padStart(9, "0")}`;
/** The seat that sent player message `id` (#74): a message's `from` is a body, which a Transfer can move to another seat. */
const senderKey = (id: number) => `sender:${id}`;

/** Request sent to `GameRoom.resolveReport` by the report API route (#74). */
export type ResolveReportInput =
  | { targetKind: "player"; target: PlayerId; targetBy: ReportTargetBy; cycle: number | null }
  | { targetKind: "message"; channel: string; seq: number };

/** Server-only resolution of a live room's report target (and message context); never sent to a client. */
export type ResolveReportResult =
  | { ok: true; targetKind: "player"; targetAccountId: string; targetSeat: PlayerId; cycle: number | null }
  | {
      ok: true;
      targetKind: "message";
      targetAccountId: string;
      targetSeat: PlayerId;
      messageId: number;
      channel: ChannelId;
      messageSeq: number;
      cycle: number;
      context: ReportContextMessage[];
    }
  | { ok: false; reason: "not_found" | "single_player" | "not_participant" | "self_report" | "bot_target" | "invalid" };

/** Who is taking a seat: the account, and the session (its hash) the seat token is handed to. */
export interface SeatAccount {
  accountId: string;
  sessionKey: string;
}

/** What `status` tells the matchmaker about a ship. */
export interface ShipStatus {
  /** Claimed seats only: an unclaimed body (#529) doesn't count. */
  aboard: number;
  seats: number;
  /** The characters players hold aboard, which a joiner can't pick. */
  taken: CharacterId[];
  /** The characters of unclaimed bodies (#529): a joiner who picks one takes the body over. */
  unclaimed: CharacterId[];
  /** The characters the ship offers (lineup.ts); empty before it launches. Public. */
  lineup: CharacterId[];
  closesAt: number | null;
  setupId: string;
}

/** What a moderator's kick did (#659): `not_aboard` when the account holds no seat here any more (kicked already). */
export type KickResult = "kicked" | "not_aboard" | "single_player" | "unavailable" | "failed";

/** What a moderator's name reset did to this ship (#659): `not_aboard` when the account holds no seat here. */
export type RenameSeatResult = "renamed" | "not_aboard" | "unavailable" | "failed";

/** Whether this ship will check the account's standing on its next connect (#659). */
export type CheckStandingResult = "flagged" | "not_aboard" | "single_player" | "unavailable";

/** What `join` tells the matchmaker. */
export type JoinResult =
  | ({ ok: true; token: string } & ShipStatus)
  /** The rules' error code: `character_taken`, or `ship_closed` once it is full or Mush are chosen. */
  | { ok: false; error: string };

interface SeatState {
  /** The seat (`PlayerState.mind`), not the body: a Transfer moves a seat to another body (`bodyOf`). */
  playerId: PlayerId;
  /** The token it connected with, so revoking the token closes it. */
  token: string;
  /** The client's address as Cloudflare saw it (`clientKey`), for the per-address socket cap (#626). */
  ip?: string;
}

export class GameRoom extends Server<Env> {
  private game: GameState | null = null;
  /** A record with no live game (its snapshot was dropped as older than `MIN_STATE_VERSION`, or its storage was reclaimed): never launch over it. */
  private retired = false;
  /**
   * The snapshot is kept but this build can't read it (#384): stored by a newer build (a rollback across an upgrade
   * step), or rejected by the normalizers. No game runs; connections are refused as unavailable, and the accounts
   * aboard stay aboard, so a later build that reads it lets them resume.
   */
  private unavailable = false;
  private tokens: Record<string, PlayerId> = {};
  private accounts: Record<PlayerId, string> = {};
  private aboard: Record<PlayerId, string> = {};
  private tokenSessions: Record<string, string> = {};
  /**
   * Accounts whose next game socket reads their standing from D1 (#659), each with when it was flagged, so a check that
   * started before a newer flag doesn't clear it. Loaded whole on start: one small entry per sanctioned account aboard.
   */
  private standingChecks = new Map<string, number>();
  private language: LobbyLanguage | null = null;
  private starts: Record<PlayerId, SeatStart> | null = null;
  /**
   * The full view after the last input recorded since this room started, which the next input's change is taken
   * from (#335). Null after a start, so the next input carries a full copy of the view as loaded.
   */
  private lastFull: FullView | null = null;
  private listed = false;
  private endedAt: number | null = null;
  /** When to try writing the finished game's entry again (`recordFinished`). */
  private listRetry = new Backoff(LIST_RETRY_MS, LIST_RETRY_MAX_MS);
  /** When to try writing pending post-game submissions to D1 again (`flushPostGame`, #634), and one at a time. */
  private postGameRetry = new Backoff(LIST_RETRY_MS, LIST_RETRY_MAX_MS);
  private flushingPostGame: Promise<void> | null = null;
  /** Post-game saves that failed in a row since this instance started; logged as errors from `POST_GAME_LOUD_AFTER`. */
  private postGameFailures = 0;
  /** The running-ships row (#431, `recordShip`): written, when to try again, and one at a time. */
  private shipRecorded = false;
  private shipRetry = new Backoff(LIST_RETRY_MS, LIST_RETRY_MAX_MS);
  private recordingShip: Promise<void> | null = null;
  /** The history's copy to R2 (#336): done, when to try it again, and one at a time. */
  private replayReady = false;
  private replayRetry = new Backoff(REPLAY_RETRY_MS, REPLAY_RETRY_MAX_MS);
  private copying: Promise<void> | null = null;
  /** When to delete room storage after archiving (#339): 48 hours out, then backing off after a failure. */
  private reclaim = new Backoff(RECLAIM_RETRY_MS, RECLAIM_RETRY_MAX_MS);
  /**
   * A clock input (`tick` or `cycle`) that failed waits this long before the alarm tries it again (#607), so a rules or
   * view bug neither spins the alarm nor stops the clock for good: a hotfix deploy is picked up on the next try.
   * In memory only: a restart tries at once.
   */
  private clockRetry = new Backoff(CLOCK_RETRY_MS, CLOCK_RETRY_MAX_MS);
  /** Clock inputs failed in a row; `alarm_stuck` is logged once when this reaches `CLOCK_STUCK_AFTER`. */
  private clockFailures = 0;
  private inputs = 0;
  private rateLimited: RateLimitCount[] = [];
  private clockCycle = 0;
  private blocked = 0;
  /** Cycles end only by End cycle, never on the clock. */
  private singlePlayer = false;
  /** How this game's config differs from `DEFAULT_CONFIG` (`resolveConfig`). */
  private overrides: ConfigOverrides = {};
  /**
   * Every path that picks a seat and joins it (`join`, `spawnBots`) runs through this chain, one at a time, so two
   * joins never pick the same seat (`seatIdFor`) and the first one's launch is the only one. Never rejects.
   */
  private joining: Promise<unknown> = Promise.resolve();
  /** Per seat, so a second device on the seat doesn't double it. */
  private limiter = new RateLimiter(10, 1000);
  /** Accepted `reqId`s per seat (#587, `StoredRoom.ackedIds`): saved with the snapshot, written in the input's commit. */
  private ackedIds: Record<PlayerId, AckedId[]> = {};
  /**
   * Requests being handled, by "seat:reqId", each settling with the error code it was acked with (null when applied):
   * a resend meanwhile waits for it and gets the same ack on its own connection (#587). In memory only.
   */
  private inFlight = new Map<string, Promise<string | null>>();
  /** When each connection (by id) was last answered a pong. In memory only: hibernation may reset it (#476). */
  private lastPingAt = new Map<string, number>();
  /** Per seat, not per connection, so reconnecting doesn't reset it. */
  private chatLimiter = new RateLimiter(5, 10_000);
  /** Per seat, chat pages asked for (#355): chat's numbers, but apart from it, so reading back never stops you posting. */
  private pageLimiter = new RateLimiter(5, 10_000);
  /** Per seat, chat searches (#617): one per 10 s, since one may read every stored page of the game. */
  private searchLimiter = new RateLimiter(1, 10_000);
  /**
   * Per seat, read updates: chat's counts (#400) and the room log's point (#513). The client sends each at most once
   * every 5 s per tab, so this is room for a few tabs.
   */
  private readLimiter = new RateLimiter(12, 10_000);
  /**
   * Each seat's chat read counts (#400), all loaded in `onStart` and saved under `chatReadKey` as they rise. Keyed by
   * seat (the mind), so they follow a Transfer. Not game state: never in the snapshot, the record or a view.
   */
  private chatRead = new Map<PlayerId, ChatRead>();
  /**
   * Each seat's room log read state (#513, logRead.ts), all loaded in `onStart` and saved under `logReadKey`. Keyed by
   * seat, but each record names the body it counts for and starts over when that changes. Never in the snapshot, the
   * record or a view.
   */
  private logRead = new Map<PlayerId, LogRead>();
  /** Per seat, note writes (#503). The client saves a tab a second after typing stops, so this is room for a few tabs. */
  private noteLimiter = new RateLimiter(20, 10_000);
  /**
   * Each seat's private notes (#503), all loaded in `onStart` and saved under `notesKey` on every write. Keyed by seat
   * (the mind), so they follow a Transfer. Not game state: never in the snapshot, the record or a view.
   */
  private notes = new Map<PlayerId, Note[]>();
  /**
   * Each seat's note writes in progress (#591), so they apply one at a time in the order sent: pipelined new tabs
   * never leave a gap. In memory only (lost on hibernation with nothing in flight), dropped once settled, and cleared
   * when the seat or the room's storage goes, so a write still queued then never lands.
   */
  private noteQueues = new Map<PlayerId, { tail: Promise<void> }>();
  /**
   * Each seat's post-game submission (#630), all loaded in `onStart` and saved under `postGameKey` once submitted.
   * Keyed by seat (the mind), so commentary and upvotes follow a Transfer. Not game state: never in the snapshot, the
   * record or `viewFor`. Written to D1 for good once the game is listed (#634, `flushPostGame`), where they are public.
   */
  private postGame = new Map<PlayerId, PostGameSubmission>();
  /** Seats whose post-game submission is already written to D1 (#634), loaded from `saved: true` in `postGame:<seat>`. */
  private postGameSaved = new Set<PlayerId>();
  /**
   * Runs the bots (botDriver.ts). It reaches the room only through this host, and a bot gets only `viewFor` of the body
   * its own seat plays.
   */
  private readonly botDriver = new BotDriver({
    roomId: () => this.name,
    game: () => this.game,
    inputs: () => this.inputs,
    language: () => this.language,
    defaultCredentials: () => devModelCredentials(this.env),
    body: (seat) => this.body(seat),
    viewFor: (body) => viewFor(this.game!, body),
    act: (input) => this.act(input),
    social: (seat, by, msg, depth) => this.social(seat, by, msg, depth ?? 0, {}),
    broadcastViews: () => this.broadcastViews(),
  });

  /** This build, stamped on every copy of the view in the history (#384). */
  private get build(): BuildStamp {
    return { stateVersion: STATE_VERSION, rulesVersion: this.env.RULES_VERSION ?? "dev" };
  }

  /** Cheats and End cycle (`ALLOW_CHEATS`): `npm run dev` and the test deployment, never staging or production. */
  private get cheatsAllowed(): boolean {
    return this.env.ALLOW_CHEATS === "true";
  }

  /** Local development only (`DEV_SERVER`, passed by `npm run dev`): spawning bots from the Superkube, looser rate limits, the dev model key. Never set on a deployment. */
  private get devServer(): boolean {
    return this.env.DEV_SERVER === "true";
  }

  override async onStart(): Promise<void> {
    const stored = await this.ctx.storage.get<StoredRoom>("game");
    const version = stored?.version ?? 0;
    // Every seat's read counts (#400): at most one small entry per seat, so loaded whole, and kept in step after.
    for (const [key, read] of await this.ctx.storage.list<ChatRead>({ prefix: CHAT_READ_PREFIX })) this.chatRead.set(key.slice(CHAT_READ_PREFIX.length), read);
    // Every seat's room log read state (#513): one small entry per seat, like the chat counts.
    for (const [key, read] of await this.ctx.storage.list<LogRead>({ prefix: LOG_READ_PREFIX })) this.logRead.set(key.slice(LOG_READ_PREFIX.length), read);
    // Every seat's notes (#503): at most 16 × 4,000 characters per seat, so loaded whole too.
    for (const [key, notes] of await this.ctx.storage.list({ prefix: NOTES_PREFIX })) this.notes.set(key.slice(NOTES_PREFIX.length), cleanNotes(notes));
    for (const [key, at] of await this.ctx.storage.list<number>({ prefix: STANDING_CHECK_PREFIX })) this.standingChecks.set(key.slice(STANDING_CHECK_PREFIX.length), at);
    // Every seat's post-game submission (#630): at most one small entry per seat, so loaded whole too.
    for (const [key, raw] of await this.ctx.storage.list({ prefix: POST_GAME_PREFIX })) {
      const cleaned = cleanPostGameSubmission(raw);
      if (cleaned) {
        const seat = key.slice(POST_GAME_PREFIX.length);
        this.postGame.set(seat, cleaned);
        if (typeof raw === "object" && raw !== null && (raw as { saved?: unknown }).saved === true) this.postGameSaved.add(seat);
      }
    }
    if (!stored || version < MIN_STATE_VERSION) {
      // Only the snapshot goes; the record ("setup", "input:*", "blocked:*", "account:*") is kept for the replay (#167).
      if (stored) await this.ctx.storage.delete("game");
      this.retired = (await this.ctx.storage.get("setup")) !== undefined || (await this.ctx.storage.get(RECLAIMED_KEY)) !== undefined;
      return;
    }
    // Upgraded and normalized on load (#384): only known fields survive, and every action under way or queued is
    // dropped. What this build can't read is kept, never deleted: the fix is a later build that can.
    let loaded: { dropped: boolean; overrides: ConfigOverrides; game: GameState; starts: Record<PlayerId, SeatStart> | null };
    try {
      upgrade(stored, version);
      const overrides = normalizeOverrides(stored.overrides);
      loaded = {
        dropped: hasQueues(stored.game),
        overrides,
        game: normalizeGame(stored.game, overrides),
        starts: stored.starts ? normalizeSeatStarts(stored.starts) : null,
      };
    } catch (e) {
      this.unavailable = true;
      // Kept; connections refused until a build that reads it is deployed (docs/ops/deploy.md).
      logError("UNAVAILABLE", { roomId: this.name, storedVersion: version, stateVersion: STATE_VERSION, ...snapshotFailure(e) });
      return;
    }
    const { dropped } = loaded;
    this.overrides = loaded.overrides;
    this.game = loaded.game;
    this.tokens = stored.tokens;
    this.inputs = stored.inputs;
    this.rateLimited = loadRateLimited(stored.rateLimited, stored.accounts);
    this.clockCycle = stored.clockCycle;
    this.botDriver.restoreModelCalls(stored.modelCalls ?? 0);
    this.singlePlayer = stored.singlePlayer ?? false;
    this.accounts = stored.accounts;
    this.aboard = stored.aboard;
    this.tokenSessions = stored.tokenSessions;
    this.language = stored.language ?? null;
    this.starts = loaded.starts;
    this.listed = stored.listed;
    this.endedAt = stored.endedAt ?? null;
    this.shipRecorded = stored.shipRecorded ?? false;
    this.ackedIds = stored.ackedIds ?? {};
    // A running ship whose row wasn't written (or saved as written): try at once. Idempotent.
    if (this.game.phase === "playing" && !this.shipRecorded) this.shipRetry.dueAt = Date.now();
    // A finished game whose entry wasn't written yet: try at once.
    if (this.game.phase === "ended" && !this.listed) this.listRetry.dueAt = Date.now();
    // Post-game submissions not yet written to D1 (#634): try at once once the game is listed.
    if (this.game.phase === "ended" && this.listed && this.hasPendingPostGame()) this.postGameRetry.dueAt = Date.now();
    this.replayReady = stored.replayReady;
    // The same for its history's copy, which may have failed partway.
    if (this.game.phase === "ended" && !this.replayReady) this.replayRetry.dueAt = Date.now();
    this.reclaim.dueAt =
      stored.reclaimAt ?? (this.game.phase === "ended" && this.listed && this.replayReady ? Date.now() + RECLAIM_DELAY_MS : null);
    this.blocked = (await this.ctx.storage.list({ prefix: "blocked:" })).size;
    if (dropped) await this.recordDropped();
    else if (this.reclaim.dueAt !== null && stored.reclaimAt === undefined) await this.persist();
    this.botDriver.init(await this.ctx.storage.list({ prefix: BOT_MEMORY_PREFIX }));
    this.botDriver.schedule();
    await this.scheduleTick();
  }

  /** Seats everyone at launch, with Mush picked at once (tests). Called once, over RPC. */
  async setup(seats: Seat[], tokens: Record<string, PlayerId>, forcedRoles?: Record<PlayerId, Role>): Promise<void> {
    if (this.game || this.retired || this.unavailable) throw new Error("Game already set up");
    await this.launch(seats, tokens, {}, forcedRoles);
  }

  /**
   * Launches a single-player game (rules: singlePlayer.ts) for one player, with 8 model bots: scripted where there is
   * no key, which is every deployment until players bring their own. Called once, over RPC, by the matchmaker.
   * Returns the player's seat token.
   */
  async setupSinglePlayer(name: string, character: CharacterChoice, language?: LobbyLanguage, accountId?: string): Promise<string> {
    if (this.game || this.retired || this.unavailable) throw new Error("Game already set up");
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    // Random (#576): any character, as the single-player picker offers them all.
    const picked = character === RANDOM_CHARACTER ? randomFreeCharacter(CHARACTERS.map((c) => c.id), seed)! : character;
    const { seats, overrides, forcedRoles } = singlePlayerGame(name, picked, seed, DEFAULT_CONFIG);
    const token = crypto.randomUUID();
    this.singlePlayer = true;
    this.language = language ?? null;
    // Only so the finished game is recorded under the account (#155, #332). Single player never boards: no
    // `account_ships` row, nothing in `aboard`, so it never keeps the account off a multiplayer ship.
    if (accountId !== undefined) this.accounts[SINGLE_PLAYER_HUMAN] = accountId;
    await this.launch(seats, { [token]: SINGLE_PLAYER_HUMAN }, overrides, forcedRoles);
    return token;
  }

  /**
   * The matchmaker boards a player (rules: preselection.ts). The first one launches the ship, empty and in
   * pre-selection. Returns the player's seat token, how many are aboard, and when the ship stops taking crew (server
   * ms), or null once it has (full, Mush chosen). Only the first join's setup counts: it is the ship's for good.
   * `account` is the signed-in player's (the matchmaker always gives one; tests may not), and `name` their display name.
   * `language` is the matchmaker's lobby; the first join's is the ship's.
   */
  async join(name: string, character: CharacterChoice, setup: Setup = STANDARD_SETUP, account?: SeatAccount, language?: LobbyLanguage, lineup?: CharacterId[]): Promise<JoinResult> {
    // The matchmaker launches a new ship elsewhere.
    if (this.retired || this.unavailable) return { ok: false, error: "ship_closed" };
    return this.serialJoin(async (): Promise<JoinResult> => {
      if (this.retired || this.unavailable) return { ok: false, error: "ship_closed" };
      // One launch even if two joins arrive together: the second runs after the first's.
      // A launch takes the lineup the lobby drew and showed (lineup.ts); without one (tests), the base crew.
      if (!this.game) {
        this.language = language ?? null;
        await this.launch([], {}, shipOverrides(setup), undefined, lineup ?? baseLineup(DEFAULT_CONFIG));
      }
      // Closed or already full: refuse as `ship_closed` (matching `joinShip`) so the matchmaker opens a new ship
      // instead of answering `character_taken` when a Random join finds no free character left.
      if (!this.game?.preselection || this.game.phase !== "playing") return { ok: false, error: "ship_closed" };
      // Random (#576): one of the characters free now, inside the join queue so two Random joins never get the same.
      const picked = character === RANDOM_CHARACTER ? this.randomFreeCharacter() : character;
      if (!picked) return { ok: false, error: "character_taken" };
      const seat: Seat = { id: this.seatIdFor(picked), name, isBot: false, character: picked };
      const token = crypto.randomUUID();
      // Set in the join's commit, saved with it: the seat never exists without its token or account, and a refused
      // join (or one that failed to prepare) changes none of them. A takeover (#529) replaces the seat's account.
      const error = await this.act({ type: "join", seat }, undefined, undefined, {
        joinAccount: account?.accountId,
        onCommit: () => {
          this.tokens[token] = seat.id;
          if (!account) return;
          this.accounts[seat.id] = account.accountId;
          this.aboard[seat.id] = account.accountId;
          this.tokenSessions[token] = account.sessionKey;
        },
      });
      // A join that failed to prepare (logged by `act`) is no refusal: the matchmaker would take it for a closed ship.
      // Thrown, it answers `join_failed` and the player can try again.
      if (error === "server_error") throw new Error("Join failed to prepare");
      if (error) return { ok: false, error };
      return { ok: true, token, ...this.status() };
    });
  }

  /** Runs `task` after every seat pick and join queued before it (`joining`). */
  private serialJoin<T>(task: () => Promise<T>): Promise<T> {
    const run = this.joining.then(task);
    this.joining = run.catch(() => {});
    return run;
  }

  /**
   * The Superkube's Crew tab (`spawnBot`): dev servers only, never a deployment (multiplayer has no bots). Seats a bot
   * as `character` (taking over its unclaimed body, if any), or without one, a bot in every free seat with a character
   * nobody took. The one that fills the ship chooses the Mush. All are log parrots. From a human in the cheat room,
   * during pre-selection. The matchmaker is told, so the lobby's free characters (or a closed ship) are current.
   */
  private async spawnBots(playerId: PlayerId, character?: CharacterId): Promise<string | null> {
    if (!this.devServer) return "bots_dev_only";
    if (this.isBotSeat(playerId) || this.bodyState(playerId)?.room !== CHEAT_ROOM) return "not_in_cheat_room";
    if (!this.game?.preselection) return "ship_closed";
    const taken = this.takenCharacters();
    // Characters are cosmetic, so Math.random is fine for the shuffle.
    const picks = character ? [character] : this.game.lineup.filter((id) => !taken.includes(id)).sort(() => Math.random() - 0.5);
    let error: string | null = null;
    let closed = false;
    for (const pick of picks) {
      // Each bot's seat pick and join in the join queue, so a human joining meanwhile never gets the same seat.
      error = await this.serialJoin(async () => {
        // Full, or the Mush are chosen.
        if (!this.game?.preselection) {
          closed = true;
          return null;
        }
        const number = this.game.players.filter((p) => p.isBot && !p.unclaimed).length + 1;
        // Bots are always labeled as AI to players.
        // i18n-ignore: a player name; the client marks bots as AI from isBot
        const seat: Seat = { id: this.seatIdFor(pick), name: `Bot ${number} (AI)`, isBot: true, botKind: "logParrot", character: pick };
        return this.act({ type: "join", seat });
      });
      if (error || closed) break;
    }
    this.botDriver.init();
    this.botDriver.schedule();
    await this.tellMatchmaker();
    return error;
  }

  /** The seat a joiner picking `character` gets: the unclaimed body's (a takeover, #529), else the next new one. */
  private seatIdFor(character: CharacterId): PlayerId {
    const players = this.game?.players ?? [];
    const body = players.find((p) => p.character === character && p.unclaimed);
    return body?.id ?? `p${players.length}`;
  }

  /**
   * Resume from another device (#285): a new seat token for the account's seat, if it is still aboard (the game runs,
   * including dead players reading the graveyard, or it ended in multiplayer and the player hasn't submitted post-game
   * yet, #631). Otherwise `ok: false`, and the matchmaker closes its `account_ships` row: the ship ended in single
   * player, was retired or reclaimed, the player left or submitted, or the row was stale. `unavailable` when this build
   * can't read the ship's snapshot (#384): the account stays aboard, and the matchmaker keeps its row.
   */
  async resume(accountId: string, sessionKey: string): Promise<{ ok: true; token: string } | { ok: false; unavailable?: true }> {
    if (this.unavailable) return { ok: false, unavailable: true };
    const seat = Object.keys(this.aboard).find((s) => this.aboard[s] === accountId && this.stillAboard(s));
    if (!seat) return { ok: false };
    const token = crypto.randomUUID();
    this.tokens[token] = seat;
    this.tokenSessions[token] = sessionKey;
    await this.persist();
    return { ok: true, token };
  }

  /**
   * Resolves a player or message report against this room's authoritative state and chat pages (#74).
   * Server-only RPC called by `POST /api/reports`; never sends hidden state back to a client.
   */
  async resolveReport(reporterAccountId: string, request: ResolveReportInput): Promise<ResolveReportResult> {
    if (this.unavailable || this.retired || !this.game) return { ok: false, reason: "not_found" };
    if (this.singlePlayer) return { ok: false, reason: "single_player" };

    // Build seat holder history from `account:<seat>` and `holder:<seq>` so players who left the ship (#529) can
    // still report and be reported accurately.
    const [accountEntries, holderEntries] = await Promise.all([
      this.ctx.storage.list<string>({ prefix: "account:" }),
      this.ctx.storage.list<{ seat: PlayerId; accountId: string; at: number }>({ prefix: "holder:" }),
    ]);
    if (this.unavailable || this.retired || !this.game) return { ok: false, reason: "not_found" };
    const game = this.game;

    const holders: SeatHolder[] = [];
    for (const [key, accountId] of accountEntries) {
      const seat = key.slice("account:".length);
      holders.push({ seat, accountId, fromSeq: 0, at: 0 });
    }
    for (const [key, entry] of holderEntries) {
      const fromSeq = Number(key.slice("holder:".length));
      holders.push({ seat: entry.seat, accountId: entry.accountId, fromSeq, at: entry.at });
    }

    // Find the reporter's seat: currently aboard, or any seat they held earlier in this game.
    let reporterSeat: PlayerId | undefined = Object.entries(this.accounts).find(([, acc]) => acc === reporterAccountId)?.[0];
    if (!reporterSeat) {
      for (const h of holders) {
        if (h.accountId === reporterAccountId) reporterSeat = h.seat;
      }
    }
    if (!reporterSeat) return { ok: false, reason: "not_participant" };

    const accountForSeat = (seat: PlayerId, at?: number): string | null => {
      if (at !== undefined) {
        const atMoment = holderAt(holders, seat, { at });
        if (atMoment) return atMoment;
      }
      if (this.accounts[seat]) return this.accounts[seat]!;
      return holderAt(holders, seat, { seq: Number.MAX_SAFE_INTEGER });
    };

    if (request.targetKind === "player") {
      if (request.cycle !== null && (!Number.isInteger(request.cycle) || request.cycle < 1 || request.cycle > game.cycle)) {
        // i18n-ignore: API reason code
        return { ok: false, reason: "invalid" };
      }
      let targetSeat: PlayerId;
      if (request.targetBy === "body") {
        const targetBody = game.players.find((p) => p.id === request.target);
        if (!targetBody) return { ok: false, reason: "not_found" };
        if (targetBody.isBot) return { ok: false, reason: "bot_target" };
        targetSeat = targetBody.mind;
      } else {
        if (game.phase !== "ended") {
          // i18n-ignore: API reason code
          return { ok: false, reason: "invalid" };
        }
        const targetBodyId = this.body(request.target);
        const targetBody = targetBodyId ? game.players.find((p) => p.id === targetBodyId) : undefined;
        if (targetBody?.isBot) return { ok: false, reason: "bot_target" };
        targetSeat = request.target;
      }
      const targetAccountId = accountForSeat(targetSeat);
      if (!targetAccountId) return { ok: false, reason: "not_found" };
      if (targetAccountId === reporterAccountId) return { ok: false, reason: "self_report" };
      return { ok: true, targetKind: "player", targetAccountId, targetSeat, cycle: request.cycle };
    }

    // Message report: verify the reporter still holds their seat (a departed account's old seat may have been taken
    // over, infected, or added to private channels since they left, so checking the body's current visibility would
    // leak those channels), then verify readability and extract +-10m cross-channel + >=10 own-channel context.
    if (this.accounts[reporterSeat] !== reporterAccountId) return { ok: false, reason: "not_found" };
    const reporterBodyId = this.body(reporterSeat);
    const reporterBody = reporterBodyId ? game.players.find((p) => p.id === reporterBodyId) : undefined;
    if (!reporterBody) return { ok: false, reason: "not_found" };
    const scan = reportContextScan(game, reporterBody, request.channel as ChannelId, request.seq);
    let step = scan.next();
    while (!step.done) {
      const keys = step.value;
      const got = new Map<string, ChatMessage[]>();
      for (let i = 0; i < keys.length; i += 128) {
        for (const [key, page] of await this.ctx.storage.get<ChatMessage[]>(keys.slice(i, i + 128))) got.set(key, page);
      }
      if (this.unavailable || this.retired || !this.game) return { ok: false, reason: "not_found" };
      step = scan.next(got);
    }
    const found = step.value;
    if (!found) return { ok: false, reason: "not_found" };

    const senderBody = this.game.players.find((p) => p.id === found.cited.from);
    if (!senderBody) return { ok: false, reason: "not_found" };
    if (senderBody.isBot) return { ok: false, reason: "bot_target" };
    // The seat that sent it (`sender:<id>`), not the one playing the body now: a Transfer since may have moved the body
    // to another seat. A message from before that key existed falls back to the body's seat now.
    const targetSeat = (await this.ctx.storage.get<PlayerId>(senderKey(found.cited.id))) ?? senderBody.mind;
    const targetAccountId = accountForSeat(targetSeat, found.cited.at);
    if (!targetAccountId) return { ok: false, reason: "not_found" };
    if (targetAccountId === reporterAccountId) return { ok: false, reason: "self_report" };

    return {
      ok: true,
      targetKind: "message",
      targetAccountId,
      targetSeat,
      messageId: found.cited.id,
      channel: found.cited.channel,
      messageSeq: found.cited.seq,
      cycle: found.cited.cycle,
      context: found.context,
    };
  }

  /**
   * The accounts still aboard, for the sweep of stale `account_ships` rows (shipSweep.ts). Throws for a ship this
   * build can't read (#384), so the sweep leaves its rows alone.
   */
  seatAccounts(): string[] {
    if (this.unavailable) throw new Error("Ship unavailable: its snapshot can't be read by this build");
    return Object.keys(this.aboard)
      .filter((s) => this.stillAboard(s))
      .map((s) => this.aboard[s]!);
  }

  /**
   * Whether this ship is running, for the sweep of running-ships rows (#431, shipSweep.ts): a ship retired by a
   * STATE_VERSION bump, reclaimed, ended or never launched isn't. One this build can't read (#384) counts as running:
   * a later build that reads it carries on, so its row stays until its game ends.
   */
  running(): boolean {
    return this.unavailable || this.game?.phase === "playing";
  }

  /**
   * Retires this ship at the operator's request (`npm run retire-ships`, adminRoutes.ts): what a `MIN_STATE_VERSION`
   * bump does on load, without a deploy or a version change. Every account aboard is freed and the running-ships row
   * goes (D1 first, so a failure there changes nothing), then the snapshot. The record ("setup", "input:*",
   * "account:*") stays, so `onStart` keeps the room retired after eviction. Open sockets close with 4001, which sends
   * players to the lobby. A ship that isn't running (ended, never launched, already retired) is left alone. Returns
   * whether this one was retired.
   */
  async retire(): Promise<boolean> {
    if (this.retired || !this.running()) return false;
    await accountStoreFor(this.env).endShip(this.name, Date.now());
    await shipStoreFor(this.env).ended(this.name);
    await this.ctx.storage.delete("game");
    this.botDriver.stop();
    this.retired = true;
    this.unavailable = false;
    this.game = null;
    this.tokens = {};
    this.aboard = {};
    this.tokenSessions = {};
    this.ackedIds = {};
    this.noteQueues.clear();
    this.postGame.clear();
    this.postGameSaved.clear();
    this.stopRetries();
    await this.scheduleTick();
    for (const conn of this.getConnections<SeatState>()) conn.close(4001, "Ship retired");
    return true;
  }

  /**
   * Force-ends a running multiplayer ship at an admin's request (#353, `POST /api/staff/ships/retire`). Unlike the
   * operator's `retire()` (which drops the snapshot with no replay), this applies the `retire` input through `act()`:
   * no winner, no glory, no role reveal (`viewFor` sends `crew: null`), accounts freed immediately, recorded in `games`
   * with `ending: "retired"` (hidden from the public list, visible to moderators), and copied to R2 as a replay.
   */
  async staffRetire(): Promise<"retired" | "not_found"> {
    if (this.retired || this.unavailable || !this.game || this.game.phase !== "playing" || this.singlePlayer) return "not_found";
    const error = await this.act({ type: "retire" });
    if (error) return "not_found";
    return "retired";
  }

  /**
   * Leave ship (#529). During pre-selection a player's own choice: the rules leave the body unclaimed (preselection.ts
   * `leaveShip`). Afterwards a dead player's choice in single player, which has no post-game (#630); in multiplayer the
   * dead leave by submitting `postGame`. Otherwise only the developer cheat (`ALLOW_CHEATS`), which sends nothing
   * through the rules: the character stays aboard, unplayed. Either way the account is
   * freed in D1 so the lobby offers other ships, and every token for the seat goes, closing its sockets (4001 sends
   * the client to the lobby).
   */
  private async leaveShip(seat: PlayerId, by: PlayerId, hooks: ActHooks): Promise<string | null> {
    // Leaving the queue starts a cooldown on boarding another multiplayer ship (#627).
    if (this.game?.preselection) return this.leavePreselection(seat, by, hooks, this.singlePlayer ? undefined : Date.now() + JOIN_COOLDOWN_MS);
    const deadInSinglePlayer = this.singlePlayer && this.bodyState(seat)?.alive === false;
    const retiredByStaff = this.game?.ending === "retired";
    if (!this.cheatsAllowed && !deadInSinglePlayer && !retiredByStaff) return "cant_leave_ship";
    await this.freeSeat(seat);
    return null;
  }

  /** Leaves the seat during pre-selection: the body stays unclaimed for the next joiner, and the lobby hears of it. */
  private async leavePreselection(seat: PlayerId, by: PlayerId, hooks: ActHooks, cooldownUntil?: number): Promise<string | null> {
    const error = await this.act({ type: "leave", player: by }, undefined, undefined, hooks);
    if (error) return error;
    // The account goes too: the unclaimed body has no player, and a game that ends now lists nobody for it.
    delete this.accounts[seat];
    await this.freeSeat(seat, cooldownUntil);
    // The open ship has a character free again.
    await this.tellMatchmaker();
    return null;
  }

  /**
   * A moderator kicks the account off this ship (#659; sanctions.md): a standalone kick, a ban that also kicks, or a
   * site ban. A server RPC only, called after the sanction is in D1; no client message reaches it. Idempotent: a seat
   * kicked already answers `not_aboard`, so staff can retry a kick that failed half way.
   * - Pre-selection: the seat is left as by Leave ship (the body stays unclaimed), but with no join cooldown.
   * - Afterwards: the `quarantine` input (#616), unless the body is already dead or the game is over. Either way the
   *   seat is freed (every token on every device, its sockets closed with 4001, its `account_ships` row closed with no
   *   cooldown) and `accounts[seat]` stays, so the finished game and its replay still name the player. Leaving
   *   `aboard` is what keeps the kicked player out: `resume` and `stillAboard` only see seats there, so no graveyard,
   *   no post-game commentary or votes.
   */
  async kick(accountId: string): Promise<KickResult> {
    if (this.unavailable) return "unavailable";
    if (this.singlePlayer) return "single_player";
    // Any seat in `aboard`, not only `stillAboard` ones (unlike `resume` and `renameSeat`): a seat still held after the
    // game ended, or one whose body died, is freed too, so a kicked player loses the graveyard and post-game.
    const seat = Object.keys(this.aboard).find((s) => this.aboard[s] === accountId);
    if (seat === undefined || !this.game) return "not_aboard";
    const body = this.body(seat) ?? seat;
    if (this.game.phase === "playing" && this.game.preselection) {
      return (await this.leavePreselection(seat, body, {})) === null ? "kicked" : "failed";
    }
    if (this.game.phase === "playing" && this.bodyState(seat)?.alive) {
      const error = await this.act({ type: "quarantine", player: body });
      if (error) {
        logWarn("kick_failed", { roomId: this.name, code: error });
        return "failed";
      }
    }
    await this.freeSeat(seat);
    return "kicked";
  }

  /**
   * A moderator's name reset reaches this ship (#659): the `renamePlayer` input renames the body the account's seat
   * plays now, and everyone's view shows the new name at once. A server RPC only, called after D1 has the new name
   * (which the server picked and checked). Earlier inputs keep the old name, so the replay shows each name when it
   * was used.
   */
  async renameSeat(accountId: string, name: string): Promise<RenameSeatResult> {
    if (this.unavailable) return "unavailable";
    const seat = Object.keys(this.aboard).find((s) => this.aboard[s] === accountId && this.stillAboard(s));
    if (seat === undefined || !this.game || this.game.phase !== "playing") return "not_aboard";
    const error = await this.act({ type: "renamePlayer", player: seat, name });
    if (error) {
      logWarn("rename_seat_failed", { roomId: this.name, code: error });
      return "failed";
    }
    return "renamed";
  }

  /**
   * Lets the seat's account off this ship: its tokens and sockets, its per-seat reading state, and its
   * `account_ships` row. Everything in memory goes before the first await: a D1 call lets other requests in, and an
   * unclaimed body can be taken over meanwhile (#529), so the leaver's socket must already be closed by then, and
   * nothing after it may touch the seat's new holder. `cooldownUntil`: the account can't board a multiplayer ship
   * until then (#627).
   */
  private async freeSeat(seat: PlayerId, cooldownUntil?: number): Promise<void> {
    const accountId = this.aboard[seat];
    delete this.aboard[seat];
    const dropped = new Set(Object.keys(this.tokens).filter((t) => this.tokens[t] === seat));
    for (const token of dropped) {
      delete this.tokens[token];
      delete this.tokenSessions[token];
    }
    this.chatRead.delete(seat);
    this.logRead.delete(seat);
    this.notes.delete(seat);
    this.noteQueues.delete(seat);
    // Whoever takes the body over next (#529) starts with none.
    delete this.ackedIds[seat];
    for (const conn of this.seatConnections(seat)) conn.close(4001, "Left the ship");
    const keys = [chatReadKey(seat), logReadKey(seat), notesKey(seat)];
    if (accountId && this.standingChecks.delete(accountId)) keys.push(STANDING_CHECK_PREFIX + accountId);
    await this.ctx.storage.delete(keys);
    await this.persist();
    if (accountId) {
      try {
        await accountStoreFor(this.env).leaveShip(accountId, this.name, Date.now(), cooldownUntil);
      } catch (e) {
        // Carry on: `resume` finds the account no longer aboard, and the matchmaker then closes its row.
        logWarn("leave_ship_failed", { roomId: this.name, ...failure(e) });
      }
    }
  }

  /** Asks this ship's lobby to read its status again (a body left unclaimed, #529). Best effort: the next join refreshes it anyway. */
  private async tellMatchmaker(): Promise<void> {
    if (!this.language || !this.env.Matchmaker) return;
    try {
      await (await getServerByName(this.env.Matchmaker, this.language)).shipChanged(this.name);
    } catch (e) {
      logWarn("matchmaker_refresh_failed", { roomId: this.name, ...failure(e) });
    }
  }

  /** Logging out (or signing in as someone else) on a device: its seat tokens stop working and its sockets close. The account stays aboard. */
  async revokeSession(sessionKey: string): Promise<void> {
    if (this.unavailable) return this.revokeInKept(sessionKey);
    const revoked = new Set(Object.keys(this.tokenSessions).filter((t) => this.tokenSessions[t] === sessionKey));
    if (revoked.size === 0) return;
    for (const token of revoked) {
      delete this.tokens[token];
      delete this.tokenSessions[token];
    }
    await this.persist();
    for (const conn of this.getConnections<SeatState>()) {
      if (conn.state && revoked.has(conn.state.token)) conn.close(4001, "Invalid seat token");
    }
  }

  /**
   * Logging out while this build can't read the snapshot (#384): the session's tokens go from the kept snapshot
   * itself, so they don't work again once a build that reads it is deployed. `tokens` and `tokenSessions` are plain
   * fields of the wrapper, outside what the normalizers read, so this needs no reading of the game. No socket is open.
   */
  private async revokeInKept(sessionKey: string): Promise<void> {
    const stored = await this.ctx.storage.get<StoredRoom>("game");
    if (!stored) return;
    const revoked = Object.keys(stored.tokenSessions).filter((t) => stored.tokenSessions[t] === sessionKey);
    if (revoked.length === 0) return;
    for (const token of revoked) {
      delete stored.tokens[token];
      delete stored.tokenSessions[token];
    }
    await this.ctx.storage.put("game", stored);
  }

  /**
   * A seat whose account is still on this ship: while playing, any seat with a body (the dead stay aboard to read the
   * graveyard until they submit post-game, or Leave ship in single player); once ended in multiplayer, any real player
   * who hasn't submitted post-game yet (#631). Single player frees accounts at once when the game ends.
   */
  private stillAboard(seat: PlayerId): boolean {
    const body = this.bodyState(seat);
    if (!this.game || !body) return false;
    if (this.game.phase === "playing") return true;
    return this.game.phase === "ended" && this.game.ending !== "retired" && !this.singlePlayer && !body.isBot && !body.unclaimed && !this.postGame.has(seat);
  }

  /**
   * Frees accounts in D1 once they're no longer aboard: single-player end, a seat losing its body, or `force` at the
   * 48-hour reclaim (#631). In multiplayer, ended seats without a post-game submission stay held until they submit (or
   * reclaim). Calls `endShip` only when nobody is held (or `force`); otherwise frees seats one at a time. Idempotent.
   * A failure is retried after the next input if there is one (a finished game takes none), and the matchmaker's check
   * on joining (`resume`) and the daily sweep close whatever is left.
   */
  private async releaseAccounts(force = false): Promise<void> {
    const all = Object.keys(this.aboard);
    const leaving = force ? all : all.filter((s) => !this.stillAboard(s));
    if (leaving.length === 0) return;
    const store = accountStoreFor(this.env);
    const now = Date.now();
    try {
      if (force || (this.game?.phase !== "playing" && leaving.length === all.length)) {
        await store.endShip(this.name, now);
        this.aboard = {};
        return;
      }
      for (const seat of leaving) {
        await store.leaveShip(this.aboard[seat]!, this.name, now);
        delete this.aboard[seat];
      }
    } catch (e) {
      logWarn("free_accounts_failed", { roomId: this.name, ...failure(e) });
    }
  }

  /**
   * Each seat's role and character as of `game`: the ones noted already, or the moment the Mush are chosen (at launch
   * when there is no pre-selection), for the list of finished games: alpha Mush are the ones Mush then (#155). Saved
   * with the input. Null before then.
   */
  private startsAfter(game: GameState): Record<PlayerId, SeatStart> | null {
    return this.starts ?? (game.preselection ? null : seatStarts(game));
  }

  /**
   * Once the game has ended, writes its entry to the list of finished games in D1 (#155), once. The write isn't
   * atomic with the room's storage, so it is idempotent; a failure is tried again from the alarm with backoff
   * (`listRetry`), since a finished game takes no more inputs.
   */
  private async recordFinished(): Promise<void> {
    const game = this.game;
    if (this.listed || game?.phase !== "ended") return;
    const endedAt = this.endedAt ?? Date.now();
    // A launch write still under way finishes first, so it can't land after the row is deleted.
    await this.recordingShip;
    this.shipRetry.succeed();
    try {
      const setup = await this.ctx.storage.get<GameSetup>("setup");
      const included = new Map(this.postGame);
      const entry = finishedEntry(game, {
        roomId: this.name,
        language: this.language,
        singlePlayer: this.singlePlayer,
        startedAt: setup?.launchedAt ?? endedAt,
        endedAt,
        rulesVersion: setup?.rulesVersion ?? "",
        starts: this.starts ?? {},
        accounts: this.accounts,
        postGame: included,
      });
      // The running-ships row goes with the entry, in one batch (#431); a game with no entry deletes it alone.
      if (entry) await gameStoreFor(this.env).recordFinished(entry);
      else await shipStoreFor(this.env).ended(this.name);
      // Only a written `games` row holds submissions; without one there is nothing to attach them to (`hasPendingPostGame`).
      const savedPostGame: Record<string, unknown> = {};
      if (entry && !this.singlePlayer) {
        for (const [seat, sub] of included) {
          this.postGameSaved.add(seat);
          savedPostGame[postGameKey(seat)] = { ...sub, saved: true };
        }
      }
      this.listed = true;
      this.listRetry.succeed();
      if (this.replayReady) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.persist(savedPostGame);
      if (this.hasPendingPostGame()) await this.flushPostGame();
    } catch (e) {
      logWarn("list_finished_failed", { roomId: this.name, ...failure(e) });
      this.listRetry.fail();
    }
  }

  /**
   * Whether any multiplayer post-game submission hasn't been written to D1 yet (#634). Never for a game with no
   * `games` row (`hasFinishedRow`): writing would fail on every try and hold the room's storage forever.
   */
  private hasPendingPostGame(): boolean {
    if (this.singlePlayer || !this.game || this.game.ending === "retired" || !hasFinishedRow(this.game)) return false;
    for (const seat of this.postGame.keys()) {
      if (!this.postGameSaved.has(seat)) return true;
    }
    return false;
  }

  /**
   * Writes every post-game submission not yet saved to D1 (#634), one run at a time. Idempotent; a failure backs off on
   * `postGameRetry` and is tried again from the alarm. Reclaim waits until none are pending. A caller that arrives
   * during a run waits for it and then checks again, so a submission made as a run finishes isn't left behind.
   */
  private async flushPostGame(): Promise<void> {
    while (this.flushingPostGame !== null) await this.flushingPostGame;
    if (!this.hasPendingPostGame()) return;
    // Backing off after a failure: the alarm tries again when it is due.
    if (this.postGameRetry.dueAt !== null && !this.postGameRetry.due()) return;
    this.flushingPostGame = this.tryFlushPostGame().finally(() => (this.flushingPostGame = null));
    await this.flushingPostGame;
  }

  private async tryFlushPostGame(): Promise<void> {
    if (this.singlePlayer || !this.listed || this.game?.phase !== "ended") return;
    while (this.hasPendingPostGame()) {
      const pending = [...this.postGame.entries()].filter(([seat]) => !this.postGameSaved.has(seat));
      for (const [seat, sub] of pending) {
        try {
          await gameStoreFor(this.env).recordPostGame(this.name, seat, sub);
          this.postGameSaved.add(seat);
          await this.ctx.storage.put(postGameKey(seat), { ...sub, saved: true });
        } catch (e) {
          this.postGameFailures++;
          const fields = { roomId: this.name, seat, attempt: this.postGameFailures, ...failure(e) };
          if (this.postGameFailures >= POST_GAME_LOUD_AFTER) logError("post_game_save_stuck", fields);
          else logWarn("post_game_save_failed", fields);
          this.postGameRetry.fail();
          await this.scheduleTick();
          return;
        }
      }
    }
    this.postGameFailures = 0;
    this.postGameRetry.succeed();
  }

  /**
   * Writes the running-ships row (#431) after launch, without the game waiting on it: a failure is tried again from
   * the alarm with backoff (`shipRetry`). Idempotent. A game that has ended by then writes nothing: its row would
   * never be deleted.
   */
  private recordShip(): Promise<void> {
    this.recordingShip ??= this.tryRecordShip().finally(() => (this.recordingShip = null));
    return this.recordingShip;
  }

  private async tryRecordShip(): Promise<void> {
    const game = this.game;
    if (this.shipRecorded || !game) return;
    if (game.phase !== "playing") {
      this.shipRetry.succeed();
      return;
    }
    try {
      const setup = await this.ctx.storage.get<GameSetup>("setup");
      await shipStoreFor(this.env).launched(
        shipRow(game, { roomId: this.name, language: this.language, singlePlayer: this.singlePlayer, launchedAt: setup?.launchedAt ?? Date.now() }),
      );
      this.shipRecorded = true;
      this.shipRetry.succeed();
    } catch (e) {
      logWarn("record_ship_failed", { roomId: this.name, ...failure(e) });
      this.shipRetry.fail();
      await this.scheduleTick();
    }
  }

  /**
   * Once the game has ended, copies its history and moderator data to R2 (#336, #339, replayStore.ts). `replayReady`
   * is set only after every chunk, `moderation.json`, and the index are written; a failure is tried again from the
   * alarm with backoff (`replayRetry`), apart from the listing so neither outage holds up the other.
   */
  private copyReplay(): Promise<void> {
    this.copying ??= this.tryCopyReplay().finally(() => (this.copying = null));
    return this.copying;
  }

  private async tryCopyReplay(): Promise<void> {
    if (this.replayReady || this.game?.phase !== "ended") return;
    // A single-player game played without an account is never recorded (#155, #332), so nobody can ever read its replay.
    if (this.singlePlayer && this.accounts[SINGLE_PLAYER_HUMAN] === undefined) {
      this.replayReady = true;
      this.replayRetry.succeed();
      if (this.listed) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.persist();
      return;
    }
    try {
      const setup = await this.ctx.storage.get<GameSetup>("setup");
      if (!this.env.REPLAYS) throw new Error("no REPLAYS bucket bound");
      await copyReplay(this.ctx.storage, this.env.REPLAYS, {
        roomId: this.name,
        rulesVersion: setup?.rulesVersion ?? "",
        endedAt: this.endedAt ?? Date.now(),
        // Multiplayer cycles run on a clock (`nextCycleAt`); single player's end by End cycle. Not hidden information.
        realTime: !this.singlePlayer,
        starts: this.starts ?? {},
        rateLimited: this.rateLimited,
      });
      this.replayReady = true;
      this.replayRetry.succeed();
      if (this.listed) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.persist();
    } catch (e) {
      logWarn("replay_copy_failed", { roomId: this.name, ...failure(e) });
      this.replayRetry.fail();
    }
  }

  /**
   * Reclaims all Durable Object storage 48 hours after a finished game is both listed and copied to R2 (#339).
   * Frees every account still held for post-game first (#631) and verifies every R2 object (`index.json`, chunks,
   * `moderation.json`) before deleting; on failure, keeps storage and retries with backoff from the alarm.
   */
  private async reclaimStorage(): Promise<void> {
    if (this.game?.phase !== "ended" || !this.listed || !this.replayReady) {
      this.reclaim.succeed();
      return;
    }
    await this.releaseAccounts(true);
    if (this.hasPendingPostGame()) await this.flushPostGame();
    try {
      if (Object.keys(this.aboard).length > 0) throw new Error("accounts still aboard");
      if (this.hasPendingPostGame()) {
        // Every save has failed for the whole 48 hours: storage is held until one works, so say so loudly.
        logError("post_game_blocks_reclaim", { roomId: this.name, attempt: this.postGameFailures });
        throw new Error("post-game submissions pending");
      }
      if (!this.singlePlayer || this.accounts[SINGLE_PLAYER_HUMAN] !== undefined) {
        if (!this.env.REPLAYS) throw new Error("no REPLAYS bucket bound");
        await verifyReplay(this.env.REPLAYS, this.name, this.inputs);
      }
      // Before the delete, so a note write queued meanwhile can't put its key back (#591).
      this.noteQueues.clear();
      await this.ctx.storage.deleteAll();
      // The one key left: keeps the room retired after eviction, so nothing launches over the archived replay.
      await this.ctx.storage.put(RECLAIMED_KEY, true);
      this.botDriver.stop();
      this.retired = true;
      this.game = null;
      this.tokens = {};
      this.accounts = {};
      this.aboard = {};
      this.tokenSessions = {};
      this.ackedIds = {};
      this.stopRetries();
      this.chatRead.clear();
      this.logRead.clear();
      this.notes.clear();
      this.postGame.clear();
      this.postGameSaved.clear();
      for (const conn of this.getConnections<SeatState>()) conn.close(4001, "Invalid seat token");
    } catch (e) {
      logWarn("reclaim_failed", { roomId: this.name, ...failure(e) });
      this.reclaim.fail();
    }
  }

  /**
   * How full the ship is, when it stops taking crew (null once closed), and the setup it launched with (the standard
   * one if the setup it was given didn't validate, #236): lets the matchmaker catch up with a dev fill.
   */
  status(): ShipStatus {
    const seats = this.game?.config.preselection?.seats ?? 0;
    const setupId = this.game?.config.setupId ?? STANDARD_SETUP_ID;
    const players = this.game?.players ?? [];
    const unclaimed = players.filter((p) => p.unclaimed).map((p) => p.character);
    return { aboard: players.length - unclaimed.length, seats, taken: this.takenCharacters(), unclaimed, lineup: this.game?.lineup ?? [], closesAt: this.closesAt(), setupId };
  }

  /** A Random join's character (#576): one the ship offers that nobody holds (an unclaimed body's counts), or undefined. */
  private randomFreeCharacter(): CharacterId | undefined {
    const taken = this.takenCharacters();
    const free = (this.game?.lineup ?? []).filter((id) => !taken.includes(id));
    return randomFreeCharacter(free, crypto.getRandomValues(new Uint32Array(1))[0]!);
  }

  /** The characters players hold aboard (public: the picker grays them out). Unclaimed bodies' (#529) are free. */
  private takenCharacters(): CharacterId[] {
    return this.game?.players.filter((p) => !p.unclaimed).map((p) => p.character) ?? [];
  }

  /** When a ship in pre-selection reaches its deadline cycle (server ms), or null when it isn't taking crew. */
  private closesAt(): number | null {
    const game = this.game;
    const rules = game?.config.preselection;
    if (!game?.preselection || !rules || game.phase !== "playing") return null;
    return clockCycleStart(this.clockCycle + preselectionDeadline(game, rules) - game.cycle, cycleMs(this.env, game.config.cycleHours));
  }

  private async launch(seats: Seat[], tokens: Record<string, PlayerId>, overrides: ConfigOverrides, forcedRoles?: Record<PlayerId, Role>, lineup?: CharacterId[]): Promise<void> {
    const now = Date.now();
    // End cycle is for testing (only where cheats are allowed, owner, 2026-10-19) and single player. So is the cheat
    // room (#170): recorded in the overrides now, so turning the flag on or off later never adds or removes it.
    this.overrides = this.cheatsAllowed ? { ...overrides, manualCycles: true, cheatRoom: true } : overrides;
    const config = resolveConfig(this.overrides);
    this.clockCycle = clockCycle(now, cycleMs(this.env, config.cycleHours));
    const setup: GameSetup = {
      seats,
      config,
      overrides: this.overrides,
      ...(forcedRoles && { forcedRoles }),
      ...(lineup && { lineup }),
      seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
      // Its own draw, so what NPCs show from day 1 (a drone's name) says nothing of `seed` (npcs.ts).
      npcSeed: crypto.getRandomValues(new Uint32Array(1))[0]!,
      rulesVersion: this.env.RULES_VERSION,
      startCycle: cycleOfDay(this.clockCycle, config.cyclesPerDay),
      launchedAt: now,
    };
    this.game = stampEntries(startGame(setup), now);
    this.tokens = tokens;
    this.listed = false;
    this.starts = this.startsAfter(this.game);
    await this.ctx.storage.put("setup", setup);
    await this.persist();
    this.botDriver.init();
    this.botDriver.schedule();
    await this.scheduleTick();
    // Not awaited: the game never waits on D1.
    void this.recordShip();
  }

  override async onConnect(connection: Connection<SeatState>, ctx: ConnectionContext): Promise<void> {
    const token = new URL(ctx.request.url).searchParams.get("token");
    if (this.unavailable) {
      connection.close(UNAVAILABLE_CLOSE, "Ship unavailable");
      return;
    }
    const playerId = token ? this.tokens[token] : undefined;
    if (!this.game || !playerId) {
      // Expect a harmless "Network connection lost" in the wrangler log here:
      // partyserver echoes the client's close frame on a socket we already closed.
      connection.close(4001, "Invalid seat token");
      return;
    }
    const ip = clientKey(ctx.request);
    const others = [...this.getConnections<SeatState>()].filter((c) => c.id !== connection.id);
    if (overSocketCap(others, (c) => c.state?.ip, ip, this.devServer ? DEV_RATE_SCALE : 1)) {
      connection.close(TOO_MANY_SOCKETS_CLOSE, "Too many connections");
      return;
    }
    // Set before any await, so messages the client sends as soon as it opens (chat page requests, resent chat and
    // forms, read counts) are handled, and the socket counts toward the address's cap.
    connection.setState({ playerId, token: token!, ip });
    this.send(connection, { type: "build", version: this.env.RULES_VERSION ?? "dev" });
    this.sendView(connection, playerId);
    this.sendChatRead(connection, playerId);
    this.sendLogRead(connection, playerId);
    if (!this.isBotSeat(playerId)) this.send(connection, { type: "notes", notes: this.notes.get(playerId) ?? [] });
    this.sendPostGame(connection, playerId);
    // Only a flagged account waits on D1 (`checkStanding`); every other connect makes no D1 read.
    const accountId = this.singlePlayer ? undefined : this.aboard[playerId];
    if (accountId !== undefined && this.standingChecks.has(accountId) && !(await this.standingAllows(connection, accountId))) return;
    // Connecting is what counts as activity (inactivity.ts, #145).
    await this.markSeen([playerId], true);
  }

  /**
   * For a flagged account (#659): whether it may resume this ship now, as the Matchmaker's `resume` checks (not a site
   * ban, no warning to acknowledge), so a reload or a reconnect can't skip that check. Refused: the socket is closed with
   * `STANDING_CLOSE` (the view already sent is the player's own, which they had a moment ago anyway). Allowed: the flag
   * is cleared, unless a newer one was set meanwhile. A failed read lets the socket in and keeps the flag (logged), as
   * the site-ban guard does: the game never stops on D1.
   */
  private async standingAllows(connection: Connection<SeatState>, accountId: string): Promise<boolean> {
    const flaggedAt = this.standingChecks.get(accountId);
    let refused: string | null;
    try {
      refused = standingRefusal(await sanctionStoreFor(this.env).accountStanding(accountId, Date.now()), "resume");
    } catch (e) {
      logWarn("standing_check_failed", { roomId: this.name, ...failure(e) });
      return true;
    }
    if (refused) {
      connection.close(STANDING_CLOSE, refused);
      return false;
    }
    if (this.standingChecks.get(accountId) === flaggedAt) {
      this.standingChecks.delete(accountId);
      await this.ctx.storage.delete(STANDING_CHECK_PREFIX + accountId);
    }
    return true;
  }

  /**
   * A sanction that refuses resuming (a warning to acknowledge, or a site ban) was issued to this account (#659): its
   * next game socket here reads its standing from D1 before staying, until one finds it clear. Without a flag, a
   * connect makes no D1 read. A server RPC only (`enforceLive`), called after the sanction is in D1. Sockets open now
   * stay open, as before: the check is on (re)connect. Idempotent.
   */
  async checkStanding(accountId: string): Promise<CheckStandingResult> {
    if (this.unavailable) return "unavailable";
    if (this.singlePlayer) return "single_player";
    if (!Object.values(this.aboard).includes(accountId)) return "not_aboard";
    // A strictly newer stamp each time, so a check under way can't clear this flag (`standingAllows`).
    const at = Math.max(Date.now(), (this.standingChecks.get(accountId) ?? 0) + 1);
    await this.ctx.storage.put(STANDING_CHECK_PREFIX + accountId, at);
    this.standingChecks.set(accountId, at);
    return "flagged";
  }

  /**
   * Tells the rules these seats are connected now (a `seen` input with the server time), so they don't go inactive.
   * With `onlyIfNews`, only seats the rules would learn something from: an inactive one, or one not seen since this
   * clock cycle began. The rules check inactivity only at cycle changes, in whole hours, so a later sighting in the same
   * cycle changes nothing, and skipping it keeps the record to about one `seen` per seat per cycle. A seat the rules
   * haven't heard of yet (just joined) starts counting at the next cycle change anyway.
   */
  private async markSeen(seats: readonly PlayerId[], onlyIfNews = false): Promise<void> {
    const game = this.game;
    if (!game) return;
    const cycleStart = this.singlePlayer ? Number.POSITIVE_INFINITY : clockCycleStart(this.clockCycle, cycleMs(this.env, game.config.cycleHours));
    const news = (p: PlayerState) => p.inactivity !== undefined || (p.lastSeenAt !== undefined && p.lastSeenAt < cycleStart);
    const players = [...new Set(seats.map((seat) => this.bodyState(seat)))].filter(
      (p): p is PlayerState => p !== undefined && (!onlyIfNews || news(p)),
    );
    if (players.length === 0) return;
    // Only ending an inactivity changes a view (a status, maybe titles). Otherwise send nothing, so a push doesn't
    // tell everyone that somebody just came online.
    const waking = players.some((p) => p.inactivity !== undefined);
    await this.act({ type: "seen", players: players.map((p) => p.id), at: Date.now() }, undefined, waking ? undefined : null);
  }

  override async onMessage(connection: Connection<SeatState>, raw: WSMessage): Promise<void> {
    const playerId = connection.state?.playerId;
    // A ping (#587) is one fixed frame, answered before the rate limit, as the runtime will answer it once it moves to
    // `setWebSocketAutoResponse` (#476). The gate below is temporary: clients mustn't rely on it.
    if (raw === PING_FRAME) {
      if (playerId) this.pong(connection);
      return;
    }
    const by = playerId && this.body(playerId);
    if (!playerId || !by || !this.game) return;
    const { msg, reqId } = typeof raw === "string" ? parseGameEnvelope(raw) : { msg: null };
    const reply = (error: string | null) => this.reply(connection, reqId, error);
    // Malformed messages count too, so junk can't flood the room.
    if (!this.allow(this.limiter, playerId)) return reply("slow_down");
    if (!msg) return reply("malformed_message");
    if (isCheatMessage(msg) && !this.cheatsAllowed) return reply(CHEATS_DISABLED);
    if (reqId === undefined) return reply(await this.handle(msg, { connection, playerId, by, hooks: {} }));
    // Checked before anything a handler does (the chat limit, moderation). In flight first: the original's id is
    // remembered in its commit, before its save is confirmed, so a resend meanwhile waits for the real outcome.
    const key = `${playerId}:${reqId}`;
    const pending = this.inFlight.get(key);
    if (pending !== undefined) return reply(await pending);
    // A resend of an applied message is only acked.
    if (this.isRemembered(playerId, reqId)) return reply(null);
    // Set before the first await, so a resend arriving meanwhile finds it.
    let settle!: (error: string | null) => void;
    this.inFlight.set(key, new Promise((resolve) => (settle = resolve)));
    let answered = false;
    // The first answer is the one: a resend waiting on this request gets the same.
    const answer = (error: string | null) => {
      if (answered) return;
      answered = true;
      reply(error);
      settle(error);
    };
    try {
      const hooks: ActHooks = { onCommit: () => this.remember(playerId, reqId), onSaved: () => answer(null) };
      const error = await this.handle(msg, { connection, playerId, by, hooks });
      if (!error && REMEMBER_AFTER.has(msg.type)) this.remember(playerId, reqId);
      answer(error);
    } finally {
      answer("server_error");
      this.inFlight.delete(key);
    }
  }

  /** Runs one message's handler. Returns its error code, or null; never throws. */
  private async handle(msg: GameClientMessage, sender: Sender): Promise<string | null> {
    const { playerId, by, hooks } = sender;
    try {
      // The handler map is keyed by type, but TypeScript can't correlate `handlers[msg.type]` with `msg`'s own type.
      const error = isSocialMessage(msg)
        ? await this.social(playerId, by, msg, 0, hooks)
        : await (this.handlers[msg.type] as (msg: GameClientMessage, sender: Sender) => Promise<string | null | void>)(msg, sender);
      return error || null;
    } catch (e) {
      // Never silent: a chat message that failed here would otherwise just vanish from the sender's screen. The throw
      // may come after the input was saved (a handler's D1 or matchmaker call), hence "may not have gone through".
      logError("message_failed", { roomId: this.name, seat: playerId, kind: msg.type, ...snapshotFailure(e) });
      return "server_error";
    }
  }

  /**
   * Answers a message on its own connection only, never another (#587): with a `reqId`, one ack (`error` when refused);
   * without one, only a refusal, as an `error`.
   */
  private reply(connection: Connection, reqId: string | undefined, error: string | null): void {
    if (reqId !== undefined) this.send(connection, { type: "ack", id: reqId, ...(error && { error }) });
    else if (error) this.send(connection, { type: "error", message: error });
  }

  /** Answers a ping, at most once per `PING_INTERVAL_MS` per connection; extra pings are dropped silently. */
  private pong(connection: Connection): void {
    const now = Date.now();
    if (now - (this.lastPingAt.get(connection.id) ?? Number.NEGATIVE_INFINITY) < PING_INTERVAL_MS) return;
    this.lastPingAt.set(connection.id, now);
    try {
      connection.send(PONG_FRAME);
    } catch {
      // Closed, as in `send`.
    }
  }

  /** The remembered ids not yet expired, as saved: a quiet room doesn't keep old ones in its snapshot. */
  private liveAckedIds(): Record<PlayerId, AckedId[]> {
    const since = Date.now() - ACK_MEMORY_MS;
    const live: Record<PlayerId, AckedId[]> = {};
    for (const [seat, ids] of Object.entries(this.ackedIds)) {
      const kept = ids.filter((a) => a.at > since);
      if (kept.length > 0) live[seat] = kept;
    }
    return live;
  }

  /** Whether `seat` sent an accepted message with this `reqId` within `ACK_MEMORY_MS`. */
  private isRemembered(seat: PlayerId, reqId: string): boolean {
    const since = Date.now() - ACK_MEMORY_MS;
    return this.ackedIds[seat]?.some((a) => a.id === reqId && a.at > since) ?? false;
  }

  /**
   * Remembers an accepted `reqId` (#587), dropping every seat's expired ones. Called in an input's commit block, so it
   * is saved with that input; or, for `REMEMBER_AFTER` types, saved with the next write.
   */
  private remember(seat: PlayerId, reqId: string): void {
    this.ackedIds = this.liveAckedIds();
    this.ackedIds[seat] = [...(this.ackedIds[seat] ?? []), { id: reqId, at: Date.now() }].slice(-ACK_MEMORY_PER_SEAT);
  }

  /**
   * What each message that isn't social (`SOCIAL_TYPES`) does, after the rate limit and the cheat gate. Each returns an
   * error code for the sender, or nothing.
   */
  private readonly handlers: MessageHandlers = {
    leaveShip: (_msg, { playerId, by, hooks }) => this.leaveShip(playerId, by, hooks),
    postGame: (msg, { playerId, hooks }) => this.submitPostGame(playerId, msg, hooks),
    spawnBot: (msg, { playerId }) => this.spawnBots(playerId, msg.character),
    chatPage: (msg, { connection, playerId, by }) => this.sendChatPage(connection, playerId, by, msg.channel, msg.page),
    chatSearch: ({ type: _, ...filter }, { connection, playerId, by }) => this.sendChatSearch(connection, playerId, by, filter),
    // Read state (#400): stored per seat, never an input, and never answered, so a refusal, a rate limit and a count
    // that is no news look the same. Bot seats keep none.
    chatRead: async (msg, { connection, playerId }) => {
      if (this.allow(this.readLimiter, playerId) && !this.isBotSeat(playerId)) await this.raiseChatRead(playerId, msg.read, connection);
    },
    // The room log's read point (#513): the same, under the same limit.
    logRead: async (msg, { connection, playerId }) => {
      if (this.allow(this.readLimiter, playerId) && !this.isBotSeat(playerId)) await this.raiseLogRead(playerId, msg.read, connection);
    },
    note: (msg, { connection, playerId }) => this.writeNote(playerId, (notes) => applyNoteEdit(notes, msg.tab, msg.text, msg.icon), connection),
    noteDelete: (msg, { connection, playerId }) => this.writeNote(playerId, (notes) => applyNoteDelete(notes, msg.tab), connection),
    setModel: async (msg, { playerId }) => this.setModel(playerId, msg),
    clearModel: async (msg, { playerId }) => this.setModel(playerId, msg),
    action: (msg, { playerId, by, hooks }) => this.queueAction(playerId, by, msg, hooks),
    // Never acked, so no hooks.
    walk: (msg, { playerId, by }) => this.act({ ...msg, by }, undefined, this.bodyState(playerId)?.room),
    clearQueue: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    acknowledgeTransfer: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    acknowledgeConversion: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    seeAnnouncement: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    cheat: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    roleCheat: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    cheatRoom: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    // The Superkube (#170): a human's, from the cheat room only. applyKube checks both again.
    kube: async (msg, { playerId, by, hooks }) =>
      this.isBotSeat(playerId) || this.bodyState(playerId)?.room !== CHEAT_ROOM ? "not_in_cheat_room" : this.act({ ...msg, by }, undefined, undefined, hooks),
  };

  /**
   * An action bar ran out or a cycle boundary passed: tell the rules (queue.ts, `cycle`). Everything due happens in
   * time order, so after the room was down every missed cycle and bar happens as it would have. Only what is due by
   * now happens: an alarm that fires early, or for something else (a retry, or Cloudflare re-running a failed
   * handler), just sets the alarm again. Once a stray alarm ended a cycle hours early (staging, 2026-12-02).
   */
  override async onAlarm(): Promise<void> {
    while (this.game?.phase === "playing") {
      const now = Date.now();
      // A clock input failed: nothing more until its backoff is up (#607).
      if (this.clockRetry.dueAt !== null && this.clockRetry.dueAt > now) break;
      const due = nextDue(this.game);
      const boundary = this.nextCycleAt() ?? Number.POSITIVE_INFINITY;
      const bar = due !== null && due <= boundary;
      if ((bar ? due : boundary) > now) break;
      // One input for the whole boundary (#607): whoever is connected as the cycle ends was there for all of it, so
      // they are marked seen with it, and `clockCycle` moves on only when it commits.
      const seen = bar ? [] : this.connectedBodies();
      const input: Input = bar ? { type: "tick", at: due } : { type: "cycle", at: boundary, ...(seen.length > 0 && { seen }) };
      // A failed save throws out of act() after it has aborted the room, and nothing here runs after it: the room
      // resets, Cloudflare retries the failed alarm handler (a few times, with its own backoff), and the room reloaded
      // from storage applies the input then. If saves keep failing past those retries, the clock waits for the next
      // start (a connection), whose `scheduleTick` sets the alarm again. The backoff below is for prepare failures.
      const error = await this.act(input);
      if (error) {
        logError("clock_failed", { roomId: this.name, kind: input.type, code: error });
        this.clockFailed();
        break;
      }
      this.clockRetry.succeed();
      this.clockFailures = 0;
    }
    if (this.shipRetry.due()) await this.recordShip();
    if (this.listRetry.due()) await this.recordFinished();
    if (this.replayRetry.due()) await this.copyReplay();
    if (this.postGameRetry.due()) await this.flushPostGame();
    if (this.reclaim.due()) await this.reclaimStorage();
    // Always set, never compared: inside the handler getAlarm may still return the alarm now firing, which the runtime
    // deletes once the handler returns, so an early fire that did nothing would otherwise leave no alarm at all.
    await this.scheduleTick(true);
  }

  /** A clock input failed: back off, and say so once when it keeps failing. */
  private clockFailed(): void {
    this.clockRetry.fail();
    if (++this.clockFailures === CLOCK_STUCK_AFTER) logError("alarm_stuck", { roomId: this.name, attempt: this.clockFailures });
  }

  /** The bodies of everyone connected (a Transfer moves a seat's player into another body). */
  private connectedBodies(): PlayerId[] {
    const bodies = [...this.getConnections<SeatState>()].flatMap((c) => {
      const body = c.state ? this.body(c.state.playerId) : undefined;
      return body ? [body] : [];
    });
    return [...new Set(bodies)];
  }

  /** When the next cycle begins (server ms), or null in single player, where the clock doesn't change cycles. */
  private nextCycleAt(): number | null {
    return this.singlePlayer || !this.game ? null : clockCycleStart(this.clockCycle + 1, cycleMs(this.env, this.game.config.cycleHours));
  }

  /**
   * Chat, channel management, shares and plans (`SOCIAL_TYPES`), under the per-seat chat rate limit. Untrusted text:
   * rate limit, then moderate (socialModeration.ts), then let the rules decide. `playerId` is the seat, `by` its body.
   */
  private async social(
    playerId: PlayerId,
    by: PlayerId,
    msg: SocialMessage,
    /** A chat message's reply depth (`BOT_CHAT_CHAIN_DEPTH`): 0 unless a bot is replying to chat. */
    depth: number,
    /** The sender's `act()` hooks (#587); empty for bots. */
    hooks: ActHooks,
  ): Promise<string | null> {
    if (!this.game) return "no_game";
    if (!this.allow(this.chatLimiter, playerId)) {
      return "too_many_messages";
    }
    const moderated = moderateSocial(msg, by);
    if (!moderated.ok) {
      await this.recordBlocked(playerId, moderated.blocked.type, moderated.blocked.raw, moderated.blocked.reason);
      return moderated.error;
    }
    const { input } = moderated;
    // The sender's own messages this input appended (#589): chat, a thread's starter, a `shareReport` reply, an
    // announcement's entry. A Radio Piracy spoof (`as`) is posted as its target, so it is never among them.
    let own: readonly ChatMessage[] = [];
    const error = await this.act(input, moderated.raw, undefined, { ...hooks, onPosted: (posted) => (own = posted.filter((m) => m.from === by)) });
    if (error) return error;
    // The message is saved from here on, so these failures are logged, never sent back as unsent (`afterSave`).
    for (const m of own) {
      // An announcement's entry (#393, #581) wakes no bot (bots never answer one). A bots' machine line
      // (machineLines.ts) is for code to parse, not a message to answer: no router call, nobody woken.
      const machine = isMachineLine(m.text) || (input.type === "chat" && isMachineLine(input.text));
      if (m.announcement === undefined && !machine) await this.afterSave(input.type, () => this.botDriver.wakeBots(playerId, m.channel, depth));
      // Posting reads only your own message (#513): the count moves past it when everything before it was read, and
      // older unread messages stay unread. Otherwise the poster's client keeps it in its local set until the count
      // catches up.
      if (!this.isBotSeat(playerId) && (this.chatRead.get(playerId)?.[m.channel] ?? 0) >= m.seq) {
        await this.afterSave(input.type, () => this.raiseChatRead(playerId, { [m.channel]: m.seq + 1 }));
      }
    }
    return null;
  }

  /**
   * An action from a client. One with free text (a joke, `hasActionText`) is untrusted like chat: the chat rate limit,
   * then moderation (socialModeration.ts), then the rules; what moderation changed or refused is kept for moderators.
   */
  private async queueAction(playerId: PlayerId, by: PlayerId, msg: Extract<GameClientMessage, { type: "action" }>, hooks: ActHooks): Promise<string | null> {
    if (!hasActionText(msg.action)) return this.act({ ...msg, by, at: Date.now() }, undefined, undefined, hooks);
    if (!this.allow(this.chatLimiter, playerId)) return "too_many_messages";
    const moderated = moderateActionText(msg.action);
    if (!moderated.ok) {
      await this.recordBlocked(playerId, moderated.blocked.type, moderated.blocked.raw, moderated.blocked.reason);
      return moderated.error;
    }
    return this.act({ type: "action", action: moderated.action, by, at: Date.now() }, moderated.raw, undefined, hooks);
  }

  /**
   * One message from `seat` under `limiter` (scaled up on a dev server). A rejection is counted in memory and saved with
   * the next change, so spam doesn't cost a write each. Moderators see the count, never the messages.
   */
  private allow(limiter: RateLimiter, seat: PlayerId): boolean {
    if (limiter.allow(seat, Date.now(), this.devServer ? DEV_RATE_SCALE : 1)) return true;
    countRateLimited(this.rateLimited, seat, this.accounts[seat] ?? null);
    return false;
  }

  /** Keeps text moderation refused, for moderators (the record's "blocked:<seq>"). */
  private async recordBlocked(seat: PlayerId, type: BlockedText["type"], raw: string, reason: BlockedText["reason"]): Promise<void> {
    const blocked: BlockedText = { at: Date.now(), by: seat, type, raw, reason };
    await this.ctx.storage.put(blockedKey(this.blocked++), blocked);
  }

  /**
   * The player's own model key (BYOK, #216): single player only, from the human seat. Kept only in the gate's
   * memory, never in the game, its record, a view or a log; the dev key (if any) comes back when it's cleared.
   * Returns an error code, or null.
   */
  private setModel(playerId: PlayerId, msg: Extract<GameClientMessage, { type: "setModel" | "clearModel" }>): string | null {
    if (!this.singlePlayer || playerId !== SINGLE_PLAYER_HUMAN) return "not_single_player";
    this.botDriver.setCredentials(msg.type === "setModel" ? playerModelCredentials(msg.provider, msg.model, msg.apiKey) : null);
    return null;
  }

  override async onClose(connection: Connection<SeatState>): Promise<void> {
    this.lastPingAt.delete(connection.id);
    const playerId = connection.state?.playerId;
    if (!playerId) return;
    if (this.seatConnections(playerId, connection).length > 0) return;
    // The key lives only while its player is connected; the client sends it again on reconnect.
    if (this.singlePlayer && playerId === SINGLE_PLAYER_HUMAN) this.botDriver.dropCredentials();
  }

  /**
   * The only place the game changes. Applies the input, then records it with the new snapshot. Returns an error code,
   * or null on success. With `room`, only the views of people in that room are sent again (a walk changes no one
   * else's); with null, none are.
   *
   * Invariants (server/CLAUDE.md, "`act()` invariants"):
   * - No await between reading `this.game` and committing: anything async (a join's `account:` read) comes first, or
   *   two interleaved calls would build on the same game and one would be lost.
   * - Prepare has no side effects: the next state, its stamps, chat outbox, starts, `endedAt`, full view, history step,
   *   record entries and bot memories are all computed before anything on `this` changes. A throw there is local: it
   *   logs `act_prepare_failed` and returns `server_error`, and no socket, queue or storage is touched.
   * - `this` changes only in one synchronous commit block (with `onCommit`), right before `persist()`.
   * - Only a `persist()` failure aborts the room (`ctx.abort`), since memory may then be ahead of storage; nothing after
   *   it runs. `onSaved` runs once the input is saved, before any view is sent.
   *
   * `joinAccount` is the account taking the seat of a `join` (passed in, never read from uncommitted `accounts`).
   */
  private async act(
    input: Input,
    raw?: string,
    room?: string | null,
    {
      joinAccount,
      onCommit,
      onSaved,
      onPosted,
    }: {
      joinAccount?: string;
      onCommit?: () => void;
      onSaved?: () => void;
      /** In the commit block: the player messages the input appended, in order (none for most inputs). */
      onPosted?: (posted: readonly ChatMessage[]) => void;
    } = {},
  ): Promise<string | null> {
    if (!this.game) return "no_game";
    let next;
    try {
      // The one await, before the game is read: whether the seat already has a first account (a takeover, #531).
      const takeover = input.type === "join" && joinAccount !== undefined && (await this.ctx.storage.get(accountKey(input.seat.id))) !== undefined;
      if (!this.game) return "no_game";
      next = this.prepare(this.game, input, raw, joinAccount, takeover);
    } catch (e) {
      logError("act_prepare_failed", { roomId: this.name, kind: input.type, ...snapshotFailure(e) });
      return "server_error";
    }
    if (!next.ok) return next.error;
    const beforePhase = this.game.phase;
    const beforePostGame = this.singlePlayer
      ? null
      : new Set([...this.getConnections<SeatState>()].map((c) => c.state?.playerId).filter((s): s is PlayerId => s !== undefined && this.canSeePostGame(s)));
    // Commit: synchronous, and nothing on `this` changed before it.
    this.game = next.game;
    // The clock's cycle moves with the cycle input, never apart from it (#607).
    if (input.type === "cycle") this.clockCycle++;
    this.starts = next.starts;
    this.endedAt = next.endedAt;
    this.lastFull = next.full;
    this.inputs = next.seq + 1;
    onCommit?.();
    onPosted?.(next.posted);
    try {
      await this.persist(next.entries, next.deletes, next.memories);
    } catch (e) {
      // Memory is ahead of storage: reset the room, so it reloads what was saved. Nothing after this runs.
      logError("persist_failed", { roomId: this.name, kind: input.type, ...snapshotFailure(e) });
      this.ctx.abort("persist_failed");
      throw e;
    }
    // The input is saved, so it happened: each step from here on fails on its own (logged), so one failure can't skip
    // the bots or the alarm after it.
    const kind = input.type;
    if (onSaved) await this.afterSave(kind, onSaved);
    if (room !== null) await this.afterSave(kind, () => this.broadcastViews(room));
    if (beforePostGame) await this.afterSave(kind, () => this.notifyPostGameAfterAct(beforePhase, beforePostGame));
    if (input.type === "toggleCheckbox") await this.afterSave(kind, () => this.sendChatEdit(input.channel, input.seq));
    // Saved with the next input; until then a restart only repeats an idempotent write.
    await this.afterSave(kind, () => this.releaseAccounts());
    await this.afterSave(kind, () => this.recordFinished());
    await this.afterSave(kind, () => this.copyReplay());
    await this.afterSave(kind, () => this.botDriver.schedule());
    await this.afterSave(kind, () => this.scheduleTick());
    return null;
  }

  /**
   * Everything `act` commits for `input` applied to `before`, without changing anything on `this` (`applyInput`
   * clones the state, and the stamps and outbox change only that clone). May throw.
   */
  private prepare(before: GameState, input: Input, raw: string | undefined, joinAccount: string | undefined, takeover: boolean) {
    const firstChatId = before.nextChatId;
    const result = applyInput(before, input);
    if (!result.ok) return { ok: false as const, error: result.error };
    // One time for the stamps and the record, so a rebuild stamps the same (rebuildGame).
    const now = Date.now();
    const game = stampEntries(result.state, now);
    // Sealed chat pages are stored beside the snapshot, in the same write (#355, chat.ts `pushChat`).
    const outbox = takeChatOutbox(game);
    const starts = this.startsAfter(game);
    const endedAt = this.endedAt ?? (game.phase === "ended" ? now : null);
    // The player messages the input appended (`chat`, a thread's starter, a reply appended by `shareReport`). A new
    // message is always still in `game.chat`: sealing a page only moves out the ones before it.
    const posted = game.chat.filter((m) => m.id >= firstChatId && m.from !== null);
    const chatId = posted[0]?.id;
    const full = fullViewFor(game, starts);
    const oldStarts = this.starts;
    const history = historyStep(this.lastFull, () => fullViewFor(before, oldStarts), full, input.type === "cycle", this.build);
    const recorded: RecordedInput = { at: now, input, ...(raw !== undefined && { raw }), ...(chatId !== undefined && { chatId }), history };
    const seq = this.inputs;
    const entries: Record<string, unknown> = { [inputKey(seq)]: recorded };
    if (input.type === "join" && joinAccount !== undefined) {
      // The seat's first account is `account:<seat>` for good; a later one (a takeover, #529) is a `holder:` entry (#531).
      if (takeover) entries[holderKey(seq)] = { seat: input.seat.id, accountId: joinAccount, at: now };
      else entries[accountKey(input.seat.id)] = joinAccount;
    }
    for (const m of posted) {
      const seat = before.players.find((p) => p.id === m.from)?.mind;
      if (seat !== undefined) entries[senderKey(m.id)] = seat;
    }
    for (const { channel, page, messages } of outbox.sealed) entries[chatPageKey(channel, page)] = messages;
    const deletes = outbox.dropped.flatMap(({ channel, pages }) => Array.from({ length: pages }, (_, page) => chatPageKey(channel, page)));
    // Each bot's memory is taken once, here, and saved with the game (#440).
    const memories = this.botDriver.memories();
    return { ok: true as const, game, starts, endedAt, full, seq, entries, deletes, memories, posted };
  }

  /**
   * One step after an input is saved. A failure is logged, never reported to the sender as unsent: they would send it
   * again and post it twice.
   */
  private async afterSave(kind: string, step: () => unknown): Promise<void> {
    try {
      await step();
    } catch (e) {
      logError("after_save_failed", { roomId: this.name, kind, ...snapshotFailure(e) });
    }
  }

  /**
   * Records a `dropQueues` input for the actions the load dropped (#384, docs/plans/archive/normalize-state.md "The action queue"), so the record still rebuilds the
   * stored state. It isn't applied: `normalizeGame` has already done the same thing. It carries the view as loaded,
   * with no change, and is saved with the snapshot in one write. Nobody is told; they press again.
   */
  private async recordDropped(): Promise<void> {
    if (!this.game) return;
    const full = fullViewFor(this.game, this.starts);
    const history = historyStep(this.lastFull, () => full, full, false, this.build);
    this.lastFull = full;
    const recorded: RecordedInput = { at: Date.now(), input: { type: "dropQueues" }, history };
    await this.persist({ [inputKey(this.inputs++)]: recorded });
  }


  /** The post-game jobs the alarm retries (and the running-ships row): the alarm is set for the earliest due. */
  private retries(): Backoff[] {
    return [this.shipRetry, this.listRetry, this.replayRetry, this.postGameRetry, this.reclaim];
  }

  /** The room is retired or reclaimed: nothing is retried. */
  private stopRetries(): void {
    for (const r of [...this.retries(), this.clockRetry]) r.succeed();
    this.clockFailures = 0;
  }

  /** One alarm, for the earliest action bar to run out, the next cycle, or post-game retries/cleanup. An alarm survives the room being evicted from memory. */
  private async scheduleTick(force = false): Promise<void> {
    const earliest = (times: (number | null)[]) =>
      times.reduce<number | null>((a, b) => (a === null ? b : b === null ? a : Math.min(a, b)), null);
    const bar = this.game ? nextDue(this.game) : null;
    const cycle = this.game?.phase === "playing" ? this.nextCycleAt() : null;
    // A failed clock input waits out its backoff (#607); nothing on the clock once the game is over.
    const clock = earliest([bar, cycle]);
    const due = earliest([clock === null ? null : Math.max(clock, this.clockRetry.dueAt ?? 0), ...this.retries().map((r) => r.dueAt)]);
    if (due === null) await this.ctx.storage.deleteAlarm();
    else if (force || (await this.ctx.storage.getAlarm()) !== due) await this.ctx.storage.setAlarm(due);
  }

  /** The body a seat plays now (rules: mind.ts); a Transfer moves it. */
  private body(seat: PlayerId): PlayerId | undefined {
    return this.game ? bodyOf(this.game, seat) : undefined;
  }

  /** Sends every connection its view, or with `room`, only those of people in that room. */
  private broadcastViews(room?: string): void {
    for (const conn of this.getConnections<SeatState>()) {
      const playerId = conn.state?.playerId;
      if (!playerId) continue;
      if (room !== undefined && this.bodyState(playerId)?.room !== room) continue;
      // One view that fails to build must not keep everyone after it in the loop from getting theirs.
      try {
        this.sendView(conn, playerId);
      } catch (e) {
        logError("view_failed", { roomId: this.name, seat: playerId, ...snapshotFailure(e) });
      }
    }
  }

  /**
   * A checklist ticked on a message no view carries any more (two or more pages back, #355): its ticks go to every
   * connection whose body reads the channel, for a copy the client fetched. A message still in the state is in the
   * views just sent.
   */
  private sendChatEdit(channel: ChannelId, seq: number): void {
    const game = this.game;
    const mark = game?.chatMarks[chatMarkKey(channel, seq)];
    if (!game || !mark || game.chat.some((m) => m.channel === channel && m.seq === seq)) return;
    const msg: GameServerMessage = { type: "chatEdit", channel, seq, mark: { tasks: [...mark.tasks], checked: [...mark.checked] } };
    for (const conn of this.getConnections<SeatState>()) {
      const seat = conn.state?.playerId;
      const body = seat && this.bodyState(seat);
      if (body && (body.alive || !isRoomChannel(channel)) && inReadableBounds(readableFrom(game, body).get(channel), seq)) this.send(conn, msg);
    }
  }

  /**
   * Answers a `chatPage` (#355): the access check (`chatPageSource`, for the body the seat plays now) comes before any
   * storage read, and `chatPageView` checks again after it. Every refusal is the same error. Not an input: nothing is
   * recorded and no view changes.
   */
  private async sendChatPage(conn: Connection, seat: PlayerId, by: PlayerId, channel: ChannelId, page: number): Promise<void> {
    if (!this.allow(this.pageLimiter, seat)) {
      this.send(conn, { type: "error", message: "too_many_messages" });
      return;
    }
    const source = this.game ? chatPageSource(this.game, by, channel, page) : null;
    const stored = source === "stored" ? await this.ctx.storage.get<ChatMessage[]>(chatPageKey(channel, page)) : undefined;
    // Not the channel: a private channel's existence is hidden.
    if (source === "stored" && !stored) logWarn("chat_page_missing", { roomId: this.name, page });
    // The body again: a Transfer may have moved the seat while storage was read.
    const body = this.body(seat);
    const messages = this.game && body ? chatPageView(this.game, body, channel, page, stored) : null;
    this.send(conn, messages ? { type: "chatPage", channel, page, messages } : { type: "error", message: CHAT_PAGE_UNAVAILABLE });
  }

  /**
   * Answers a `chatSearch` (#617, chatSearch.ts), echoing its whole filter (query and author, #619). The scan copies the pages held in the state before the first read,
   * so a page sealing meanwhile is neither lost nor read twice; stored pages are read in rounds, 128 keys a call. The
   * hits are then checked again for the body the seat plays now (`chatSearchResults`). Not an input: nothing is
   * recorded and no view changes. The only error is the rate limit (a bad query fails to parse).
   */
  private async sendChatSearch(conn: Connection, seat: PlayerId, by: PlayerId, filter: ChatSearchFilter): Promise<void> {
    if (!this.allow(this.searchLimiter, seat)) {
      this.send(conn, { type: "error", message: "too_many_searches" });
      return;
    }
    const body = this.game?.players.find((p) => p.id === by);
    // No body, no channels: the same empty answer as a search that found nothing.
    let candidates: ChatMessage[] = [];
    if (this.game && body) {
      const scan = chatSearchScan(this.game, body, filter);
      let step = scan.next();
      while (!step.done) {
        const keys = step.value;
        const got = new Map<string, ChatMessage[]>();
        for (let i = 0; i < keys.length; i += 128) {
          for (const [key, page] of await this.ctx.storage.get<ChatMessage[]>(keys.slice(i, i + 128))) got.set(key, page);
        }
        step = scan.next(got);
      }
      candidates = step.value;
    }
    // The body again: a Transfer may have moved the seat while storage was read.
    const now = this.body(seat);
    const { hits, more } = this.game && now ? chatSearchResults(this.game, now, candidates) : { hits: [], more: false };
    this.send(conn, { type: "chatSearch", ...filter, hits, more });
  }

  /** A seat's open connections, except `except`. */
  private seatConnections(seat: PlayerId, except?: Connection): Connection<SeatState>[] {
    return [...this.getConnections<SeatState>()].filter((c) => c.state?.playerId === seat && c.id !== except?.id);
  }

  /** Sends `msg` to every connection of `seat` except `except` (the sender), never to another seat. */
  private sendToSeat(seat: PlayerId, msg: GameServerMessage, except?: Connection): void {
    for (const conn of this.seatConnections(seat, except)) this.send(conn, msg);
  }

  /** A seat played by a bot (`isBot` is the mind's, so it follows a Transfer). */
  private isBotSeat(seat: PlayerId): boolean {
    return !!this.game?.players.find((p) => p.mind === seat)?.isBot;
  }

  /** The body a seat plays now. */
  private bodyState(seat: PlayerId): PlayerState | undefined {
    const by = this.body(seat);
    return by === undefined ? undefined : this.game?.players.find((p) => p.id === by);
  }

  /** Sends a seat's read counts (#400) for the channels its body reads now, to one connection: on connect, after the view. */
  private sendChatRead(conn: Connection, seat: PlayerId): void {
    const body = this.bodyState(seat);
    if (this.game && body && !this.isBotSeat(seat)) this.send(conn, { type: "chatRead", read: chatReadFor(this.game, body, this.chatRead.get(seat) ?? {}) });
  }

  /**
   * Raises a seat's read counts (#400) by `incoming` (`mergeChatRead`: only channels its body reads now, clamped, only
   * up), dropping deleted channels (`pruneChatRead`). When any rose, they are saved and sent to the seat's connections,
   * except `except` (the sender, which is never answered). Never to another seat. Synchronous up to the write, so the
   * body can't change in between.
   */
  private async raiseChatRead(seat: PlayerId, incoming: ChatRead, except?: Connection): Promise<void> {
    const body = this.bodyState(seat);
    if (!this.game || !body) return;
    const { read, raised } = mergeChatRead(this.game, body, pruneChatRead(this.game, this.chatRead.get(seat) ?? {}), incoming);
    if (Object.keys(raised).length === 0) return;
    this.chatRead.set(seat, read);
    const msg: GameServerMessage = { type: "chatRead", read: chatReadFor(this.game, body, read) };
    this.sendToSeat(seat, msg, except);
    await this.ctx.storage.put(chatReadKey(seat), read);
  }

  /** Sends the seat's per-scope room log read counts to one connection (#513, `logReadFor`), after the view. */
  private sendLogRead(conn: Connection<SeatState>, seat: PlayerId): void {
    const body = this.bodyState(seat);
    if (!this.game || !body || this.isBotSeat(seat)) return;
    const record = logReadFor(this.logRead.get(seat), this.game, body);
    this.send(conn, { type: "logUnread", read: record.read });
  }

  /**
   * Raises a seat's room log read counts for its current readable scopes (#513, `mergeLogRead`: clamped, only up).
   * When any scope rose, it is saved and sent to the seat's other connections, never the sender's and never another seat.
   */
  private async raiseLogRead(seat: PlayerId, incoming: Readonly<LogReadMap>, except: Connection): Promise<void> {
    const body = this.bodyState(seat);
    if (!this.game || !body) return;
    const current = logReadFor(this.logRead.get(seat), this.game, body);
    const { record, raised } = mergeLogRead(this.game, body, current, incoming);
    if (Object.keys(raised).length === 0) return;
    this.logRead.set(seat, record);
    const msg: GameServerMessage = { type: "logUnread", read: record.read };
    this.sendToSeat(seat, msg, except);
    await this.ctx.storage.put(logReadKey(seat), record);
  }

  /**
   * Changes a seat's private notes (#503: `applyNoteEdit` sets a tab, `applyNoteDelete` removes one), saves them and
   * sends them to the seat's other connections, never the sender's (it has them) and never another seat. Bot seats keep
   * none. No moderation: only the writer ever sees them. Last write wins across a seat's devices. Returns an error
   * code, or null when stored. One seat's writes run one at a time, in the order they arrived (#591).
   */
  private writeNote(seat: PlayerId, change: (notes: readonly Note[]) => Note[] | null, from: Connection): Promise<string | null> {
    if (this.isBotSeat(seat)) return Promise.resolve(NOTE_REFUSED);
    let queue = this.noteQueues.get(seat);
    if (!queue) this.noteQueues.set(seat, (queue = { tail: Promise.resolve() }));
    const q = queue;
    const result = q.tail.then(() => this.applyNote(seat, change, from, q));
    // A failed write doesn't hold up the next one; the last to settle drops the queue.
    const tail: Promise<void> = result.then(
      () => this.dropNoteQueue(seat, q, tail),
      () => this.dropNoteQueue(seat, q, tail),
    );
    q.tail = tail;
    return result;
  }

  private dropNoteQueue(seat: PlayerId, q: { tail: Promise<void> }, tail: Promise<void>): void {
    if (q.tail === tail && this.noteQueues.get(seat) === q) this.noteQueues.delete(seat);
  }

  /**
   * One queued note write: saved first, then memory and the seat's other connections, so a failed put changes nothing
   * (#591). `q` is the queue it was made in; once the seat or the room's storage is gone (`freeSeat`, `retire`,
   * `reclaimStorage`), that queue is no longer the seat's and the write is dropped.
   */
  private async applyNote(seat: PlayerId, change: (notes: readonly Note[]) => Note[] | null, from: Connection, q: object): Promise<string | null> {
    if (this.noteQueues.get(seat) !== q) return NOTE_REFUSED;
    if (!this.allow(this.noteLimiter, seat)) return "slow_down";
    const notes = change(this.notes.get(seat) ?? []);
    if (!notes) return NOTE_REFUSED;
    await this.ctx.storage.put(notesKey(seat), notes);
    if (this.noteQueues.get(seat) !== q) return NOTE_REFUSED;
    this.notes.set(seat, notes);
    const msg: GameServerMessage = { type: "notes", notes };
    this.sendToSeat(seat, msg, from);
    return null;
  }

  /**
   * Whether `seat` may see post-game commentary and upvote counts (#630): multiplayer only, non-bot and non-unclaimed,
   * dead while playing (after pre-selection) or anyone once the game has ended. Never a living seat while playing.
   */
  private canSeePostGame(seat: PlayerId): boolean {
    if (this.singlePlayer || !this.game || this.game.ending === "retired") return false;
    const body = this.bodyState(seat);
    if (!body || body.isBot || body.unclaimed) return false;
    return this.game.phase === "ended" || (!this.game.preselection && !body.alive);
  }

  /** Sends the post-game standing to one connection if its seat is allowed to see it (#630). */
  private sendPostGame(conn: Connection, seat: PlayerId): void {
    if (!this.game || !this.canSeePostGame(seat)) return;
    this.send(conn, { type: "postGame", ...postGameViewFor(this.game, seat, this.postGame) });
  }

  /** Sends the post-game standing to every connected eligible seat, except `exceptSeat` if given. */
  private broadcastPostGame(exceptSeat?: PlayerId): void {
    if (this.singlePlayer || !this.game) return;
    for (const conn of this.getConnections<SeatState>()) {
      const seat = conn.state?.playerId;
      if (seat && seat !== exceptSeat && this.canSeePostGame(seat)) this.sendPostGame(conn, seat);
    }
  }

  /**
   * After an input commits, sends `postGame` to seats that just became eligible (died, or the game ended). Never on a
   * Transfer while playing: a message right after one would reveal it to the dead.
   */
  private notifyPostGameAfterAct(beforePhase: GameState["phase"], beforeEligible: ReadonlySet<PlayerId>): void {
    if (this.singlePlayer || !this.game) return;
    if (beforePhase !== "ended" && this.game.phase === "ended") {
      this.broadcastPostGame();
      return;
    }
    for (const conn of this.getConnections<SeatState>()) {
      const seat = conn.state?.playerId;
      if (seat && !beforeEligible.has(seat) && this.canSeePostGame(seat)) this.sendPostGame(conn, seat);
    }
  }

  /**
   * One final post-game submission per player (#630, #631): multiplayer only, for dead players while the game runs
   * (replacing `leaveShip` for the dead) or for anyone once the game has ended. Submitting always frees the seat's
   * account and closes its sockets with 4001 so the player returns to the lobby. Commentary is moderated like chat;
   * upvotes target other seats with a player (stored by mind, so they follow a Transfer).
   */
  private async submitPostGame(seat: PlayerId, msg: Extract<GameClientMessage, { type: "postGame" }>, hooks: ActHooks): Promise<string | null> {
    if (!this.game) return "no_game";
    if (this.singlePlayer) return "not_multiplayer";
    if (this.game.ending === "retired") return "cant_submit_post_game";
    const body = this.bodyState(seat);
    if (!body || body.isBot || body.unclaimed) return "cant_submit_post_game";
    if (this.game.phase === "playing" && (this.game.preselection || body.alive)) return "cant_submit_post_game";
    if (this.postGame.has(seat)) return "already_submitted";
    if (msg.upvotes.length > MAX_POST_GAME_UPVOTES) return "invalid_upvote";
    const upvoteMinds: PlayerId[] = [];
    for (const targetId of msg.upvotes) {
      const target = this.game.players.find((p) => p.id === targetId);
      if (!target || target.isBot || target.unclaimed || target.mind === seat) return "invalid_upvote";
      if (upvoteMinds.includes(target.mind)) return "invalid_upvote";
      upvoteMinds.push(target.mind);
    }
    let commentary: string | null = null;
    if (msg.commentary.trim() !== "") {
      const mod = moderateChat(
        msg.commentary,
        undefined,
        { length: MAX_POST_GAME_COMMENTARY_LENGTH, lines: MAX_POST_GAME_COMMENTARY_LINES },
        { keepSafeLinks: true },
      );
      if (!mod.ok) {
        await this.recordBlocked(seat, "postGame", msg.commentary, mod.reason);
        return mod.reason;
      }
      commentary = mod.text;
    }
    const submission: PostGameSubmission = { commentary, upvotes: upvoteMinds };
    this.postGame.set(seat, submission);
    try {
      await this.ctx.storage.put(postGameKey(seat), submission);
    } catch (e) {
      this.postGame.delete(seat);
      throw e;
    }
    hooks.onSaved?.();
    this.broadcastPostGame(seat);
    if (this.listed) await this.flushPostGame();
    await this.freeSeat(seat);
    return null;
  }

  /** `playerId` is the seat; it gets its current body's view. */
  private sendView(conn: Connection, playerId: PlayerId): void {
    const by = this.body(playerId);
    if (!this.game || !by) return;
    const body = this.bodyState(playerId);
    const comatose = this.game.phase === "playing" && body !== undefined && isComatose(this.game, body);
    const msg: GameServerMessage = {
      type: "view",
      view: viewFor(this.game, by),
      cheatsAllowed: this.cheatsAllowed,
      botSpawning: this.devServer && this.cheatsAllowed && this.game.preselection,
      now: Date.now(),
      nextCycleAt: comatose ? null : this.nextCycleAt(),
      botsPaused: comatose ? null : this.botDriver.paused(),
    };
    this.send(conn, msg);
  }

  /**
   * Saves the snapshot, plus any record entries and chat pages, in one atomic write so they can't disagree. `deletes`
   * (a deleted private channel's pages) are issued in the same turn with no await between, so storage commits them
   * with it.
   */
  private async persist(entries: Record<string, unknown> = {}, deletes: readonly string[] = [], memories: Record<string, unknown> = this.botDriver.memories()): Promise<void> {
    if (!this.game) return;
    const { config: _, ...game } = this.game;
    const stored: StoredRoom = {
      version: STATE_VERSION,
      game,
      overrides: this.overrides,
      tokens: this.tokens,
      inputs: this.inputs,
      rateLimited: this.rateLimited,
      clockCycle: this.clockCycle,
      modelCalls: this.botDriver.modelCalls,
      singlePlayer: this.singlePlayer,
      accounts: this.accounts,
      aboard: this.aboard,
      tokenSessions: this.tokenSessions,
      ...(this.language !== null && { language: this.language }),
      ...(this.starts !== null && { starts: this.starts }),
      listed: this.listed,
      shipRecorded: this.shipRecorded,
      ...(this.endedAt !== null && { endedAt: this.endedAt }),
      replayReady: this.replayReady,
      ...(this.reclaim.dueAt !== null && { reclaimAt: this.reclaim.dueAt }),
      ackedIds: this.liveAckedIds(),
    };
    const writes: Promise<unknown>[] = [];
    // Storage deletes at most 128 keys a call.
    for (let i = 0; i < deletes.length; i += 128) writes.push(this.ctx.storage.delete(deletes.slice(i, i + 128)));
    // Each bot's memory goes in the same put as the game (#440), so the two can't disagree after a crash.
    writes.push(this.ctx.storage.put({ ...entries, ...memories, game: stored }));
    await Promise.all(writes);
  }

  /**
   * The one place a message goes out. A socket that closed or errored (say mid-await, after the input was saved) throws
   * on send; that is ignored here, as partyserver does, so the steps after a save always run.
   */
  private send(connection: Connection, msg: GameServerMessage): void {
    try {
      connection.send(JSON.stringify(msg));
    } catch {
      // Closed: it gets nothing more.
    }
  }
}
