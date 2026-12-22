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
  chatExportHeld,
  chatExportPages,
  chatExportView,
  chatExportWanted,
  chatPageSource,
  chatPageView,
  chatSearchResults,
  chatSearchScan,
  type ChatSearchFilter,
  bodyOf,
  baseLineup,
  CHARACTERS,
  RANDOM_CHARACTER,
  randomFreeCharacter,
  type CharacterChoice,
  CHEAT_ROOM,
  kubeRoomError,
  DEFAULT_CONFIG,
  nextDue,
  doubledSeats,
  doubleTicketAccounts,
  selectsMush,
  preselectionDeadline,
  resolveConfig,
  setupOverrides,
  STANDARD_SETUP,
  STANDARD_SETUP_ID,
  validateSetup,
  singlePlayerGame,
  SINGLE_PLAYER_HUMAN,
  viewFor,
  canWatch,
  cellTaken,
  spectatorReader,
  spectatorSearchResults,
  spectatorViewFor,
  diffView,
  applyDiff,
  clone,
  seatStarts,
  fullViewFor,
  historyStep,
  inReadableBounds,
  isRoomChannel,
  readableFrom,
  isComatose,
  applyNoteDelete,
  applyNoteEdit,
  type ChannelId,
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
  type PlayerView,
  type Role,
  type Seat,
  type Setup,
  type ViewMeta,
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
import { notificationStoreFor } from "./notificationStore.ts";
import { BotDriver } from "./botDriver.ts";
import { isMachineLine } from "./bots/machineLines.ts";
import { BOT_MEMORY_PREFIX } from "./bots/memoryStore.ts";
import { sanctionStoreFor } from "./sanctionStore.ts";
import { shipStoreFor } from "./shipStore.ts";
import { clockCycle, clockCycleStart, cycleMs, cycleOfDay } from "./cycleClock.ts";
import { devModelCredentials, playerModelCredentials } from "./model.ts";
import { clientKey, overSocketCap, RateLimiter } from "./rateLimit.ts";
import { hasActionText, moderateActionText, moderateSocial } from "./socialModeration.ts";
import { Backoff } from "./backoff.ts";
import { countRateLimited, loadRateLimited } from "./seatHolders.ts";
import { resolveRoomReport, senderKey, type ResolveReportInput, type ResolveReportResult } from "./roomReport.ts";
import { RequestDeduplicator, type AckedId, type ActHooks } from "./requestDedup.ts";
import { SeatSidecarStore } from "./seatSidecarStore.ts";
import { PostGameManager } from "./postGameManager.ts";
import { RECLAIMED_KEY, RoomArchiver } from "./roomArchiver.ts";
import { failure, logError, logWarn, snapshotFailure } from "./log.ts";

export { RECLAIM_DELAY_MS } from "./roomArchiver.ts";
export type { ResolveReportInput, ResolveReportResult } from "./roomReport.ts";

declare global {
  interface Env {
    /** Cheats and End cycle: `npm run dev` passes it with `--var`, and only the test deployment sets it. */
    ALLOW_CHEATS?: "true";
    /** Local development only: `npm run dev` passes it with `--var`, and no deployment sets it. */
    DEV_SERVER?: string;
    /** Release tag when this deploy has a patch-notes section on the wiki (`tools/src/ops/deploy.ts`, #720). */
    PATCH_NOTES_RELEASE?: string;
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
/** One handler per message type that isn't social; each returns an error code for the sender, or nothing. */
type MessageHandlers = {
  [T in RoomMessageType | DirectInputType]: (msg: Extract<GameClientMessage, { type: T }>, sender: Sender) => Promise<string | null | void>;
};
/** The one refusal for a `chatPage` request (#355), whatever the reason. */
const CHAT_PAGE_UNAVAILABLE = "chat_page_unavailable";
/** The one refusal for a `watch` message (#514): not a dead Mush, or not a living Mush teammate. */
const CANT_WATCH = "cant_watch";
/** The one refusal for a `chatExport` request (#701), whatever the reason. */
const CHAT_EXPORT_UNAVAILABLE = "chat_export_unavailable";

/** `standingCheck:<accountId>`: that account's next game socket reads its standing from D1 first (#659, `checkStanding`). */
const STANDING_CHECK_PREFIX = "standingCheck:";

/** A dev server (`DEV_SERVER`) allows this many times the usual message rate, so testing and scripted clients don't trip it. */
export const DEV_RATE_SCALE = 10;
/** How long an account that left a multiplayer ship during pre-selection must wait to board another (#627, owner 2026-12-05). */
export const JOIN_COOLDOWN_MS = 5 * 60_000;

/** A failed clock input (`tick`, `cycle`) is tried again after 2 s, doubling up to 5 minutes (#607). */
const CLOCK_RETRY_MS = 2_000;
const CLOCK_RETRY_MAX_MS = 5 * 60_000;
/** Clock failures in a row before `alarm_stuck` is logged: about two minutes of backoff. */
const CLOCK_STUCK_AFTER = 6;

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
//                   A `join` or `cycle` that picks the Mush can carry `doubled` (#690): the seats whose accounts had
//                   the double-ticket setting on. Server-only: never in a view, and the R2 replay is built from
//                   `history`, not raw inputs (this storage is deleted 48 hours after the game ends).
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

/** What `releaseSeat` captures synchronously in the commit block so `finishRelease` can close the right sockets and D1 row after the save (#611). */
interface SeatRelease {
  accountId: string | undefined;
  tokens: ReadonlySet<string>;
  leftAt: number;
  storageDeletes: string[];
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
  /**
   * Last `PlayerView` sent to each open connection, for live `viewDiff` (#338). In memory only: a DO wake or reconnect
   * starts empty and sends a full `view`. Always built from `viewFor`, never from `GameState`.
   */
  private lastViews = new Map<string, { reader: string; seq: number; view: PlayerView; meta: Omit<ViewMeta, "now"> }>();
  /** Per-connection monotonic view sequence number (never room-wide, so hidden updates to other seats can't leak via gaps). */
  private connViewSeq = new Map<string, number>();
  private endedAt: number | null = null;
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
  /** Reliable-send deduplication (`reqId` / acks, #587) and ping/pong pacing. */
  private readonly dedup = new RequestDeduplicator();
  /** Per seat, not per connection, so reconnecting doesn't reset it. */
  private chatLimiter = new RateLimiter(5, 10_000);
  /** Per seat, chat pages asked for (#355): chat's numbers, but apart from it, so reading back never stops you posting. */
  private pageLimiter = new RateLimiter(5, 10_000);
  /** Per seat, chat searches (#617): one per 10 s, since one may read every stored page of the game. */
  private searchLimiter = new RateLimiter(1, 10_000);
  /** Per seat, chat exports (#701): one per 30 s, since one reads a whole channel's stored pages. */
  private exportLimiter = new RateLimiter(1, 30_000);
  /** Per seat, full-view resyncs (#338): 3 per 10 s, excess dropped silently (client falls back to reconnect). */
  private resyncLimiter = new RateLimiter(3, 10_000);
  /** Per-seat sidecar state outside the snapshot: chat read counts (#400), room log read state (#513), and private notes (#503). */
  private readonly sidecars = new SeatSidecarStore({
    game: () => this.game,
    bodyState: (seat) => this.bodyState(seat),
    isBotSeat: (seat) => this.isBotSeat(seat),
    allow: (limiter, seat) => this.allow(limiter, seat),
    send: (conn, msg) => this.send(conn, msg),
    sendToSeat: (seat, msg, except) => this.sendToSeat(seat, msg, except),
    storage: () => this.ctx.storage,
  });
  /** Post-game commentary & upvotes (#630, #631, #634): eligibility, broadcasting, storage, and D1 flushing. */
  private readonly postGame: PostGameManager = new PostGameManager({
    roomId: () => this.name,
    env: () => this.env,
    game: () => this.game,
    singlePlayer: () => this.singlePlayer,
    listed: () => this.archiver.listed,
    bodyState: (seat) => this.bodyState(seat),
    connections: () =>
      [...this.getConnections<SeatState>()].flatMap((conn) => (this.live(conn) && conn.state ? [{ conn, seat: conn.state.playerId }] : [])),
    send: (conn, msg) => this.send(conn, msg),
    recordBlocked: (seat, type, raw, reason) => this.recordBlocked(seat, type, raw, reason),
    freeSeat: (seat) => this.freeSeat(seat),
    scheduleTick: () => this.scheduleTick(),
    storage: () => this.ctx.storage,
  });
  /** D1/R2 archival and 48-hour storage reclamation (#155, #336, #339, #431). */
  private readonly archiver: RoomArchiver = new RoomArchiver({
    roomId: () => this.name,
    env: () => this.env,
    game: () => this.game,
    language: () => this.language,
    singlePlayer: () => this.singlePlayer,
    endedAt: () => this.endedAt,
    starts: () => this.starts,
    accounts: () => this.accounts,
    aboardCount: () => Object.keys(this.aboard).length,
    inputs: () => this.inputs,
    rateLimited: () => this.rateLimited,
    storage: () => this.ctx.storage,
    persist: (entries) => this.persist(entries),
    scheduleTick: () => this.scheduleTick(),
    releaseAccounts: (force) => this.releaseAccounts(force),
    postGameSnapshot: () => this.postGame.snapshot(),
    markPostGameSaved: (included) => this.postGame.markIncludedAsSaved(included),
    hasPendingPostGame: () => this.postGame.hasPending(),
    flushPostGame: () => this.postGame.flush(),
    postGameFailureCount: () => this.postGame.failureCount,
    beforeDeleteAll: () => this.sidecars.dropNoteQueues(),
    onReclaimed: () => this.teardownInMemory("Invalid seat token"),
  });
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
    await this.sidecars.load();
    for (const [key, at] of await this.ctx.storage.list<number>({ prefix: STANDING_CHECK_PREFIX })) this.standingChecks.set(key.slice(STANDING_CHECK_PREFIX.length), at);
    await this.postGame.load();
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
    this.endedAt = stored.endedAt ?? null;
    this.dedup.restore(stored.ackedIds);
    const needsReclaimPersist = this.archiver.restore(stored, this.game.phase);
    // Post-game submissions not yet written to D1 (#634): try at once once the game is listed.
    this.postGame.scheduleRetryIfPending();
    this.blocked = (await this.ctx.storage.list({ prefix: "blocked:" })).size;
    if (dropped && this.game.phase === "playing") await this.recordDropped();
    else if (dropped || needsReclaimPersist) await this.persist();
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
      const error = await this.act(await this.withDoubled({ type: "join", seat }, account?.accountId), undefined, undefined, {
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

  /**
   * `input` with `doubled` (#690) when it picks the Mush on a multiplayer ship, read from D1 now so only the setting's
   * value at selection counts. `joinAccount`: a join's account, not in `aboard` until it commits. Called inside
   * `serialJoin` right before `act()`, so no join lands between the read and the commit. A failed read logs and
   * attaches nothing.
   */
  private async withDoubled<T extends Extract<Input, { type: "join" | "cycle" }>>(input: T, joinAccount?: string): Promise<T> {
    const seatAccounts = input.type === "join" && joinAccount !== undefined ? { ...this.aboard, [input.seat.id]: joinAccount } : this.aboard;
    const ids = this.singlePlayer || !this.game ? null : doubleTicketAccounts(this.game, input.type, seatAccounts);
    if (!ids) return input;
    let on: Set<string>;
    try {
      on = await accountStoreFor(this.env).doubleMushOddsFor(ids);
    } catch (e) {
      logError("double_mush_odds_failed", { roomId: this.name, kind: input.type, ...failure(e) });
      return input;
    }
    const doubled = doubledSeats(seatAccounts, on);
    return doubled.length > 0 ? { ...input, doubled } : input;
  }

  /**
   * A clock input. The deadline `cycle` that picks the Mush reads the double-ticket setting (`withDoubled`) inside the
   * join queue, so a join can't land between the read and the commit.
   */
  private clockAct(input: Input): Promise<string | null> {
    if (input.type !== "cycle" || this.singlePlayer || !this.game) return this.act(input);
    if (selectsMush(this.game, "cycle")) return this.serialJoin(async () => this.act(await this.withDoubled(input)));
    // A pre-selection cycle may kick inactive players (#714): it runs in the join queue too, so no joiner takes a kicked
    // body over (#611) before its seat is freed.
    if (this.game.preselection) return this.serialJoin(() => this.cycleWithKicks(input));
    return this.act(input);
  }

  /**
   * A pre-selection `cycle`, then every seat whose body it left unclaimed (the rules' kick for inactivity, #714,
   * preselection.ts `kickInactive`) is freed as by Leave ship, with no join cooldown: every token, the sockets, the
   * `account_ships` row. The account gets a site notice saying why, and the lobby hears a character is free. Inside
   * `serialJoin`, so nothing takes the body over in between. Each kicked seat is released in the cycle's commit, so its
   * tokens, account, `aboard` entry and per-seat keys are saved with the cycle (#611).
   */
  private async cycleWithKicks(input: Input): Promise<string | null> {
    const claimed = new Set(this.game?.players.filter((p) => !p.unclaimed).map((p) => p.id) ?? []);
    let releases: SeatRelease[] = [];
    const error = await this.act(input, undefined, undefined, {
      onCommit: () => {
        const seats = Object.keys(this.aboard).filter((seat) => claimed.has(seat) && this.bodyState(seat)?.unclaimed === true);
        releases = seats.map((seat) => {
          // The unclaimed body has no player, and a game that ends now lists nobody for it.
          delete this.accounts[seat];
          return this.releaseSeat(seat);
        });
        return releases.flatMap((release) => release.storageDeletes);
      },
    });
    if (error || releases.length === 0) return error;
    const now = Date.now();
    for (const release of releases) {
      // `finishRelease` logs a failed D1 call and carries on, so one seat's failure keeps no other aboard.
      await this.finishRelease(release);
      const { accountId } = release;
      if (!accountId) continue;
      try {
        await notificationStoreFor(this.env).notify(accountId, { kind: "inactive_kick", params: {} }, now);
      } catch (e) {
        logWarn("inactive_kick_failed", { roomId: this.name, ...failure(e) });
      }
    }
    await this.tellMatchmaker();
    return null;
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
        return this.act(await this.withDoubled({ type: "join", seat }));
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
    return resolveRoomReport(
      {
        game: () => this.game,
        available: () => !this.unavailable && !this.retired,
        singlePlayer: () => this.singlePlayer,
        accounts: () => this.accounts,
        storage: this.ctx.storage,
      },
      reporterAccountId,
      request,
    );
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
    // The standing flags (#659) go with the snapshot: a retired ship takes no connections, so they'd never be read.
    // The map holds every stored flag (loaded whole on start), one per sanctioned account, well under the 128-key limit.
    await this.ctx.storage.delete(["game", ...[...this.standingChecks.keys()].map((id) => STANDING_CHECK_PREFIX + id)]);
    this.teardownInMemory("Ship retired");
    await this.scheduleTick();
    return true;
  }

  /**
   * When a room is retired or reclaimed: stops the bots and clock retries, drops the game, seats, sessions, standing
   * flags and per-socket caches, and closes open sockets. The record kept for the archive (`inputs`, `starts`,
   * `language`, `endedAt`, `rateLimited`, `singlePlayer`) is left as is.
   */
  private teardownInMemory(closeReason: string): void {
    this.botDriver.stop();
    this.stopRetries();
    this.retired = true;
    this.unavailable = false;
    this.game = null;
    this.lastFull = null;
    this.tokens = {};
    this.accounts = {};
    this.aboard = {};
    this.tokenSessions = {};
    this.standingChecks.clear();
    this.dedup.clear();
    this.lastViews.clear();
    this.connViewSeq.clear();
    this.sidecars.clear();
    this.postGame.clear();
    for (const conn of this.getConnections<SeatState>()) conn.close(4001, closeReason);
  }

  /**
   * Force-ends a running multiplayer ship at an admin's request (#353, `POST /api/staff/ships/retire`). Unlike the
   * operator's `retire()` (which drops the snapshot with no replay), this applies the `retire` input through `act()`:
   * no winner, no glory, no role reveal (`viewFor` sends `crew: null`), accounts freed immediately, recorded in `games`
   * with `ending: "retired"` (hidden from the public list, visible to moderators), and copied to R2 as a replay.
   *
   * A room this build can't load (`unavailable`, #384: usually saved by a newer build) has no game to end, so it answers
   * `unreadable` until the admin confirms (`unreadable`), then falls back to the operator's `retire()`: accounts freed,
   * snapshot deleted, no record and no replay (`retired_unread`).
   */
  async staffRetire(unreadable = false): Promise<"retired" | "retired_unread" | "unreadable" | "not_found"> {
    if (this.unavailable && !this.retired) {
      // `singlePlayer` is only set by a load that succeeded, so it is read from the stored room.
      if ((await this.ctx.storage.get<StoredRoom>("game"))?.singlePlayer) return "not_found";
      if (!unreadable) return "unreadable";
      return (await this.retire()) ? "retired_unread" : "not_found";
    }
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
    // Leaving the queue starts a cooldown on boarding another multiplayer ship (#627); `npm run dev` skips it.
    if (this.game?.preselection) return this.leavePreselection(seat, by, hooks, this.singlePlayer || this.devServer ? undefined : Date.now() + JOIN_COOLDOWN_MS);
    const deadInSinglePlayer = this.singlePlayer && this.bodyState(seat)?.alive === false;
    const retiredByStaff = this.game?.ending === "retired";
    if (!this.cheatsAllowed && !deadInSinglePlayer && !retiredByStaff) return "cant_leave_ship";
    await this.freeSeat(seat);
    return null;
  }

  /** Leaves the seat during pre-selection: the body stays unclaimed for the next joiner, and the lobby hears of it. */
  private async leavePreselection(seat: PlayerId, by: PlayerId, hooks: ActHooks, cooldownUntil?: number): Promise<string | null> {
    let release: SeatRelease | null = null;
    const error = await this.act({ type: "leave", player: by }, undefined, undefined, {
      onCommit: () => {
        // The account goes too: the unclaimed body has no player, and a game that ends now lists nobody for it.
        delete this.accounts[seat];
        release = this.releaseSeat(seat);
        return release.storageDeletes;
      },
      // No `hooks.onCommit` (`remember`): the seat's acked ids go with it in `releaseSeat`.
      onSaved: hooks.onSaved,
    });
    if (error) return error;
    if (release) await this.finishRelease(release, cooldownUntil);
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
   * Synchronous half of freeing a seat (#611): touches memory only, so it can run inside `act()`'s commit block and
   * its deletes go in the same `persist()` as the `leave` input. Captures the account, tokens and commit time so
   * `finishRelease` can't touch a later holder or a same-account rejoin.
   */
  private releaseSeat(seat: PlayerId): SeatRelease {
    const accountId = this.aboard[seat];
    delete this.aboard[seat];
    const tokens = new Set(Object.keys(this.tokens).filter((t) => this.tokens[t] === seat));
    for (const token of tokens) {
      delete this.tokens[token];
      delete this.tokenSessions[token];
    }
    const storageDeletes = this.sidecars.freeSeat(seat);
    // Whoever takes the body over next (#529) starts with none.
    this.dedup.clearSeat(seat);
    if (accountId && this.standingChecks.delete(accountId)) storageDeletes.push(STANDING_CHECK_PREFIX + accountId);
    return { accountId, tokens, leftAt: Date.now(), storageDeletes };
  }

  /**
   * Async half of freeing a seat (#611), run after the save: closes the leaver's captured sockets by token (never by
   * seat id, so a new holder's sockets stay open) and closes only `account_ships` rows with `joined_at < leftAt`
   * (so a same-account rejoin isn't closed), setting `cooldownUntil` in the same batch (#627).
   */
  private async finishRelease(release: SeatRelease, cooldownUntil?: number): Promise<void> {
    for (const conn of this.getConnections<SeatState>()) {
      if (conn.state && release.tokens.has(conn.state.token)) {
        this.clearConnectionView(conn.id);
        conn.close(4001, "Left the ship");
      }
    }
    if (release.accountId) {
      try {
        await accountStoreFor(this.env).leaveShip(release.accountId, this.name, release.leftAt, cooldownUntil, release.leftAt);
      } catch (e) {
        // Carry on: `resume` finds the account no longer aboard, and the matchmaker then closes its row.
        logWarn("leave_ship_failed", { roomId: this.name, ...failure(e) });
      }
    }
  }

  /**
   * Lets the seat's account off this ship for callers that can't race a takeover (cheat leave, dead in single player,
   * kick after quarantine, post-game submit): releases in memory synchronously, saves the snapshot with the per-seat
   * deletes, then closes the captured sockets and updates D1.
   */
  private async freeSeat(seat: PlayerId, cooldownUntil?: number): Promise<void> {
    const release = this.releaseSeat(seat);
    await this.persist({}, release.storageDeletes);
    await this.finishRelease(release, cooldownUntil);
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
      if (conn.state && revoked.has(conn.state.token)) {
        this.clearConnectionView(conn.id);
        conn.close(4001, "Invalid seat token");
      }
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
    return this.game.phase === "ended" && this.game.ending !== "retired" && !this.singlePlayer && !body.isBot && !body.unclaimed && !this.postGame.hasSubmitted(seat);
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
    this.archiver.resetForLaunch();
    this.starts = this.startsAfter(this.game);
    await this.ctx.storage.put("setup", setup);
    await this.persist();
    this.botDriver.init();
    this.botDriver.schedule();
    await this.scheduleTick();
    // Not awaited: the game never waits on D1.
    void this.archiver.recordShip();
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
    this.send(connection, {
      type: "build",
      version: this.env.RULES_VERSION ?? "dev",
      release: this.env.PATCH_NOTES_RELEASE || null,
    });
    this.clearConnectionView(connection.id);
    this.sendView(connection, playerId);
    this.sidecars.sendOnConnect(connection, playerId);
    this.postGame.send(connection, playerId);
    // Only a flagged account waits on D1 (`checkStanding`); every other connect makes no D1 read.
    const accountId = this.singlePlayer ? undefined : this.aboard[playerId];
    if (accountId !== undefined && this.standingChecks.has(accountId) && !(await this.standingAllows(connection, accountId))) return;
    if (!this.live(connection)) return;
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
      this.clearConnectionView(connection.id);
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
    // A ping (#587) is one fixed frame, answered before the rate limit, as the runtime will answer it once it moves to
    // `setWebSocketAutoResponse` (#476). The gate below is temporary: clients mustn't rely on it.
    if (raw === PING_FRAME) {
      if (this.live(connection)) this.dedup.pong(connection);
      return;
    }
    // Drop messages from a socket whose token was released or revoked (#611), even before close finishes.
    // Handlers reach `act()` with no await after this check (except RPC joins' `account:` read), so checking at
    // dispatch is enough; do not add an await between here and `act()`.
    if (!this.live(connection)) return;
    const playerId = connection.state?.playerId;
    const by = playerId && this.body(playerId);
    if (!playerId || !by || !this.game) return;
    const { msg, reqId } = typeof raw === "string" ? parseGameEnvelope(raw) : { msg: null };
    const reply = (error: string | null) => this.reply(connection, reqId, error);
    // Malformed messages count too, so junk can't flood the room.
    if (!this.allow(this.limiter, playerId)) return reply("slow_down");
    if (!msg) return reply("malformed_message");
    if (isCheatMessage(msg) && !this.cheatsAllowed) return reply(CHEATS_DISABLED);
    if (reqId === undefined) return reply(await this.handle(msg, { connection, playerId, by, hooks: {} }));
    await this.dedup.run(playerId, reqId, msg.type, reply, (hooks) => this.handle(msg, { connection, playerId, by, hooks }));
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

  /**
   * What each message that isn't social (`SOCIAL_TYPES`) does, after the rate limit and the cheat gate. Each returns an
   * error code for the sender, or nothing.
   */
  private readonly handlers: MessageHandlers = {
    leaveShip: (_msg, { playerId, by, hooks }) => this.leaveShip(playerId, by, hooks),
    postGame: (msg, { playerId, hooks }) => this.postGame.submit(playerId, msg, hooks),
    spawnBot: (msg, { playerId }) => this.spawnBots(playerId, msg.character),
    chatPage: (msg, { connection, playerId, by }) => this.sendChatPage(connection, playerId, by, msg.channel, msg.page),
    chatSearch: ({ type: _, ...filter }, { connection, playerId, by }) => this.sendChatSearch(connection, playerId, by, filter),
    chatExport: (msg, { connection, playerId, by }) => this.sendChatExport(connection, playerId, by, msg.channel),
    // Read state (#400): stored per seat, never an input, and never answered, so a refusal, a rate limit and a count
    // that is no news look the same. Bot seats keep none.
    chatRead: (msg, { connection, playerId }) => this.sidecars.handleChatRead(playerId, msg.read, connection),
    // The room log's read point (#513): the same, under the same limit.
    // Not while watching (#514): the room log on screen is the teammate's, not the seat's.
    logRead: async (msg, { connection, playerId }) => (this.watchedBody(playerId) ? undefined : this.sidecars.handleLogRead(playerId, msg.read, connection)),
    note: (msg, { connection, playerId }) => this.sidecars.writeNote(playerId, (notes) => applyNoteEdit(notes, msg.tab, msg.text, msg.icon, msg.title), connection),
    noteDelete: (msg, { connection, playerId }) => this.sidecars.writeNote(playerId, (notes) => applyNoteDelete(notes, msg.tab), connection),
    watch: (msg, { playerId, by }) => this.watch(playerId, by, msg.target),
    setModel: async (msg, { playerId }) => this.setModel(playerId, msg),
    clearModel: async (msg, { playerId }) => this.setModel(playerId, msg),
    resync: async (_msg, { connection, playerId }) => {
      if (!this.allow(this.resyncLimiter, playerId)) return null;
      this.lastViews.delete(connection.id);
      this.sendView(connection, playerId);
      return null;
    },
    action: (msg, { playerId, by, hooks }) => this.queueAction(playerId, by, msg, hooks),
    // Never acked, so no hooks. A cell a roommate holds is refused here, not in the rules, so older records still replay
    // (#799); no await before `act` reads the game, so of two people picking one cell the first keeps it. `crowded` is
    // only for this check: it is never recorded.
    walk: async ({ crowded, ...msg }, { connection, playerId, by }) => {
      if (!crowded && this.game && cellTaken(this.game, by, msg)) {
        this.send(connection, { type: "walkRefused", x: msg.x, y: msg.y });
        return null;
      }
      return this.act({ ...msg, by }, undefined, this.bodyState(playerId)?.room);
    },
    clearQueue: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    acknowledgeTransfer: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    acknowledgeConversion: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    seeAnnouncement: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    cheat: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    roleCheat: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    cheatRoom: (msg, { by, hooks }) => this.act({ ...msg, by }, undefined, undefined, hooks),
    // The Superkube (#170): a human's, from the cheat room (or a teleport with infiniteMp, kubeRoomError). applyKube checks both again.
    kube: async (msg, { playerId, by, hooks }) => {
      const body = this.bodyState(playerId);
      if (this.isBotSeat(playerId) || !body) return "not_in_cheat_room";
      return kubeRoomError(body, msg.op) ?? this.act({ ...msg, by }, undefined, undefined, hooks);
    },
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
      const error = await this.clockAct(input);
      if (error) {
        logError("clock_failed", { roomId: this.name, kind: input.type, code: error });
        this.clockFailed();
        break;
      }
      this.clockRetry.succeed();
      this.clockFailures = 0;
    }
    await this.archiver.runDueSync();
    await this.postGame.runDueRetry();
    await this.archiver.runDueReclaim();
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
      const body = this.live(c) && c.state ? this.body(c.state.playerId) : undefined;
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
    // The sender's own messages this input appended (#589): chat, a thread's starter, an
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
      await this.afterSave(input.type, () => this.sidecars.markPostedRead(playerId, m.channel, m.seq));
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
    this.dedup.clearConnection(connection.id);
    this.clearConnectionView(connection.id);
    const playerId = connection.state?.playerId;
    if (!playerId) return;
    if (this.seatConnections(playerId, connection).length > 0) return;
    // The key lives only while its player is connected; the client sends it again on reconnect.
    if (this.singlePlayer && playerId === SINGLE_PLAYER_HUMAN) this.botDriver.dropCredentials();
  }

  override async onError(connection: Connection<SeatState>): Promise<void> {
    await this.onClose(connection);
  }

  private clearConnectionView(id: string): void {
    this.lastViews.delete(id);
    this.connViewSeq.delete(id);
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
      onCommit?: () => readonly string[] | void;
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
    const beforePostGame = this.postGame.eligibleConnected();
    // Commit: synchronous, and nothing on `this` changed before it.
    this.game = next.game;
    // The clock's cycle moves with the cycle input, never apart from it (#607).
    if (input.type === "cycle") this.clockCycle++;
    this.starts = next.starts;
    this.endedAt = next.endedAt;
    this.lastFull = next.full;
    this.inputs = next.seq + 1;
    const commitDeletes = onCommit?.() ?? [];
    onPosted?.(next.posted);
    const deletes = commitDeletes.length > 0 ? [...next.deletes, ...commitDeletes] : next.deletes;
    try {
      await this.persist(next.entries, deletes, next.memories);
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
    if (beforePostGame) await this.afterSave(kind, () => this.postGame.notifyAfterAct(beforePhase, beforePostGame));
    if (input.type === "toggleCheckbox") await this.afterSave(kind, () => this.sendChatEdit(input.channel, input.seq));
    // Saved with the next input; until then a restart only repeats an idempotent write.
    await this.afterSave(kind, () => this.releaseAccounts());
    await this.afterSave(kind, () => this.archiver.recordFinished());
    await this.afterSave(kind, () => this.archiver.copyReplay());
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
    // The player messages the input appended (`chat`, a thread's starter). A new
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


  /** The room is retired or reclaimed: nothing is retried. */
  private stopRetries(): void {
    this.archiver.stopRetries();
    this.postGame.stopRetry();
    this.clockRetry.succeed();
    this.clockFailures = 0;
  }

  /** One alarm, for the earliest action bar to run out, the next cycle, or post-game retries/cleanup. An alarm survives the room being evicted from memory. */
  private async scheduleTick(force = false): Promise<void> {
    const earliest = (times: (number | null)[]) =>
      times.reduce<number | null>((a, b) => (a === null ? b : b === null ? a : Math.min(a, b)), null);
    const bar = this.game?.phase === "playing" ? nextDue(this.game) : null;
    const cycle = this.game?.phase === "playing" ? this.nextCycleAt() : null;
    // A failed clock input waits out its backoff (#607); nothing on the clock once the game is over.
    const clock = earliest([bar, cycle]);
    const due = earliest([
      clock === null ? null : Math.max(clock, this.clockRetry.dueAt ?? 0),
      ...this.archiver.retryDueAts(),
      this.postGame.retryDueAt,
    ]);
    if (due === null) await this.ctx.storage.deleteAlarm();
    else if (force || (await this.ctx.storage.getAlarm()) !== due) await this.ctx.storage.setAlarm(due);
  }

  /** The body a seat plays now (rules: mind.ts); a Transfer moves it. */
  private body(seat: PlayerId): PlayerId | undefined {
    return this.game ? bodyOf(this.game, seat) : undefined;
  }

  /**
   * The body a seat watches now (#514): its saved mind's body, while `canWatch` allows it. A saved watch that no longer
   * is (the teammate died or was cured, the game ended) is cleared here, so it is never used again.
   */
  private watchedBody(seat: PlayerId): PlayerId | undefined {
    const mind = this.sidecars.watchedMind(seat);
    if (mind === undefined || !this.game) return undefined;
    const target = bodyOf(this.game, mind);
    const viewer = this.body(seat);
    if (target !== undefined && viewer !== undefined && canWatch(this.game, viewer, target)) return target;
    this.sidecars.setWatch(seat, null).catch((e) => logWarn("watch_clear_failed", { roomId: this.name, seat, ...failure(e) }));
    return undefined;
  }

  /** The body of the mind a seat saved to watch (#514), allowed or not: for a room-scoped broadcast to reach the watcher. */
  private watchedMindBody(seat: PlayerId): PlayerState | undefined {
    const mind = this.sidecars.watchedMind(seat);
    return mind === undefined ? undefined : this.bodyState(mind);
  }

  /** The body that reads `channel` for a seat playing `by`: its own, or while watching, as `spectatorReader` says (#514). */
  private chatReader(seat: PlayerId, by: PlayerId, channel: ChannelId): PlayerId {
    const watched = this.watchedBody(seat);
    return watched && this.game ? spectatorReader(this.game, by, watched, channel) : by;
  }

  /**
   * A `watch` message (#514): a dead Mush starts watching a living Mush teammate (`canWatch`), by body, or stops with
   * null. The teammate's mind is saved, and every connection of the seat gets its view again. Bot seats never watch.
   */
  private async watch(seat: PlayerId, by: PlayerId, target: PlayerId | null): Promise<string | null> {
    if (!this.game || this.isBotSeat(seat)) return CANT_WATCH;
    if (target === null) {
      await this.sidecars.setWatch(seat, null);
    } else {
      const mind = this.game.players.find((p) => p.id === target)?.mind;
      if (mind === undefined || !canWatch(this.game, by, target)) return CANT_WATCH;
      await this.sidecars.setWatch(seat, mind);
    }
    for (const conn of this.seatConnections(seat)) this.sendView(conn, seat);
    return null;
  }

  /** Sends every connection its view, or with `room`, only those of people in that room. */
  private broadcastViews(room?: string): void {
    for (const conn of this.getConnections<SeatState>()) {
      if (!this.live(conn)) continue;
      const playerId = conn.state?.playerId;
      if (!playerId) continue;
      // A watcher (#514) also hears their teammate's room, even when the teammate just died or was cured there.
      if (room !== undefined && this.bodyState(playerId)?.room !== room && this.watchedMindBody(playerId)?.room !== room) continue;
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
      if (!seat) continue;
      // A watcher (#514) reads the channel as `spectatorReader` says: their own graveyard, or the teammate's channels.
      const watched = this.watchedBody(seat);
      const viewer = this.body(seat);
      const reader = watched && viewer ? spectatorReader(game, viewer, watched, channel) : viewer;
      const body = reader && game.players.find((p) => p.id === reader);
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
    const source = this.game ? chatPageSource(this.game, this.chatReader(seat, by, channel), channel, page) : null;
    const stored = source === "stored" ? await this.ctx.storage.get<ChatMessage[]>(chatPageKey(channel, page)) : undefined;
    // Not the channel: a private channel's existence is hidden.
    if (source === "stored" && !stored) logWarn("chat_page_missing", { roomId: this.name, page });
    // The body again: a Transfer may have moved the seat, or the watched teammate (#514), while storage was read.
    const body = this.body(seat);
    const messages = this.game && body ? chatPageView(this.game, this.chatReader(seat, body, channel), channel, page, stored) : null;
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
    const candidates = await this.searchCandidates(by, filter);
    // A watcher (#514) also searches what the teammate reads; `spectatorSearchResults` keeps each side to its channels.
    const watchedAtStart = this.watchedBody(seat);
    const watchedCandidates = watchedAtStart ? await this.searchCandidates(watchedAtStart, filter) : [];
    // The bodies again: a Transfer may have moved the seat, or the watched teammate, while storage was read.
    const now = this.body(seat);
    const watched = this.watchedBody(seat);
    const { hits, more } =
      !this.game || !now
        ? { hits: [], more: false }
        : watched
          ? spectatorSearchResults(this.game, now, watched, candidates, watched === watchedAtStart ? watchedCandidates : await this.searchCandidates(watched, filter))
          : chatSearchResults(this.game, now, candidates);
    this.send(conn, { type: "chatSearch", ...filter, hits, more });
  }

  /** A chat search's candidates for one body (`chatSearchScan`), reading stored pages in rounds of 128 keys. */
  private async searchCandidates(by: PlayerId, filter: ChatSearchFilter): Promise<ChatMessage[]> {
    const body = this.game?.players.find((p) => p.id === by);
    // No body, no channels: the same empty answer as a search that found nothing.
    if (!this.game || !body) return [];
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
    return step.value;
  }

  /**
   * Answers a `chatExport` (#701, chatExport.ts): whether the body the seat plays now may read the channel is checked
   * before any storage read. Full pages held in the state are copied first; then the stored pages still wanted are read
   * in rounds, 128 keys a call, asking again after each round since pages may seal meanwhile. The answer is built for
   * the body the seat plays at the end (`chatExportView`). Every refusal is the same error; the rate limit has its own.
   * Not an input: nothing is recorded and no view changes.
   */
  private async sendChatExport(conn: Connection, seat: PlayerId, by: PlayerId, channel: ChannelId): Promise<void> {
    if (!this.allow(this.exportLimiter, seat)) {
      this.send(conn, { type: "error", message: "too_many_exports" });
      return;
    }
    if (!this.game || !chatExportPages(this.game, this.chatReader(seat, by, channel), channel)) {
      this.send(conn, { type: "error", message: CHAT_EXPORT_UNAVAILABLE });
      return;
    }
    const have: Map<number, readonly ChatMessage[]> = chatExportHeld(this.game, channel);
    // Each round reads every page wanted then; a later round only meets pages sealed during the reads.
    for (let round = 0; round < 4; round++) {
      const body = this.body(seat);
      const wanted = this.game && body ? chatExportWanted(this.game, this.chatReader(seat, body, channel), channel, have) : [];
      if (wanted.length === 0) break;
      for (let i = 0; i < wanted.length; i += 128) {
        const pages = wanted.slice(i, i + 128);
        const got = await this.ctx.storage.get<ChatMessage[]>(pages.map((page) => chatPageKey(channel, page)));
        for (const page of pages) {
          const messages = got.get(chatPageKey(channel, page));
          // Not the channel: a private channel's existence is hidden.
          if (!messages) logWarn("chat_export_missing", { roomId: this.name, page });
          have.set(page, messages ?? []);
        }
      }
    }
    // The body again: a Transfer may have moved the seat, or the watched teammate (#514), while storage was read.
    const body = this.body(seat);
    const messages = this.game && body ? chatExportView(this.game, this.chatReader(seat, body, channel), channel, have) : null;
    this.send(conn, messages ? { type: "chatExport", channel, messages } : { type: "error", message: CHAT_EXPORT_UNAVAILABLE });
  }

  /** A seat's live open connections, except `except`. */
  private seatConnections(seat: PlayerId, except?: Connection): Connection<SeatState>[] {
    return [...this.getConnections<SeatState>()].filter((c) => this.live(c) && c.state?.playerId === seat && c.id !== except?.id);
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

  /**
   * `playerId` is the seat; it gets its current body's view, or while it watches a teammate (#514) the spectator view
   * of the teammate's current body (`watchedBody` checks it is still allowed first). Full `view` on connect, wake,
   * perspective/body change or `resync`; incremental `viewDiff` otherwise (#338).
   */
  private sendView(conn: Connection, playerId: PlayerId): void {
    const by = this.body(playerId);
    if (!this.game || !by) return;
    const watched = this.watchedBody(playerId);
    const spectator = watched ? spectatorViewFor(this.game, watched, by, "teammate") : null;
    const shown = spectator ? watched : by;
    const body = this.game.players.find((p) => p.id === shown);
    const comatose = this.game.phase === "playing" && body !== undefined && isComatose(body);
    const next = spectator ?? viewFor(this.game, by);
    const reader = spectator ? `watch:${watched}:${by}` : `seat:${by}`;
    const meta: Omit<ViewMeta, "now"> = {
      cheatsAllowed: this.cheatsAllowed,
      botSpawning: this.devServer && this.cheatsAllowed && this.game.preselection,
      nextCycleAt: comatose ? null : this.nextCycleAt(),
      botsPaused: comatose ? null : this.botDriver.paused(),
    };
    const now = Date.now();
    const prev = this.lastViews.get(conn.id);
    if (!prev || prev.reader !== reader) {
      const seq = (this.connViewSeq.get(conn.id) ?? 0) + 1;
      const msg: GameServerMessage = { type: "view", seq, view: next, ...meta, now };
      if (!this.send(conn, msg)) {
        this.clearConnectionView(conn.id);
        return;
      }
      this.connViewSeq.set(conn.id, seq);
      this.lastViews.set(conn.id, { reader, seq, view: detachView(next), meta });
      this.sidecars.afterView(conn, playerId);
      return;
    }
    const diff = diffView(prev.view, next);
    const metaChanged =
      prev.meta.cheatsAllowed !== meta.cheatsAllowed ||
      prev.meta.botSpawning !== meta.botSpawning ||
      prev.meta.nextCycleAt !== meta.nextCycleAt ||
      prev.meta.botsPaused !== meta.botsPaused;
    if (diff === undefined && !metaChanged) return;
    const seq = (this.connViewSeq.get(conn.id) ?? prev.seq) + 1;
    const msg: GameServerMessage = { type: "viewDiff", base: prev.seq, seq, ...(diff !== undefined && { diff }), ...meta, now };
    if (!this.send(conn, msg)) {
      this.clearConnectionView(conn.id);
      return;
    }
    this.connViewSeq.set(conn.id, seq);
    this.lastViews.set(conn.id, { reader, seq, view: diff === undefined ? prev.view : (applyDiff(prev.view, clone(diff)) as PlayerView), meta });
    this.sidecars.afterView(conn, playerId);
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
      ...(this.endedAt !== null && { endedAt: this.endedAt }),
      ...this.archiver.snapshotFields(),
      ackedIds: this.dedup.liveAckedIds(),
    };
    const writes: Promise<unknown>[] = [];
    // Storage deletes at most 128 keys a call.
    for (let i = 0; i < deletes.length; i += 128) writes.push(this.ctx.storage.delete(deletes.slice(i, i + 128)));
    // Each bot's memory goes in the same put as the game (#440), so the two can't disagree after a crash.
    writes.push(this.ctx.storage.put({ ...entries, ...memories, game: stored }));
    await Promise.all(writes);
  }

  /** Whether a socket's token still holds its seat (#611): false from the moment a leave commits or a session is revoked. */
  private live(connection: Connection<SeatState>): boolean {
    return connection.state !== null && this.tokens[connection.state.token] === connection.state.playerId;
  }

  /**
   * The one place a message goes out. Drops anything addressed to a socket whose token is no longer live (#611),
   * covering every broadcast loop and async reply (`sendChatPage`, `sendChatSearch`, `sendChatExport`). A socket that
   * closed or errored throws on send; that is ignored here, as partyserver does, so the steps after a save always run.
   */
  private send(connection: Connection, msg: GameServerMessage): boolean {
    // Only sockets with seat state are checked: one without has no seat to leak.
    const conn = connection as Connection<SeatState>;
    if (conn.state && !this.live(conn)) return false;
    try {
      connection.send(JSON.stringify(msg));
      return true;
    } catch {
      // Closed: it gets nothing more.
      return false;
    }
  }
}

/**
 * Detaches a cached `PlayerView` baseline from `this.game` so nested references (`skills`, `spot`, `cheats`,
 * `resources`, etc.) cannot drift in place while keeping `O(1)` reference sharing on frozen `rooms` (#338).
 */
function detachView(view: PlayerView): PlayerView {
  const { rooms, ...rest } = view;
  return { ...clone(rest), rooms };
}
