// Post-game commentary & upvotes (#630, #631, #634) for GameRoom: eligibility, broadcasting, submission validation
// and moderation, DO storage, and idempotent D1 flushing with backoff.

import type { Connection } from "partyserver";
import {
  cleanPostGameSubmission,
  MAX_POST_GAME_COMMENTARY_LENGTH,
  MAX_POST_GAME_COMMENTARY_LINES,
  MAX_POST_GAME_UPVOTES,
  moderateChat,
  postGameViewFor,
  type BlockedText,
  type GameClientMessage,
  type GameServerMessage,
  type GameState,
  type PlayerId,
  type PlayerState,
  type PostGameSubmission,
} from "@mush2/shared";
import { Backoff } from "./backoff.ts";
import { gameStoreFor, hasFinishedRow } from "./gameStore.ts";
import { failure, logError, logWarn } from "./log.ts";
import type { ActHooks } from "./requestDedup.ts";

/** Where a seat's post-game commentary and upvotes are kept (#630): outside the snapshot, the record and `viewFor`. */
const POST_GAME_PREFIX = "postGame:";
const postGameKey = (seat: PlayerId) => `${POST_GAME_PREFIX}${seat}`;
/** Retry backoff for writing pending post-game submissions to D1 (#634). */
const POST_GAME_RETRY_MS = 60_000;
const POST_GAME_RETRY_MAX_MS = 60 * 60_000;
/** Consecutive failed post-game saves (#634) after which each failure is logged as an error, not a warning (~30 minutes). */
const POST_GAME_LOUD_AFTER = 5;

/** What post-game management reads and calls on its room. */
export interface PostGameHost {
  roomId(): string;
  env(): Env;
  game(): GameState | null;
  singlePlayer(): boolean;
  listed(): boolean;
  bodyState(seat: PlayerId): PlayerState | undefined;
  connections(): Iterable<{ conn: Connection; seat: PlayerId }>;
  send(connection: Connection, msg: GameServerMessage): void;
  recordBlocked(seat: PlayerId, type: BlockedText["type"], raw: string, reason: BlockedText["reason"]): Promise<void>;
  freeSeat(seat: PlayerId): Promise<void>;
  scheduleTick(): Promise<void>;
  storage(): Pick<DurableObjectStorage, "list" | "put">;
}

export class PostGameManager {
  /**
   * Each seat's post-game submission (#630), all loaded in `onStart` and saved under `postGameKey` once submitted.
   * Keyed by seat (the mind), so commentary and upvotes follow a Transfer. Not game state: never in the snapshot, the
   * record or `viewFor`. Written to D1 for good once the game is listed (#634, `flush`), where they are public.
   */
  private submissions = new Map<PlayerId, PostGameSubmission>();
  /** Seats whose post-game submission is already written to D1 (#634), loaded from `saved: true` in `postGame:<seat>`. */
  private saved = new Set<PlayerId>();
  /** When to try writing pending post-game submissions to D1 again (`flush`, #634), and one at a time. */
  private retry = new Backoff(POST_GAME_RETRY_MS, POST_GAME_RETRY_MAX_MS);
  private flushing: Promise<void> | null = null;
  /** Post-game saves that failed in a row since this instance started; logged as errors from `POST_GAME_LOUD_AFTER`. */
  private failures = 0;

  constructor(private readonly host: PostGameHost) {}

  /** Loads every seat's post-game submission from DO storage on start. */
  async load(): Promise<void> {
    for (const [key, raw] of await this.host.storage().list({ prefix: POST_GAME_PREFIX })) {
      const cleaned = cleanPostGameSubmission(raw);
      if (cleaned) {
        const seat = key.slice(POST_GAME_PREFIX.length);
        this.submissions.set(seat, cleaned);
        if (typeof raw === "object" && raw !== null && (raw as { saved?: unknown }).saved === true) this.saved.add(seat);
      }
    }
  }

  /** Whether `seat` has already submitted post-game commentary/upvotes. */
  hasSubmitted(seat: PlayerId): boolean {
    return this.submissions.has(seat);
  }

  /** A snapshot of submissions so far, for `recordFinished` to include in the `games` batch. */
  snapshot(): Map<PlayerId, PostGameSubmission> {
    return new Map(this.submissions);
  }

  /**
   * Marks the submissions included in `recordFinished` as saved to D1 and returns the DO storage entries to persist
   * alongside `listed = true`.
   */
  markIncludedAsSaved(included: ReadonlyMap<PlayerId, PostGameSubmission>): Record<string, unknown> {
    const entries: Record<string, unknown> = {};
    for (const [seat, sub] of included) {
      this.saved.add(seat);
      entries[postGameKey(seat)] = { ...sub, saved: true };
    }
    return entries;
  }

  /** Consecutive failed D1 saves since this instance started (for reclaim logging). */
  get failureCount(): number {
    return this.failures;
  }

  /** Next due retry timestamp, or null when nothing is scheduled. */
  get retryDueAt(): number | null {
    return this.retry.dueAt;
  }

  /** Schedules an immediate retry on start if the game is ended, listed, and still has unsaved submissions. */
  scheduleRetryIfPending(): void {
    if (this.host.game()?.phase === "ended" && this.host.listed() && this.hasPending()) {
      this.retry.dueAt = Date.now();
    }
  }

  /** Runs `flush()` if the retry backoff is due. */
  async runDueRetry(): Promise<void> {
    if (this.retry.due()) await this.flush();
  }

  /** Stops any pending retry when the room is retired or reclaimed. */
  stopRetry(): void {
    this.retry.succeed();
  }

  /** Clears all in-memory post-game state when the room is retired or reclaimed. */
  clear(): void {
    this.submissions.clear();
    this.saved.clear();
  }

  /**
   * Whether any multiplayer post-game submission hasn't been written to D1 yet (#634). Never for a game with no
   * `games` row (`hasFinishedRow`): writing would fail on every try and hold the room's storage forever.
   */
  hasPending(): boolean {
    const game = this.host.game();
    if (this.host.singlePlayer() || !game || game.ending === "retired" || !hasFinishedRow(game)) return false;
    for (const seat of this.submissions.keys()) {
      if (!this.saved.has(seat)) return true;
    }
    return false;
  }

  /**
   * Writes every post-game submission not yet saved to D1 (#634), one run at a time. Idempotent; a failure backs off on
   * `retry` and is tried again from the alarm. Reclaim waits until none are pending. A caller that arrives during a run
   * waits for it and then checks again, so a submission made as a run finishes isn't left behind.
   */
  async flush(): Promise<void> {
    while (this.flushing !== null) await this.flushing;
    if (!this.hasPending()) return;
    // Backing off after a failure: the alarm tries again when it is due.
    if (this.retry.dueAt !== null && !this.retry.due()) return;
    this.flushing = this.tryFlush().finally(() => (this.flushing = null));
    await this.flushing;
  }

  private async tryFlush(): Promise<void> {
    if (this.host.singlePlayer() || !this.host.listed() || this.host.game()?.phase !== "ended") return;
    while (this.hasPending()) {
      const pending = [...this.submissions.entries()].filter(([seat]) => !this.saved.has(seat));
      for (const [seat, sub] of pending) {
        try {
          await gameStoreFor(this.host.env()).recordPostGame(this.host.roomId(), seat, sub);
          this.saved.add(seat);
          await this.host.storage().put(postGameKey(seat), { ...sub, saved: true });
        } catch (e) {
          this.failures++;
          const fields = { roomId: this.host.roomId(), seat, attempt: this.failures, ...failure(e) };
          if (this.failures >= POST_GAME_LOUD_AFTER) logError("post_game_save_stuck", fields);
          else logWarn("post_game_save_failed", fields);
          this.retry.fail();
          await this.host.scheduleTick();
          return;
        }
      }
    }
    this.failures = 0;
    this.retry.succeed();
  }

  /**
   * Whether `seat` may see post-game commentary and upvote counts (#630): multiplayer only, non-bot and non-unclaimed,
   * dead while playing (after pre-selection) or anyone once the game has ended. Never a living seat while playing.
   */
  canSee(seat: PlayerId): boolean {
    const game = this.host.game();
    if (this.host.singlePlayer() || !game || game.ending === "retired") return false;
    const body = this.host.bodyState(seat);
    if (!body || body.isBot || body.unclaimed) return false;
    return game.phase === "ended" || (!game.preselection && !body.alive);
  }

  /** Snapshot of connected seats eligible for post-game before an input commits, or null in single player. */
  eligibleConnected(): Set<PlayerId> | null {
    if (this.host.singlePlayer()) return null;
    const eligible = new Set<PlayerId>();
    for (const { seat } of this.host.connections()) {
      if (this.canSee(seat)) eligible.add(seat);
    }
    return eligible;
  }

  /** Sends the post-game standing to one connection if its seat is allowed to see it (#630). */
  send(conn: Connection, seat: PlayerId): void {
    const game = this.host.game();
    if (!game || !this.canSee(seat)) return;
    this.host.send(conn, { type: "postGame", ...postGameViewFor(game, seat, this.submissions) });
  }

  /** Sends the post-game standing to every connected eligible seat, except `exceptSeat` if given. */
  broadcast(exceptSeat?: PlayerId): void {
    if (this.host.singlePlayer() || !this.host.game()) return;
    for (const { conn, seat } of this.host.connections()) {
      if (seat !== exceptSeat && this.canSee(seat)) this.send(conn, seat);
    }
  }

  /**
   * After an input commits, sends `postGame` to seats that just became eligible (died, or the game ended). Never on a
   * Transfer while playing: a message right after one would reveal it to the dead.
   */
  notifyAfterAct(beforePhase: GameState["phase"], beforeEligible: ReadonlySet<PlayerId>): void {
    const game = this.host.game();
    if (this.host.singlePlayer() || !game) return;
    if (beforePhase !== "ended" && game.phase === "ended") {
      this.broadcast();
      return;
    }
    for (const { conn, seat } of this.host.connections()) {
      if (!beforeEligible.has(seat) && this.canSee(seat)) this.send(conn, seat);
    }
  }

  /**
   * One final post-game submission per player (#630, #631): multiplayer only, for dead players while the game runs
   * (replacing `leaveShip` for the dead) or for anyone once the game has ended. Submitting always frees the seat's
   * account and closes its sockets with 4001 so the player returns to the lobby. Commentary is moderated like chat;
   * upvotes target other seats with a player (stored by mind, so they follow a Transfer).
   */
  async submit(seat: PlayerId, msg: Extract<GameClientMessage, { type: "postGame" }>, hooks: ActHooks): Promise<string | null> {
    const game = this.host.game();
    if (!game) return "no_game";
    if (this.host.singlePlayer()) return "not_multiplayer";
    if (!this.canSee(seat)) return "cant_submit_post_game";
    if (this.submissions.has(seat)) return "already_submitted";
    if (msg.upvotes.length > MAX_POST_GAME_UPVOTES) return "invalid_upvote";
    const upvoteMinds: PlayerId[] = [];
    for (const targetId of msg.upvotes) {
      const target = game.players.find((p) => p.id === targetId);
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
        await this.host.recordBlocked(seat, "postGame", msg.commentary, mod.reason);
        return mod.reason;
      }
      commentary = mod.text;
    }
    const submission: PostGameSubmission = { commentary, upvotes: upvoteMinds };
    this.submissions.set(seat, submission);
    try {
      await this.host.storage().put(postGameKey(seat), submission);
    } catch (e) {
      this.submissions.delete(seat);
      throw e;
    }
    hooks.onSaved?.();
    this.broadcast(seat);
    if (this.host.listed()) await this.flush();
    await this.host.freeSeat(seat);
    return null;
  }
}
