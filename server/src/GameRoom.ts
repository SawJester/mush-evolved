// One authoritative game. Wraps the pure rules from @mush2/shared and sends
// each connection only the PlayerView for its own seat. Records every accepted
// input so the game can be replayed after it ends (docs/rules/rules-design.md, "Replays").

import { Server, getServerByName, type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import {
  applyInput,
  parseGameMessage,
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
  bodyOf,
  CHEAT_ROOM,
  nextDue,
  CHARACTERS,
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
  readChannels,
  isComatose,
  chatReadFor,
  mergeChatRead,
  pruneChatRead,
  logReadFor,
  presentLogRead,
  raiseLogRead,
  type LogRead,
  applyNoteEdit,
  cleanNotes,
  type Note,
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
import { finishedEntry, gameStoreFor } from "./gameStore.ts";
import { shipRow, shipStoreFor } from "./shipStore.ts";
import { clockCycle, clockCycleStart, cycleMs, cycleOfDay } from "./cycleClock.ts";
import { devModelCredentials, playerModelCredentials } from "./model.ts";
import { RateLimiter } from "./rateLimit.ts";
import { hasActionText, moderateActionText, moderateSocial } from "./socialModeration.ts";
import { Backoff } from "./backoff.ts";
import { copyReplay, verifyReplay } from "./replayStore.ts";
import { countRateLimited, loadRateLimited } from "./seatHolders.ts";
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
}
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
/** How often, at most, connected seats' room log read state is saved while they stay connected (#513). */
const LOG_LIVE_SAVE_MS = 60_000;
/** Where a seat's private notes are kept (#503): the same storage, outside the snapshot, the record and every view. */
const NOTES_PREFIX = "notes:";
const notesKey = (seat: PlayerId) => `${NOTES_PREFIX}${seat}`;
/** The one refusal for a `note` the rules of notes.ts don't allow (a gap, a 17th tab). */
const NOTE_REFUSED = "note_refused";

/** A dev server (`DEV_SERVER`) allows this many times the usual message rate, so testing and scripted clients don't trip it. */
export const DEV_RATE_SCALE = 10;

/** A finished game whose entry in the list (#155) couldn't be written is tried again after this, doubling up to the max. */
const LIST_RETRY_MS = 60_000;
const LIST_RETRY_MAX_MS = 60 * 60_000;
/** The same for its history's copy to R2 (#336). */
const REPLAY_RETRY_MS = 60_000;
const REPLAY_RETRY_MAX_MS = 60 * 60_000;
/** How long after a finished game is both listed (#155) and in R2 (#336) before its room storage is deleted (#339). */
export const RECLAIM_DELAY_MS = 48 * 60 * 60_000;
/** A finished game whose room storage couldn't be deleted is tried again after this, doubling up to the max. */
const RECLAIM_RETRY_MS = 60_000;
const RECLAIM_RETRY_MAX_MS = 60 * 60_000;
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
  /** The seats in `accounts` whose `account_ships` row is still open; freed when the body dies or the game ends. */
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

/** Close code for a ship whose snapshot this build can't read (#384): kept for a later build, distinct from 4001. */
const UNAVAILABLE_CLOSE = 4002;

/** Zero-padded so keys list in order. */
const inputKey = (seq: number) => `input:${String(seq).padStart(9, "0")}`;
const blockedKey = (seq: number) => `blocked:${String(seq).padStart(9, "0")}`;

/** The record's seat-to-account entry (#292). */
const accountKey = (seat: PlayerId) => `account:${seat}`;
/** The record's takeover entry (#531), keyed by its `join` input's seq like `inputKey`, so takeovers list in order. */
const holderKey = (seq: number) => `holder:${String(seq).padStart(9, "0")}`;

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
  closesAt: number | null;
  setupId: string;
}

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
  private inputs = 0;
  private rateLimited: RateLimitCount[] = [];
  private clockCycle = 0;
  private blocked = 0;
  /** Cycles end only by End cycle, never on the clock. */
  private singlePlayer = false;
  /** How this game's config differs from `DEFAULT_CONFIG` (`resolveConfig`). */
  private overrides: ConfigOverrides = {};
  /** The pre-selection launch `join` started, so a second join waits for it instead of launching again. */
  private launching: Promise<void> | null = null;
  /** Per seat, so a second device on the seat doesn't double it. */
  private limiter = new RateLimiter(10, 1000);
  /** Per seat, not per connection, so reconnecting doesn't reset it. */
  private chatLimiter = new RateLimiter(5, 10_000);
  /** Per seat, chat pages asked for (#355): chat's numbers, but apart from it, so reading back never stops you posting. */
  private pageLimiter = new RateLimiter(5, 10_000);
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
  /**
   * Per seat with a connection open (#513): its body, and that body's `logSeen` when the seat's first connection
   * opened. Lines after it were seen live. In memory only: a restart drops every connection.
   */
  private connectedFrom = new Map<PlayerId, { body: PlayerId; from: number }>();
  /** When connected seats' room log read state was last saved (`saveLiveLogReads`). */
  private liveLogSavedAt = 0;
  /** Per seat, note writes (#503). The client saves a tab a second after typing stops, so this is room for a few tabs. */
  private noteLimiter = new RateLimiter(20, 10_000);
  /**
   * Each seat's private notes (#503), all loaded in `onStart` and saved under `notesKey` on every write. Keyed by seat
   * (the mind), so they follow a Transfer. Not game state: never in the snapshot, the record or a view.
   */
  private notes = new Map<PlayerId, Note[]>();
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
    social: (seat, by, msg, depth) => this.social(seat, by, msg, depth),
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
    // A running ship whose row wasn't written (or saved as written): try at once. Idempotent.
    if (this.game.phase === "playing" && !this.shipRecorded) this.shipRetry.dueAt = Date.now();
    // A finished game whose entry wasn't written yet: try at once.
    if (this.game.phase === "ended" && !this.listed) this.listRetry.dueAt = Date.now();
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
  async setupSinglePlayer(name: string, character: CharacterId, language?: LobbyLanguage, accountId?: string): Promise<string> {
    if (this.game || this.retired || this.unavailable) throw new Error("Game already set up");
    const { seats, overrides, forcedRoles } = singlePlayerGame(name, character, crypto.getRandomValues(new Uint32Array(1))[0]!);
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
  async join(name: string, character: CharacterId, setup: Setup = STANDARD_SETUP, account?: SeatAccount, language?: LobbyLanguage): Promise<JoinResult> {
    // The matchmaker launches a new ship elsewhere.
    if (this.retired || this.unavailable) return { ok: false, error: "ship_closed" };
    if (!this.game && !this.launching) this.language = language ?? null;
    // One launch even if two joins arrive together.
    this.launching ??= this.game ? Promise.resolve() : this.launch([], {}, shipOverrides(setup));
    await this.launching;
    const seat: Seat = { id: this.seatIdFor(character), name, isBot: false, character };
    const token = crypto.randomUUID();
    // A takeover (#529) replaces the seat's account only if the join succeeds.
    const previous = this.accounts[seat.id];
    // Saved with the join itself, so the seat never exists without its token or account.
    this.tokens[token] = seat.id;
    if (account) {
      this.accounts[seat.id] = account.accountId;
      this.aboard[seat.id] = account.accountId;
      this.tokenSessions[token] = account.sessionKey;
    }
    const error = await this.act({ type: "join", seat });
    if (error) {
      delete this.tokens[token];
      if (previous !== undefined) this.accounts[seat.id] = previous;
      else delete this.accounts[seat.id];
      delete this.aboard[seat.id];
      delete this.tokenSessions[token];
      return { ok: false, error };
    }
    return { ok: true, token, ...this.status() };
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
    const picks = character ? [character] : CHARACTERS.map((c) => c.id).filter((id) => !taken.includes(id)).sort(() => Math.random() - 0.5);
    let error: string | null = null;
    for (const pick of picks) {
      // Full, or the Mush are chosen.
      if (!this.game?.preselection) break;
      const number = this.game.players.filter((p) => p.isBot && !p.unclaimed).length + 1;
      // Bots are always labeled as AI to players.
      // i18n-ignore: a player name; the client marks bots as AI from isBot
      const seat: Seat = { id: this.seatIdFor(pick), name: `Bot ${number} (AI)`, isBot: true, botKind: "logParrot", character: pick };
      error = await this.act({ type: "join", seat });
      if (error) break;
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
   * Resume from another device (#285): a new seat token for the account's seat, if it is still aboard (the game runs
   * and the body is alive). Otherwise `ok: false`, and the matchmaker closes its `account_ships` row: the ship ended,
   * was retired, or the player died (dying frees the account), or the row was stale. `unavailable` when this build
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
    this.stopRetries();
    await this.scheduleTick();
    for (const conn of this.getConnections<SeatState>()) conn.close(4001, "Ship retired");
    return true;
  }

  /**
   * Leave ship (#529). During pre-selection a player's own choice: the rules leave the body unclaimed (preselection.ts
   * `leaveShip`). Otherwise only the developer cheat (`ALLOW_CHEATS`), which goes nothing through the rules: the
   * character stays aboard, unplayed. Either way the account is freed in D1 so the lobby offers other ships, and every
   * token for the seat goes, closing its sockets (4001 sends the client to the lobby).
   */
  private async leaveShip(seat: PlayerId, by: PlayerId): Promise<string | null> {
    if (this.game?.preselection) {
      const error = await this.act({ type: "leave", player: by });
      if (error) return error;
      // The account goes too: the unclaimed body has no player, and a game that ends now lists nobody for it.
      delete this.accounts[seat];
      await this.freeSeat(seat);
      // The open ship has a character free again.
      await this.tellMatchmaker();
      return null;
    }
    if (!this.cheatsAllowed) return "cant_leave_ship";
    await this.freeSeat(seat);
    return null;
  }

  /**
   * Lets the seat's account off this ship: its tokens and sockets, its per-seat reading state, and its
   * `account_ships` row. Everything in memory goes before the first await: a D1 call lets other requests in, and an
   * unclaimed body can be taken over meanwhile (#529), so the leaver's socket must already be closed by then, and
   * nothing after it may touch the seat's new holder.
   */
  private async freeSeat(seat: PlayerId): Promise<void> {
    const accountId = this.aboard[seat];
    delete this.aboard[seat];
    const dropped = new Set(Object.keys(this.tokens).filter((t) => this.tokens[t] === seat));
    for (const token of dropped) {
      delete this.tokens[token];
      delete this.tokenSessions[token];
    }
    this.chatRead.delete(seat);
    this.logRead.delete(seat);
    this.connectedFrom.delete(seat);
    this.notes.delete(seat);
    for (const conn of this.seatConnections(seat)) conn.close(4001, "Left the ship");
    await this.ctx.storage.delete([chatReadKey(seat), logReadKey(seat), notesKey(seat)]);
    await this.persist();
    if (accountId) {
      try {
        await accountStoreFor(this.env).leaveShip(accountId, this.name, Date.now());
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

  /** A seat whose account is still on this ship: the game runs and the seat's body is alive. */
  private stillAboard(seat: PlayerId): boolean {
    return this.game?.phase === "playing" && !!this.bodyState(seat)?.alive;
  }

  /**
   * Frees accounts in D1 once they're no longer aboard: a body died (dying frees the account at once), or the game
   * ended. Idempotent. A failure is retried after the next input if there is one (a finished game takes none), and the
   * matchmaker's check on joining (`resume`) and the daily sweep close whatever is left.
   */
  private async releaseAccounts(): Promise<void> {
    const leaving = Object.keys(this.aboard).filter((s) => !this.stillAboard(s));
    if (leaving.length === 0) return;
    const store = accountStoreFor(this.env);
    const now = Date.now();
    try {
      if (this.game?.phase !== "playing") {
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
   * Remembers each seat's role and character the moment the Mush are chosen (at launch when there is no
   * pre-selection), for the list of finished games: alpha Mush are the ones Mush then (#155). Saved with the input.
   */
  private noteStarts(): void {
    const game = this.game;
    if (this.starts !== null || !game || game.preselection) return;
    this.starts = seatStarts(game);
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
      const entry = finishedEntry(game, {
        roomId: this.name,
        language: this.language,
        singlePlayer: this.singlePlayer,
        startedAt: setup?.launchedAt ?? endedAt,
        endedAt,
        rulesVersion: setup?.rulesVersion ?? "",
        starts: this.starts ?? {},
        accounts: this.accounts,
      });
      // The running-ships row goes with the entry, in one batch (#431); a game with no entry deletes it alone.
      if (entry) await gameStoreFor(this.env).recordFinished(entry);
      else await shipStoreFor(this.env).ended(this.name);
      this.listed = true;
      this.listRetry.succeed();
      if (this.replayReady) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.persist();
    } catch (e) {
      logWarn("list_finished_failed", { roomId: this.name, ...failure(e) });
      this.listRetry.fail();
    }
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
   * Verifies every R2 object (`index.json`, chunks, `moderation.json`) before deleting; on failure, keeps storage and
   * retries with backoff from the alarm.
   */
  private async reclaimStorage(): Promise<void> {
    if (this.game?.phase !== "ended" || !this.listed || !this.replayReady) {
      this.reclaim.succeed();
      return;
    }
    await this.releaseAccounts();
    try {
      if (Object.keys(this.aboard).length > 0) throw new Error("accounts still aboard");
      if (!this.singlePlayer || this.accounts[SINGLE_PLAYER_HUMAN] !== undefined) {
        if (!this.env.REPLAYS) throw new Error("no REPLAYS bucket bound");
        await verifyReplay(this.env.REPLAYS, this.name, this.inputs);
      }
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
      this.stopRetries();
      this.chatRead.clear();
      this.logRead.clear();
      this.connectedFrom.clear();
      this.notes.clear();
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
    return { aboard: players.length - unclaimed.length, seats, taken: this.takenCharacters(), unclaimed, closesAt: this.closesAt(), setupId };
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

  private async launch(seats: Seat[], tokens: Record<string, PlayerId>, overrides: ConfigOverrides, forcedRoles?: Record<PlayerId, Role>): Promise<void> {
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
    this.noteStarts();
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
    connection.setState({ playerId, token: token! });
    this.send(connection, { type: "build", version: this.env.RULES_VERSION ?? "dev" });
    this.sendView(connection, playerId);
    this.sendChatRead(connection, playerId);
    const logRead = this.connectLogRead(connection, playerId);
    if (!this.isBotSeat(playerId)) this.send(connection, { type: "notes", notes: this.notes.get(playerId) ?? [] });
    // Connecting is what counts as activity (inactivity.ts, #145). Started before the room log read point's save is
    // awaited, so the `seen` input is recorded as the seat connects.
    await Promise.all([logRead, this.markSeen([playerId], true)]);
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
    const by = playerId && this.body(playerId);
    if (!playerId || !by || !this.game) return;
    if (!this.allow(this.limiter, playerId)) {
      this.send(connection, { type: "error", message: "slow_down" });
      return;
    }
    const msg = typeof raw === "string" ? parseGameMessage(raw) : null;
    if (!msg) {
      this.send(connection, { type: "error", message: "malformed_message" });
      return;
    }
    if (isCheatMessage(msg) && !this.cheatsAllowed) {
      this.send(connection, { type: "error", message: CHEATS_DISABLED });
      return;
    }
    const sender: Sender = { connection, playerId, by };
    // The handler map is keyed by type, but TypeScript can't correlate `handlers[msg.type]` with `msg`'s own type.
    const error = isSocialMessage(msg)
      ? await this.social(playerId, by, msg)
      : await (this.handlers[msg.type] as (msg: GameClientMessage, sender: Sender) => Promise<string | null | void>)(msg, sender);
    if (error) this.send(connection, { type: "error", message: error });
  }

  /**
   * What each message that isn't social (`SOCIAL_TYPES`) does, after the rate limit and the cheat gate. Each returns an
   * error code for the sender, or nothing.
   */
  private readonly handlers: MessageHandlers = {
    leaveShip: (_msg, { playerId, by }) => this.leaveShip(playerId, by),
    spawnBot: (msg, { playerId }) => this.spawnBots(playerId, msg.character),
    chatPage: (msg, { connection, playerId, by }) => this.sendChatPage(connection, playerId, by, msg.channel, msg.page),
    // Read state (#400): stored per seat, never an input, and never answered, so a refusal, a rate limit and a count
    // that is no news look the same. Bot seats keep none.
    chatRead: async (msg, { connection, playerId }) => {
      if (this.allow(this.readLimiter, playerId) && !this.isBotSeat(playerId)) await this.raiseChatRead(playerId, msg.read, connection);
    },
    // The room log's read point (#513): the same, under the same limit.
    logRead: async (msg, { connection, playerId }) => {
      if (this.allow(this.readLimiter, playerId) && !this.isBotSeat(playerId)) await this.raiseLogRead(playerId, msg.upTo, connection);
    },
    note: (msg, { connection, playerId }) => this.writeNote(playerId, msg.tab, msg.text, connection),
    setModel: async (msg, { playerId }) => this.setModel(playerId, msg),
    clearModel: async (msg, { playerId }) => this.setModel(playerId, msg),
    action: (msg, { playerId, by }) => this.queueAction(playerId, by, msg),
    walk: (msg, { playerId, by }) => this.act({ ...msg, by }, undefined, this.bodyState(playerId)?.room),
    clearQueue: (msg, { by }) => this.act({ ...msg, by }),
    acknowledgeTransfer: (msg, { by }) => this.act({ ...msg, by }),
    cheat: (msg, { by }) => this.act({ ...msg, by }),
    roleCheat: (msg, { by }) => this.act({ ...msg, by }),
    cheatRoom: (msg, { by }) => this.act({ ...msg, by }),
    // The Superkube (#170): a human's, from the cheat room only. applyKube checks both again.
    kube: async (msg, { playerId, by }) =>
      this.isBotSeat(playerId) || this.bodyState(playerId)?.room !== CHEAT_ROOM ? "not_in_cheat_room" : this.act({ ...msg, by }),
  };

  /**
   * An action bar ran out or a cycle boundary passed: tell the rules (queue.ts, `cycle`). Everything due happens in
   * time order, so after the room was down every missed cycle and bar happens as it would have. The alarm is set for
   * the earliest of them, so that one happens even if the alarm fires a moment early by this isolate's clock.
   */
  override async onAlarm(): Promise<void> {
    for (let first = true; this.game?.phase === "playing"; first = false) {
      const now = Date.now();
      const due = nextDue(this.game);
      const boundary = this.nextCycleAt() ?? Number.POSITIVE_INFINITY;
      const bar = due !== null && due <= boundary;
      // Single player has no clock boundary: only action bars.
      if (!bar && boundary === Number.POSITIVE_INFINITY) break;
      if (!first && (bar ? due : boundary) > now) break;
      if (bar) {
        // Never stamp the tick before the bar's end.
        const error = await this.act({ type: "tick", at: Math.max(now, due) });
        if (error) {
          logWarn("tick_failed", { roomId: this.name, code: error });
          break;
        }
      } else {
        this.clockCycle++;
        // Whoever is connected as the cycle ends was there for all of it.
        await this.markSeen([...this.getConnections<SeatState>()].flatMap((c) => (c.state ? [c.state.playerId] : [])));
        const error = await this.act({ type: "cycle", at: boundary });
        if (error) {
          logWarn("cycle_failed", { roomId: this.name, code: error });
          await this.persist();
        }
      }
    }
    if (this.shipRetry.due()) await this.recordShip();
    if (this.listRetry.due()) await this.recordFinished();
    if (this.replayRetry.due()) await this.copyReplay();
    if (this.reclaim.due()) await this.reclaimStorage();
    await this.scheduleTick();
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
    depth = 0,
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
    const error = await this.act(input, moderated.raw);
    if (!error && input.type === "chat") {
      // A bots' machine line (machineLines.ts) is for code to parse, not a message to answer: no router call, nobody woken.
      // A Radio Piracy spoof (`as`) wakes nobody: its target must never learn of it, and no bot routing may hint at it.
      if (!isMachineLine(input.text) && input.as === undefined) this.botDriver.wakeBots(playerId, input.channel, depth);
      // Posting reads only your own message (#513): the count moves past it when everything before it was read, and
      // older unread messages stay unread. Otherwise the poster's client keeps it in its local set until the count
      // catches up.
      const count = this.game.chatSeq[input.channel] ?? 0;
      if (!this.isBotSeat(playerId) && (this.chatRead.get(playerId)?.[input.channel] ?? 0) >= count - 1) await this.raiseChatRead(playerId, { [input.channel]: count });
    }
    return error;
  }

  /**
   * An action from a client. One with free text (a joke, `hasActionText`) is untrusted like chat: the chat rate limit,
   * then moderation (socialModeration.ts), then the rules; what moderation changed or refused is kept for moderators.
   */
  private async queueAction(playerId: PlayerId, by: PlayerId, msg: Extract<GameClientMessage, { type: "action" }>): Promise<string | null> {
    if (!hasActionText(msg.action)) return this.act({ ...msg, by, at: Date.now() });
    if (!this.allow(this.chatLimiter, playerId)) return "too_many_messages";
    const moderated = moderateActionText(msg.action);
    if (!moderated.ok) {
      await this.recordBlocked(playerId, moderated.blocked.type, moderated.blocked.raw, moderated.blocked.reason);
      return moderated.error;
    }
    return this.act({ type: "action", action: moderated.action, by, at: Date.now() }, moderated.raw);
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
    const playerId = connection.state?.playerId;
    if (!playerId) return;
    if (this.seatConnections(playerId, connection).length > 0) return;
    // The seat's last connection: lines from here on are missed (#513).
    await this.disconnectLogRead(playerId);
    // The key lives only while its player is connected; the client sends it again on reconnect.
    if (this.singlePlayer && playerId === SINGLE_PLAYER_HUMAN) this.botDriver.dropCredentials();
  }

  /**
   * The only place the game changes. Applies the input, then records it with
   * the new snapshot. Returns an error message, or null on success. With `room`, only the views of people in that
   * room are sent again (a walk changes no one else's); with null, none are.
   */
  private async act(input: Input, raw?: string, room?: string | null): Promise<string | null> {
    if (!this.game) return "no_game";
    // Read before the game changes, so nothing awaits between applying the input and saving it.
    const account = input.type === "join" ? this.accounts[input.seat.id] : undefined;
    const takeover = input.type === "join" && account !== undefined && (await this.ctx.storage.get(accountKey(input.seat.id))) !== undefined;
    if (!this.game) return "no_game";
    const firstChatId = this.game.nextChatId;
    const before = this.game;
    const starts = this.starts;
    const result = applyInput(this.game, input);
    if (!result.ok) return result.error;
    // One time for the stamps and the record, so a rebuild stamps the same (rebuildGame).
    const now = Date.now();
    this.game = stampEntries(result.state, now);
    // Sealed chat pages are stored beside the snapshot, in the same write (#355, chat.ts `pushChat`).
    const outbox = takeChatOutbox(this.game);
    this.noteStarts();
    if (this.game.phase === "ended") this.endedAt ??= now;
    // The player message the input posted (`chat`, or a reply appended by `shareReport`).
    const chatId = this.game.chat.find((m) => m.id >= firstChatId && m.from !== null)?.id;
    const full = fullViewFor(this.game, this.starts);
    const history = historyStep(this.lastFull, () => fullViewFor(before, starts), full, input.type === "cycle", this.build);
    this.lastFull = full;
    const recorded: RecordedInput = { at: now, input, ...(raw !== undefined && { raw }), ...(chatId !== undefined && { chatId }), history };
    const seq = this.inputs++;
    const entries: Record<string, unknown> = { [inputKey(seq)]: recorded };
    if (input.type === "join" && account !== undefined) {
      // The seat's first account is `account:<seat>` for good; a later one (a takeover, #529) is a `holder:` entry (#531).
      if (takeover) entries[holderKey(seq)] = { seat: input.seat.id, accountId: account, at: now };
      else entries[accountKey(input.seat.id)] = account;
    }
    for (const { channel, page, messages } of outbox.sealed) entries[chatPageKey(channel, page)] = messages;
    await this.persist(entries, outbox.dropped.flatMap(({ channel, pages }) => Array.from({ length: pages }, (_, page) => chatPageKey(channel, page))));
    if (room !== null) this.broadcastViews(room);
    if (input.type === "toggleCheckbox") this.sendChatEdit(input.channel, input.seq);
    await this.saveLiveLogReads();
    // Saved with the next input; until then a restart only repeats an idempotent write.
    await this.releaseAccounts();
    await this.recordFinished();
    await this.copyReplay();
    this.botDriver.schedule();
    await this.scheduleTick();
    return null;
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
    return [this.shipRetry, this.listRetry, this.replayRetry, this.reclaim];
  }

  /** The room is retired or reclaimed: nothing is retried. */
  private stopRetries(): void {
    for (const r of this.retries()) r.succeed();
  }

  /** One alarm, for the earliest action bar to run out, the next cycle, or post-game retries/cleanup. An alarm survives the room being evicted from memory. */
  private async scheduleTick(): Promise<void> {
    const bar = this.game ? nextDue(this.game) : null;
    const cycle = this.game?.phase === "playing" ? this.nextCycleAt() : null;
    const due = [bar, cycle, ...this.retries().map((r) => r.dueAt)].reduce<number | null>(
      (a, b) => (a === null ? b : b === null ? a : Math.min(a, b)),
      null,
    );
    if (due === null) await this.ctx.storage.deleteAlarm();
    else if ((await this.ctx.storage.getAlarm()) !== due) await this.ctx.storage.setAlarm(due);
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
      if (room === undefined || this.bodyState(playerId)?.room === room) this.sendView(conn, playerId);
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
      if (body && readChannels(game, body).includes(channel)) this.send(conn, msg);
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

  /**
   * A seat's room log read state as it stands (#513): the stored record for its body now (`logReadFor`), brought up to
   * date while the seat is connected (`presentLogRead`). Null for a bot seat or a seat with no body.
   */
  private currentLogRead(seat: PlayerId): { record: LogRead; body: PlayerState } | null {
    const body = this.bodyState(seat);
    if (!this.game || !body || this.isBotSeat(seat)) return null;
    let record = logReadFor(this.logRead.get(seat), body);
    const since = this.connectedFrom.get(seat);
    if (since) {
      // A new body (a Transfer while connected) starts with nothing unread, so everything it sees is live from here.
      if (since.body !== body.id) this.connectedFrom.set(seat, { body: body.id, from: body.logSeen });
      record = presentLogRead(record, body, since.body === body.id ? since.from : body.logSeen);
    }
    return { record, body };
  }

  /** Keeps `record` as the seat's and saves it, when it differs from what is stored. */
  private async storeLogRead(seat: PlayerId, record: LogRead): Promise<void> {
    const stored = this.logRead.get(seat);
    if (stored && stored.body === record.body && stored.readUpTo === record.readUpTo && stored.live === record.live) return;
    this.logRead.set(seat, record);
    await this.ctx.storage.put(logReadKey(seat), record);
  }

  /**
   * A seat connects (#513): with no other connection open, lines from here on are live (`connectedFrom`), and the ones
   * since its last connection closed are the missed ones. Sends the read point to this connection, after the view.
   * Synchronous up to the write.
   */
  private async connectLogRead(conn: Connection<SeatState>, seat: PlayerId): Promise<void> {
    const body = this.bodyState(seat);
    if (!body || this.isBotSeat(seat)) return;
    const others = this.seatConnections(seat, conn).length > 0;
    if (!others || !this.connectedFrom.has(seat)) this.connectedFrom.set(seat, { body: body.id, from: body.logSeen });
    const current = this.currentLogRead(seat);
    if (!current) return;
    this.send(conn, { type: "logUnread", from: current.record.readUpTo });
    await this.storeLogRead(seat, current.record);
  }

  /** The seat's last connection closed (#513): `live` is now, and later lines are missed until it connects again. */
  private async disconnectLogRead(seat: PlayerId): Promise<void> {
    const current = this.currentLogRead(seat);
    this.connectedFrom.delete(seat);
    if (current) await this.storeLogRead(seat, current.record);
  }

  /**
   * Saves every connected seat's room log read state, at most once a minute (#513), so a room that stops without
   * closing its connections (a deploy) loses little: lines after the last save count as missed.
   */
  private async saveLiveLogReads(): Promise<void> {
    const now = Date.now();
    if (now - this.liveLogSavedAt < LOG_LIVE_SAVE_MS) return;
    this.liveLogSavedAt = now;
    for (const seat of [...this.connectedFrom.keys()]) {
      const current = this.currentLogRead(seat);
      if (current) await this.storeLogRead(seat, current.record);
    }
  }

  /**
   * Raises a seat's room log read point to `upTo` (#513, `raiseLogRead`: clamped to its body's `logSeen`, only up).
   * When it rose, it is saved and sent to the seat's other connections, never the sender's and never another seat.
   */
  private async raiseLogRead(seat: PlayerId, upTo: number, except: Connection): Promise<void> {
    const current = this.currentLogRead(seat);
    if (!current) return;
    const raised = raiseLogRead(current.record, current.body, upTo);
    if (!raised) return;
    const msg: GameServerMessage = { type: "logUnread", from: raised.readUpTo };
    this.sendToSeat(seat, msg, except);
    await this.storeLogRead(seat, raised);
  }

  /**
   * Sets one tab of a seat's private notes (#503, `applyNoteEdit`), saves them and sends them to the seat's other
   * connections, never the sender's (it has them) and never another seat. Bot seats keep none. No moderation: only the
   * writer ever sees them. Last write wins across a seat's devices. Returns an error code, or null when stored.
   */
  private async writeNote(seat: PlayerId, tab: number, text: string, from: Connection): Promise<string | null> {
    if (this.isBotSeat(seat)) return NOTE_REFUSED;
    if (!this.allow(this.noteLimiter, seat)) {
      return "slow_down";
    }
    const notes = applyNoteEdit(this.notes.get(seat) ?? [], tab, text);
    if (!notes) return NOTE_REFUSED;
    this.notes.set(seat, notes);
    const msg: GameServerMessage = { type: "notes", notes };
    this.sendToSeat(seat, msg, from);
    await this.ctx.storage.put(notesKey(seat), notes);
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
  private async persist(entries: Record<string, unknown> = {}, deletes: readonly string[] = []): Promise<void> {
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
    };
    const writes: Promise<unknown>[] = [];
    // Storage deletes at most 128 keys a call.
    for (let i = 0; i < deletes.length; i += 128) writes.push(this.ctx.storage.delete(deletes.slice(i, i + 128)));
    // Each bot's memory goes in the same put as the game (#440), so the two can't disagree after a crash.
    writes.push(this.ctx.storage.put({ ...entries, ...this.botDriver.memories(), game: stored }));
    await Promise.all(writes);
  }

  private send(connection: Connection, msg: GameServerMessage): void {
    connection.send(JSON.stringify(msg));
  }
}
