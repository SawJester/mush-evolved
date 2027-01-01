// D1/R2 archival and storage-reclamation lifecycle for GameRoom:
// - running-ships row (#431): `recordShip`
// - finished-games list entry (#155): `recordFinished`
// - replay & moderation copy to R2 (#336, #339): `copyReplay`
// - 48-hour storage reclamation (#339): `reclaimStorage`

import {
  replayKeys,
  SINGLE_PLAYER_HUMAN,
  type GameSetup,
  type GameState,
  type LobbyLanguage,
  type PlayerId,
  type PostGameSubmission,
  type RateLimitCount,
  type ReplayModeration,
  type SeatStart,
} from "@mush2/shared";
import { Backoff } from "./backoff.ts";
import { finishedEntry, gameStoreFor } from "./gameStore.ts";
import { failure, logError, logWarn } from "./log.ts";
import {
  copyReplay,
  copyReplayChat,
  ReplayInputCountError,
  ReplayMissingError,
  updateReplayModeration,
  verifyReplay,
  type ReplayBucket,
} from "./replayStore.ts";
import { shipRow, shipStoreFor } from "./shipStore.ts";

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
/** Most `moderation.json` rewrites in one reclaim (#972); if something new still arrives during each, reclaim backs off. */
const MAX_MODERATION_MERGES = 5;
/** The tombstone a reclaimed room keeps (#339): marks it retired, so a stale join can't overwrite its R2 replay. */
export const RECLAIMED_KEY = "reclaimed";

/** Archival fields stored inside `StoredRoom`. */
export interface StoredArchiveState {
  listed: boolean;
  shipRecorded?: boolean;
  replayReady: boolean;
  /** The room's `inputs` count when the replay was last copied to R2; caps recovery re-copies to once per count. */
  copiedInputs?: number;
  /** How many `blocked:*` entries have been written into `moderation.json` (#972). */
  copiedBlocked?: number;
  /** Reclaim found part of the R2 replay missing and re-copied it once; caps that recovery to one try. */
  missingRecopied?: boolean;
  reclaimAt?: number;
}

/** What the archiver reads and calls on its room. */
export interface RoomArchiverHost {
  roomId(): string;
  env(): Env;
  game(): GameState | null;
  language(): LobbyLanguage | null;
  singlePlayer(): boolean;
  endedAt(): number | null;
  starts(): Record<PlayerId, SeatStart> | null;
  accounts(): Readonly<Record<PlayerId, string>>;
  aboardCount(): number;
  inputs(): number;
  rateLimited(): RateLimitCount[];
  storage(): Pick<DurableObjectStorage, "get" | "put" | "deleteAll" | "list">;
  persist(entries?: Record<string, unknown>): Promise<void>;
  scheduleTick(): Promise<void>;
  releaseAccounts(force?: boolean): Promise<void>;
  postGameSnapshot(): Map<PlayerId, PostGameSubmission>;
  markPostGameSaved(included: ReadonlyMap<PlayerId, PostGameSubmission>): Record<string, unknown>;
  hasPendingPostGame(): boolean;
  flushPostGame(): Promise<void>;
  postGameFailureCount(): number;
  /** Runs synchronously before `storage.deleteAll()` (e.g. dropping queued note writes). */
  beforeDeleteAll(): void;
  /** Runs after `deleteAll()` + tombstone write to clear room memory and close sockets. */
  onReclaimed(): void;
}

export class RoomArchiver {
  /** The finished game is in the list (#155), or needs no entry. */
  listed = false;
  /** The running-ships row (#431, `recordShip`) is written. */
  shipRecorded = false;
  /** The history's copy to R2 (#336) is done. */
  replayReady = false;
  /** `host.inputs()` as of the last completed `copyReplay` to R2, or null if not recorded. */
  copiedInputs: number | null = null;
  /** How many `blocked:*` entries have been written into `moderation.json`, or null if not recorded (#972). */
  copiedBlocked: number | null = null;
  /** Reclaim already re-copied a replay that R2 was missing (once only, so a broken bucket can't cause a write loop). */
  missingRecopied = false;
  /** When to try writing the running-ships row again. */
  shipRetry = new Backoff(LIST_RETRY_MS, LIST_RETRY_MAX_MS);
  /** When to try writing the finished game's entry again (`recordFinished`). */
  listRetry = new Backoff(LIST_RETRY_MS, LIST_RETRY_MAX_MS);
  /** When to try copying the replay to R2 again. */
  replayRetry = new Backoff(REPLAY_RETRY_MS, REPLAY_RETRY_MAX_MS);
  /** When to delete room storage after archiving (#339): 48 hours out, then backing off after a failure. */
  reclaim = new Backoff(RECLAIM_RETRY_MS, RECLAIM_RETRY_MAX_MS);

  private recordingShip: Promise<void> | null = null;
  private recordingFinished: Promise<void> | null = null;
  private copying: Promise<void> | null = null;

  constructor(private readonly host: RoomArchiverHost) {}

  /**
   * Restores archival flags from the room's snapshot on start and schedules immediate retries for any incomplete jobs.
   * Returns true if `reclaimAt` was newly computed and should be persisted.
   */
  restore(stored: StoredArchiveState, phase: GameState["phase"]): boolean {
    this.listed = stored.listed;
    this.shipRecorded = stored.shipRecorded ?? false;
    this.replayReady = stored.replayReady;
    this.copiedInputs = stored.copiedInputs ?? null;
    this.copiedBlocked = stored.copiedBlocked ?? null;
    this.missingRecopied = stored.missingRecopied ?? false;
    // A running ship whose row wasn't written (or saved as written): try at once. Idempotent.
    if (phase === "playing" && !this.shipRecorded) this.shipRetry.dueAt = Date.now();
    // A finished game whose entry wasn't written yet: try at once.
    if (phase === "ended" && !this.listed) this.listRetry.dueAt = Date.now();
    // The same for its history's copy, which may have failed partway.
    if (phase === "ended" && !this.replayReady) this.replayRetry.dueAt = Date.now();
    this.reclaim.dueAt =
      stored.reclaimAt ?? (phase === "ended" && this.listed && this.replayReady ? Date.now() + RECLAIM_DELAY_MS : null);
    return this.reclaim.dueAt !== null && stored.reclaimAt === undefined;
  }

  /** Resets flags when a new game launches. */
  resetForLaunch(): void {
    this.listed = false;
    this.shipRecorded = false;
    this.replayReady = false;
    this.copiedInputs = null;
    this.copiedBlocked = null;
    this.missingRecopied = false;
    this.stopRetries();
  }

  /** Fields to embed in `StoredRoom` on `persist()`. */
  snapshotFields(): StoredArchiveState {
    return {
      listed: this.listed,
      shipRecorded: this.shipRecorded,
      replayReady: this.replayReady,
      ...(this.copiedInputs !== null && { copiedInputs: this.copiedInputs }),
      ...(this.copiedBlocked !== null && { copiedBlocked: this.copiedBlocked }),
      ...(this.missingRecopied && { missingRecopied: true }),
      ...(this.reclaim.dueAt !== null && { reclaimAt: this.reclaim.dueAt }),
    };
  }

  /** All retry timestamps for `scheduleTick()`. */
  retryDueAts(): (number | null)[] {
    return [this.shipRetry.dueAt, this.listRetry.dueAt, this.replayRetry.dueAt, this.reclaim.dueAt];
  }

  /** Runs any due D1/R2 sync retries (`ship`, `list`, `replay`). */
  async runDueSync(): Promise<void> {
    if (this.shipRetry.due()) await this.recordShip();
    if (this.listRetry.due()) await this.recordFinished();
    if (this.replayRetry.due()) await this.copyReplay();
  }

  /** Runs `reclaimStorage()` if due (called after `postGame.runDueRetry()`). */
  async runDueReclaim(): Promise<void> {
    if (this.reclaim.due()) await this.reclaimStorage();
  }

  /** Clears all pending retries when the room is retired or reclaimed. */
  stopRetries(): void {
    this.shipRetry.succeed();
    this.listRetry.succeed();
    this.replayRetry.succeed();
    this.reclaim.succeed();
  }

  /**
   * Writes the running-ships row (#431) after launch, without the game waiting on it: a failure is tried again from
   * the alarm with backoff (`shipRetry`). Idempotent. A game that has ended by then writes nothing: its row would
   * never be deleted.
   */
  recordShip(): Promise<void> {
    this.recordingShip ??= this.tryRecordShip().finally(() => (this.recordingShip = null));
    return this.recordingShip;
  }

  private async tryRecordShip(): Promise<void> {
    const game = this.host.game();
    if (this.shipRecorded || !game) return;
    if (game.phase !== "playing") {
      this.shipRetry.succeed();
      return;
    }
    try {
      const setup = await this.host.storage().get<GameSetup>("setup");
      await shipStoreFor(this.host.env()).launched(
        shipRow(game, {
          roomId: this.host.roomId(),
          language: this.host.language(),
          singlePlayer: this.host.singlePlayer(),
          launchedAt: setup?.launchedAt ?? Date.now(),
        }),
      );
      this.shipRecorded = true;
      this.shipRetry.succeed();
    } catch (e) {
      logWarn("record_ship_failed", { roomId: this.host.roomId(), ...failure(e) });
      this.shipRetry.fail();
      await this.host.scheduleTick();
    }
  }

  /**
   * Once the game has ended, writes its entry to the list of finished games in D1 (#155), once. The write isn't
   * atomic with the room's storage, so it is idempotent; a failure is tried again from the alarm with backoff
   * (`listRetry`), since a finished game takes no more inputs.
   */
  recordFinished(): Promise<void> {
    this.recordingFinished ??= this.tryRecordFinished().finally(() => (this.recordingFinished = null));
    return this.recordingFinished;
  }

  private async tryRecordFinished(): Promise<void> {
    const game = this.host.game();
    if (this.listed || game?.phase !== "ended") return;
    const endedAt = this.host.endedAt() ?? Date.now();
    // A launch write still under way finishes first, so it can't land after the row is deleted.
    await this.recordingShip;
    this.shipRetry.succeed();
    try {
      const setup = await this.host.storage().get<GameSetup>("setup");
      const included = this.host.postGameSnapshot();
      const entry = finishedEntry(game, {
        roomId: this.host.roomId(),
        language: this.host.language(),
        singlePlayer: this.host.singlePlayer(),
        startedAt: setup?.launchedAt ?? endedAt,
        endedAt,
        rulesVersion: setup?.rulesVersion ?? "",
        starts: this.host.starts() ?? {},
        accounts: this.host.accounts(),
        postGame: included,
      });
      // The running-ships row goes with the entry, in one batch (#431); a game with no entry deletes it alone.
      if (entry) await gameStoreFor(this.host.env()).recordFinished(entry);
      else await shipStoreFor(this.host.env()).ended(this.host.roomId());
      // Only a written `games` row holds submissions; without one there is nothing to attach them to (`hasPendingPostGame`).
      const savedPostGame = entry && !this.host.singlePlayer() ? this.host.markPostGameSaved(included) : {};
      this.listed = true;
      this.listRetry.succeed();
      if (this.replayReady) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.host.persist(savedPostGame);
      if (this.host.hasPendingPostGame()) await this.host.flushPostGame();
    } catch (e) {
      logWarn("list_finished_failed", { roomId: this.host.roomId(), ...failure(e) });
      this.listRetry.fail();
    }
  }

  /**
   * Once the game has ended, copies its history and moderator data to R2 (#336, #339, replayStore.ts). `replayReady`
   * is set only after every chunk, `moderation.json`, and the index are written; a failure is tried again from the
   * alarm with backoff (`replayRetry`), apart from the listing so neither outage holds up the other.
   */
  copyReplay(): Promise<void> {
    this.copying ??= this.tryCopyReplay().finally(() => (this.copying = null));
    return this.copying;
  }

  private async uploadReplay(bucket: ReplayBucket) {
    const game = this.host.game();
    const setup = await this.host.storage().get<GameSetup>("setup");
    return copyReplay(
      this.host.storage(),
      bucket,
      {
        roomId: this.host.roomId(),
        rulesVersion: setup?.rulesVersion ?? "",
        endedAt: this.host.endedAt() ?? Date.now(),
        // Multiplayer cycles run on a clock (`nextCycleAt`); single player's end by End cycle. Not hidden information.
        realTime: !this.host.singlePlayer(),
        starts: this.host.starts() ?? {},
        moments: game?.keyMoments ?? null,
        rateLimited: this.host.rateLimited(),
      },
      game?.chat ?? [],
    );
  }

  private async tryCopyReplay(): Promise<void> {
    const game = this.host.game();
    if (this.replayReady || game?.phase !== "ended") return;
    // A single-player game played without an account is never recorded (#155, #332), so nobody can ever read its replay.
    if (this.host.singlePlayer() && this.host.accounts()[SINGLE_PLAYER_HUMAN] === undefined) {
      this.replayReady = true;
      this.replayRetry.succeed();
      if (this.listed) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.host.persist();
      return;
    }
    try {
      const bucket = this.host.env().REPLAYS;
      if (!bucket) throw new Error("no REPLAYS bucket bound");
      const { blockedCount } = await this.uploadReplay(bucket);
      this.replayReady = true;
      this.copiedInputs = this.host.inputs();
      this.copiedBlocked = blockedCount;
      this.replayRetry.succeed();
      if (this.listed) this.reclaim.dueAt ??= Date.now() + RECLAIM_DELAY_MS;
      await this.host.persist();
    } catch (e) {
      logWarn("replay_copy_failed", { roomId: this.host.roomId(), ...failure(e) });
      this.replayRetry.fail();
    }
  }

  /**
   * Reclaims all Durable Object storage 48 hours after a finished game is both listed and copied to R2 (#339).
   * Frees every account still held for post-game first (#631), verifies every R2 object (`index.json`, chunks,
   * `chat.json.gz`, written first if missing, `moderation.json`), and merges any post-game blocked text and
   * rate-limit counts into `moderation.json` (#972) before deleting; on failure, keeps storage and retries with
   * backoff from the alarm.
   */
  async reclaimStorage(): Promise<void> {
    if (this.host.game()?.phase !== "ended" || !this.listed || !this.replayReady) {
      this.reclaim.succeed();
      return;
    }
    await this.host.releaseAccounts(true);
    if (this.host.hasPendingPostGame()) await this.host.flushPostGame();
    try {
      if (this.host.aboardCount() > 0) throw new Error("accounts still aboard");
      if (this.host.hasPendingPostGame()) {
        // Every save has failed for the whole 48 hours: storage is held until one works, so say so loudly.
        logError("post_game_blocks_reclaim", { roomId: this.host.roomId(), attempt: this.host.postGameFailureCount() });
        throw new Error("post-game submissions pending");
      }
      if (!this.host.singlePlayer() || this.host.accounts()[SINGLE_PLAYER_HUMAN] !== undefined) {
        const bucket = this.host.env().REPLAYS;
        if (!bucket) throw new Error("no REPLAYS bucket bound");
        // Copied before `chat.json.gz` existed (#606): write just that file while the room's storage is still here.
        const game = this.host.game();
        if (game && !(await bucket.head(replayKeys.chat(this.host.roomId())))) {
          await copyReplayChat(this.host.storage(), bucket, this.host.roomId(), game.chat);
        }
        let mod: ReplayModeration;
        try {
          mod = await verifyReplay(bucket, this.host.roomId(), this.host.inputs());
        } catch (e) {
          // Stale R2 copy (e.g. an ended room whose `inputs` grew after `copyReplay` ran): re-copy once for this
          // input count and re-verify. Remembering `copiedInputs` prevents an hourly R2 write loop if DO storage
          // itself has fewer `input:` keys than `host.inputs()`.
          const stale = e instanceof ReplayInputCountError && this.copiedInputs !== this.host.inputs();
          // R2 lost part of the copy (or the bucket was swapped, as a renamed local dev bucket does): storage still
          // holds the whole history, so re-copy it once. `missingRecopied` keeps a broken bucket from looping.
          const missing = e instanceof ReplayMissingError && !this.missingRecopied;
          if (!stale && !missing) throw e;
          const { blockedCount } = await this.uploadReplay(bucket);
          this.copiedInputs = this.host.inputs();
          this.copiedBlocked = blockedCount;
          if (missing) this.missingRecopied = true;
          await this.host.persist();
          // Still mismatched: this throws, and the catch below logs it once.
          mod = await verifyReplay(bucket, this.host.roomId(), this.host.inputs());
        }
        await this.mergeModeration(bucket, mod);
      }
      // Before the delete, so a note write queued meanwhile can't put its key back (#591).
      this.host.beforeDeleteAll();
      await this.host.storage().deleteAll();
      // The one key left: keeps the room retired after eviction, so nothing launches over the archived replay.
      await this.host.storage().put(RECLAIMED_KEY, true);
      this.host.onReclaimed();
    } catch (e) {
      logWarn("reclaim_failed", { roomId: this.host.roomId(), ...failure(e) });
      this.reclaim.fail();
    }
  }

  /**
   * Merges post-game blocked text and rate-limit counts into `moderation.json`, leaving staff edits alone (#972, #969).
   * The room still takes messages during an R2 write, so it repeats until a pass finds nothing new. That pass only reads
   * room storage, so nothing can arrive between it and the delete that follows; don't add other awaits between them.
   */
  private async mergeModeration(bucket: ReplayBucket, verified: ReplayModeration): Promise<void> {
    let moderation = verified;
    for (let pass = 0; pass < MAX_MODERATION_MERGES; pass++) {
      const result = await updateReplayModeration(
        this.host.storage(),
        bucket,
        this.host.roomId(),
        moderation,
        this.host.rateLimited(),
        this.copiedBlocked,
      );
      if (!result.updated) return;
      moderation = result.moderation;
      this.copiedBlocked = result.blockedCount;
      await this.host.persist();
    }
    throw new Error("moderation data still changing");
  }
}
