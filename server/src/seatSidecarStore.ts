// Per-seat sidecar state stored in Durable Object storage outside the snapshot, the record, and `viewFor`:
// chat read counts (#400), room log read state (#513), private notes (#503, #591), and whom a dead Mush watches (#514).
// Keyed by seat (the mind), so everything follows a Transfer. Bot seats keep none.

import type { Connection } from "partyserver";
import {
  chatReadFor,
  cleanNotes,
  logReadFor,
  mergeChatRead,
  mergeLogRead,
  pruneChatRead,
  readableFrom,
  type ChannelId,
  type ChatRead,
  type GameServerMessage,
  type GameState,
  type LogRead,
  type LogReadMap,
  type Note,
  type PlayerId,
  type PlayerState,
} from "@mush2/shared";
import { RateLimiter } from "./rateLimit.ts";

/** Where a seat's chat read counts are kept (#400): Durable Object storage, outside the snapshot and the record. */
const CHAT_READ_PREFIX = "chatRead:";
const chatReadKey = (seat: PlayerId) => `${CHAT_READ_PREFIX}${seat}`;
/** Where a seat's room log read state is kept (#513, logRead.ts): beside chat's, outside the snapshot and the record. */
const LOG_READ_PREFIX = "logRead:";
const logReadKey = (seat: PlayerId) => `${LOG_READ_PREFIX}${seat}`;
/** Where a seat's private notes are kept (#503): the same storage, outside the snapshot, the record and every view. */
const NOTES_PREFIX = "notes:";
const notesKey = (seat: PlayerId) => `${NOTES_PREFIX}${seat}`;
/** The one refusal for a `note` the rules of notes.ts don't allow (a gap, a 17th tab). */
const NOTE_REFUSED = "note_refused";
/**
 * Where the mind a seat watches is kept (#514, spectator.ts): the same storage, outside the snapshot, the record and
 * every view. A mind, not a body, so the watch follows the teammate across a Transfer.
 */
const WATCH_PREFIX = "watch:";
const watchKey = (seat: PlayerId) => `${WATCH_PREFIX}${seat}`;

/** What the sidecar store reads and calls on its room. */
export interface SeatSidecarHost {
  game(): GameState | null;
  bodyState(seat: PlayerId): PlayerState | undefined;
  isBotSeat(seat: PlayerId): boolean;
  allow(limiter: RateLimiter, seat: PlayerId): boolean;
  send(connection: Connection, msg: GameServerMessage): void;
  sendToSeat(seat: PlayerId, msg: GameServerMessage, except?: Connection): void;
  storage(): Pick<DurableObjectStorage, "list" | "put" | "delete">;
}

export class SeatSidecarStore {
  /**
   * Per seat, read updates: chat's counts (#400) and the room log's point (#513). The client sends each at most once
   * every 5 s per tab, so this is room for a few tabs.
   */
  private readLimiter = new RateLimiter(12, 10_000);
  /** Per seat, note writes (#503). The client saves a tab a second after typing stops, so this is room for a few tabs. */
  private noteLimiter = new RateLimiter(20, 10_000);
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
   * The mind each seat watches (#514), all loaded in `onStart` and saved under `watchKey`. Never in the snapshot, the
   * record or a view; the room checks it is still allowed (`canWatch`) before every use.
   */
  private watching = new Map<PlayerId, PlayerId>();
  /**
   * The channels each connection's body could read when its read counts were last sent: `chatReadFor` sends only
   * those, so when a channel becomes readable again (an iTrackie picked up) its count goes out then (`afterView`).
   * In memory only, dropped with the connection.
   */
  private sentReadable = new WeakMap<Connection, ReadonlySet<ChannelId>>();
  /**
   * Per-seat sidecar fields freed with the seat (#611). Every stored per-seat sidecar kind belongs here so `freeSeat`
   * never forgets a map or storage key.
   *
   * Kept on purpose elsewhere in the room (not in this table):
   * - `account:<seat>` (GameRoom): permanent record of the seat's first account for moderation (#292).
   * - `postGame:<seat>` (PostGameManager): post-game commentary/upvotes until flushed to D1 and reclaimed (#630).
   * - Per-seat rate limiters (`limiter`, `chatLimiter`, `ChatReads`' `pageLimiter`, `searchLimiter` and
   *   `exportLimiter`, `readLimiter`, `noteLimiter`): not cleared, so a takeover starts with the leaver's used budget for up to ~10-30 s.
   */
  private readonly releasedState: readonly { map: Map<PlayerId, unknown>; key?: (seat: PlayerId) => string }[] = [
    { map: this.chatRead, key: chatReadKey },
    { map: this.logRead, key: logReadKey },
    { map: this.notes, key: notesKey },
    { map: this.noteQueues },
    { map: this.watching, key: watchKey },
  ];

  constructor(private readonly host: SeatSidecarHost) {}

  /** Loads every seat's chat read counts, room log read state, and private notes from DO storage on start. */
  async load(): Promise<void> {
    const storage = this.host.storage();
    const [chatEntries, logEntries, noteEntries, watchEntries] = await Promise.all([
      storage.list<ChatRead>({ prefix: CHAT_READ_PREFIX }),
      storage.list<LogRead>({ prefix: LOG_READ_PREFIX }),
      storage.list({ prefix: NOTES_PREFIX }),
      storage.list<PlayerId>({ prefix: WATCH_PREFIX }),
    ]);
    for (const [key, read] of chatEntries) this.chatRead.set(key.slice(CHAT_READ_PREFIX.length), read);
    for (const [key, read] of logEntries) this.logRead.set(key.slice(LOG_READ_PREFIX.length), read);
    for (const [key, raw] of noteEntries) this.notes.set(key.slice(NOTES_PREFIX.length), cleanNotes(raw));
    for (const [key, mind] of watchEntries) if (typeof mind === "string") this.watching.set(key.slice(WATCH_PREFIX.length), mind);
  }

  /** The mind `seat` watches (#514), as saved; the caller checks it is still allowed. */
  watchedMind(seat: PlayerId): PlayerId | undefined {
    return this.watching.get(seat);
  }

  /**
   * Saves the mind `seat` watches, or with null stops watching (#514). Memory changes at once, before the write, so a
   * view sent meanwhile already follows it.
   */
  async setWatch(seat: PlayerId, mind: PlayerId | null): Promise<void> {
    if (mind === null) {
      if (!this.watching.delete(seat)) return;
      await this.host.storage().delete(watchKey(seat));
      return;
    }
    if (this.watching.get(seat) === mind) return;
    this.watching.set(seat, mind);
    await this.host.storage().put(watchKey(seat), mind);
  }

  /** Sends a human seat's chat read counts, log unread state, and private notes to one connection after its view. */
  sendOnConnect(conn: Connection, seat: PlayerId): void {
    const game = this.host.game();
    const body = this.host.bodyState(seat);
    if (this.host.isBotSeat(seat)) return;
    if (game && body) {
      this.sendChatRead(conn, seat, game, body);
      const record = logReadFor(this.logRead.get(seat), game, body);
      this.host.send(conn, { type: "logUnread", read: record.read });
    }
    this.host.send(conn, { type: "notes", notes: this.notes.get(seat) ?? [] });
  }

  /**
   * After a view went to `conn`: when its body reads a channel it couldn't when the counts were last sent (an iTrackie
   * picked up, a channel joined, a Transfer), sends the seat's counts again. Without this, a client with no local copy
   * of them (a reload or another device while the iTrackie was down) would show that channel's history as unread.
   * Nothing new is told: the counts are the seat's own, clamped to what its body reads now, as on connect.
   */
  afterView(conn: Connection, seat: PlayerId): void {
    const sent = this.sentReadable.get(conn);
    // Before `sendOnConnect` (whose view comes first) there is nothing to compare with; it sends them itself.
    if (!sent || this.host.isBotSeat(seat)) return;
    const game = this.host.game();
    const body = this.host.bodyState(seat);
    if (!game || !body) return;
    const readable = readableFrom(game, body);
    for (const channel of readable.keys()) {
      if (sent.has(channel)) continue;
      this.sendChatRead(conn, seat, game, body, readable);
      return;
    }
    // Channels lost since are forgotten, so they count as new when they come back.
    if (readable.size !== sent.size) this.sentReadable.set(conn, new Set(readable.keys()));
  }

  /** Sends `seat`'s chat read counts for what `body` reads now, and remembers those channels for `afterView`. */
  private sendChatRead(conn: Connection, seat: PlayerId, game: GameState, body: PlayerState, readable = readableFrom(game, body)): void {
    this.sentReadable.set(conn, new Set(readable.keys()));
    this.host.send(conn, { type: "chatRead", read: chatReadFor(game, body, this.chatRead.get(seat) ?? {}) });
  }

  /** Handles a client `chatRead` message (#400): silently ignored if rate-limited or from a bot seat. */
  async handleChatRead(seat: PlayerId, incoming: ChatRead, except: Connection): Promise<void> {
    if (this.host.allow(this.readLimiter, seat) && !this.host.isBotSeat(seat)) {
      await this.raiseChatRead(seat, incoming, except);
    }
  }

  /** Handles a client `logRead` message (#513): silently ignored if rate-limited or from a bot seat. */
  async handleLogRead(seat: PlayerId, incoming: Readonly<LogReadMap>, except: Connection): Promise<void> {
    if (this.host.allow(this.readLimiter, seat) && !this.host.isBotSeat(seat)) {
      await this.raiseLogRead(seat, incoming, except);
    }
  }

  /**
   * Posting reads only your own message (#513): the count moves past it when everything before it was read, and
   * older unread messages stay unread. Otherwise the poster's client keeps it in its local set until the count
   * catches up.
   */
  async markPostedRead(seat: PlayerId, channel: ChannelId, seq: number): Promise<void> {
    if (!this.host.isBotSeat(seat) && (this.chatRead.get(seat)?.[channel] ?? 0) >= seq) {
      await this.raiseChatRead(seat, { [channel]: seq + 1 });
    }
  }

  /**
   * Raises a seat's read counts (#400) by `incoming` (`mergeChatRead`: only channels its body reads now, clamped, only
   * up), dropping deleted channels (`pruneChatRead`). When any rose, they are saved and sent to the seat's connections,
   * except `except` (the sender, which is never answered). Never to another seat. Synchronous up to the write, so the
   * body can't change in between.
   */
  private async raiseChatRead(seat: PlayerId, incoming: ChatRead, except?: Connection): Promise<void> {
    const game = this.host.game();
    const body = this.host.bodyState(seat);
    if (!game || !body) return;
    const { read, raised } = mergeChatRead(game, body, pruneChatRead(game, this.chatRead.get(seat) ?? {}), incoming);
    if (Object.keys(raised).length === 0) return;
    this.chatRead.set(seat, read);
    const msg: GameServerMessage = { type: "chatRead", read: chatReadFor(game, body, read) };
    this.host.sendToSeat(seat, msg, except);
    await this.host.storage().put(chatReadKey(seat), read);
  }

  /**
   * Raises a seat's room log read counts for its current readable scopes (#513, `mergeLogRead`: clamped, only up).
   * When any scope rose, it is saved and sent to the seat's other connections, never the sender's and never another seat.
   */
  private async raiseLogRead(seat: PlayerId, incoming: Readonly<LogReadMap>, except: Connection): Promise<void> {
    const game = this.host.game();
    const body = this.host.bodyState(seat);
    if (!game || !body) return;
    const current = logReadFor(this.logRead.get(seat), game, body);
    const { record, raised } = mergeLogRead(game, body, current, incoming);
    if (Object.keys(raised).length === 0) return;
    this.logRead.set(seat, record);
    const msg: GameServerMessage = { type: "logUnread", read: record.read };
    this.host.sendToSeat(seat, msg, except);
    await this.host.storage().put(logReadKey(seat), record);
  }

  /**
   * Changes a seat's private notes (#503: `applyNoteEdit` sets a tab, `applyNoteDelete` removes one), saves them and
   * sends them to the seat's other connections, never the sender's (it has them) and never another seat. Bot seats keep
   * none. No moderation: only the writer ever sees them. Last write wins across a seat's devices. Returns an error
   * code, or null when stored. One seat's writes run one at a time, in the order they arrived (#591).
   */
  writeNote(seat: PlayerId, change: (notes: readonly Note[]) => Note[] | null, from: Connection): Promise<string | null> {
    if (this.host.isBotSeat(seat)) return Promise.resolve(NOTE_REFUSED);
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
    if (!this.host.allow(this.noteLimiter, seat)) return "slow_down";
    const notes = change(this.notes.get(seat) ?? []);
    if (!notes) return NOTE_REFUSED;
    await this.host.storage().put(notesKey(seat), notes);
    if (this.noteQueues.get(seat) !== q) return NOTE_REFUSED;
    this.notes.set(seat, notes);
    const msg: GameServerMessage = { type: "notes", notes };
    this.host.sendToSeat(seat, msg, from);
    return null;
  }

  /**
   * Drops one seat's sidecar state in memory synchronously and returns its storage keys to delete.
   * Called in `releaseSeat` (inside `onCommit` for a pre-selection leave) so a takeover never sees the leaver's state.
   */
  freeSeat(seat: PlayerId): string[] {
    const keys: string[] = [];
    for (const entry of this.releasedState) {
      entry.map.delete(seat);
      if (entry.key) keys.push(entry.key(seat));
    }
    return keys;
  }

  /** Drops queued note writes before `deleteAll()` so a write queued meanwhile can't put its key back (#591). */
  dropNoteQueues(): void {
    this.noteQueues.clear();
  }

  /** Clears all in-memory sidecar state when the room is retired or reclaimed. */
  clear(): void {
    for (const entry of this.releasedState) entry.map.clear();
  }
}
