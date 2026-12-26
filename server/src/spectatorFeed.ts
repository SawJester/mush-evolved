// The delayed spectator feed (#845): a read-only connection that plays the ship's public room view (publicSpectator.ts)
// as it happened eight of the ship's cycles ago. It reads the room's own record: each `input:<seq>` entry has the time
// it was saved (`at`) and its change to the full view (`history`, shared/src/viewHistory.ts).
//
// Delay rule: an entry is applied only once `at <= now - delay` (`advance`), and every view and chat page is built from
// the frame that gives, never from the live game. The live game is read for one thing, how many room chat messages
// each room has had since that frame (`chatAhead`), which only breaks the camera's ties and is never sent.
//
// Its sockets have no `SeatState`, so every loop over seats skips them (`GameRoom.live`), and `GameRoom.send` refuses
// them: only this file sends to a spectator. Nothing here changes the game or its record. The delayed frame is a second
// copy of the game, so it is kept in memory only while someone watches.

import type { Connection } from "partyserver";
import {
  busiestRoom,
  type BuildMessage,
  chatPageKey,
  dayOf,
  diffView,
  HISTORY_VERSION,
  HistoryError,
  isRoomChannel,
  parseGameEnvelope,
  publicSpectatorPage,
  publicSpectatorPageSource,
  publicSpectatorView,
  readFrame,
  rebuildHistory,
  roomFromChannel,
  SPECTATE_CLOSE,
  TOO_MANY_SOCKETS_CLOSE,
  type ChannelId,
  type ChatMessage,
  type FullView,
  type GameServerMessage,
  type GameState,
  type HistoryFrame,
  type HistoryStep,
  type PlayerView,
  type RecordedInput,
  type RoomId,
  type SpectateRefusal,
  type SpectatorCamera,
  type SpectatorStatus,
} from "@mush2/shared";
import { CHAT_PAGE_UNAVAILABLE } from "./chatReads.ts";
import { logWarn, snapshotFailure } from "./log.ts";
import { overSocketCap, RateLimiter } from "./rateLimit.ts";

/** Spectators one ship takes, counted apart from the players' sockets. */
export const MAX_SPECTATORS = 50;
/** The camera's place, kept across restarts: picking again from nothing would break ties with newer chat counts. */
export const SPECTATOR_CAMERA_KEY = "spectatorCamera";
/** The one refusal for a message a spectator may not send. */
const READ_ONLY = "spectator_read_only";
/** The longest the feed sleeps: the camera may be free to move without a new entry, and one may have been recorded. */
const MAX_SLEEP_MS = 60_000;
/** Record entries read per storage call while looking back for a full copy. */
const PAGE = 64;

/** What the feed uses of its room. Nothing here can change the game. */
export interface SpectatorFeedHost {
  roomId(): string;
  /** The live game: only its phase and chat counts are read. */
  game(): Readonly<GameState> | null;
  /** How many inputs are recorded. */
  inputs(): number;
  inputKey(seq: number): string;
  /** How far behind spectators are, in ms: `SPECTATOR_DELAY_CYCLES` of the ship's own cycles. */
  delayMs(): number;
  /** When the clock cycle after `at` begins (ms). */
  cycleAfter(at: number): number;
  /** The server's build, told to each spectator first, as to a player: a tab left open across a deploy offers a reload. */
  build(): BuildMessage;
  /** Multiplies the message limits and the per-address cap (a dev server). */
  rateScale(): number;
  storage(): Pick<DurableObjectStorage, "get" | "put">;
}

interface Watcher {
  conn: Connection;
  ip: string;
  /** False while its session is checked: it counts toward the caps, but gets and may ask nothing. */
  admitted: boolean;
  /** Its account once admitted, if signed in: closed when that account joins the ship. Never sent. */
  accountId?: string;
  status: SpectatorStatus | null;
  /** The view it has now, by identity; null for one that needs a full `view`. */
  sees: PlayerView | null;
  /** Its own view sequence, so it can't tell whether others watched before it. */
  seq: number;
}

export class SpectatorFeed {
  /** By socket, not by its id, so the caps don't rely on ids being unique (connectionId.ts makes them so). */
  private watchers = new Map<Connection, Watcher>();
  /** The delayed state: the frame after input `seq`, or null (-1) while none is loaded or due. */
  private frame: HistoryFrame | null = null;
  private seq = -1;
  /** The entry after `seq`, read ahead and not due yet. Newer than spectators may know: used only for its time. */
  private next: RecordedInput | null = null;
  /** `undefined` until read from storage. */
  private camera: SpectatorCamera | null | undefined = undefined;
  /** What the watchers were last sent. */
  private shown: { room: RoomId; view: PlayerView } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  /** `day()`'s last answer and when it was read (ms). */
  private listed: { day: number | null; at: number } | null = null;
  // By address, so reconnecting resets none of them.
  private limiter = new RateLimiter(10, 1000);
  private pageLimiter = new RateLimiter(5, 10_000);
  private resyncLimiter = new RateLimiter(3, 10_000);

  constructor(private readonly host: SpectatorFeedHost) {}

  has(conn: Connection): boolean {
    return this.watchers.has(conn);
  }

  /** Counts a new socket toward the caps, before anything is awaited for it. Over one, closes it and returns false. */
  reserve(conn: Connection, ip: string): boolean {
    if (overSocketCap(this.watchers.values(), (w) => w.ip, ip, this.host.rateScale())) {
      conn.close(TOO_MANY_SOCKETS_CLOSE, "Too many connections");
      return false;
    }
    if (this.watchers.size >= MAX_SPECTATORS) {
      this.refuse(conn, "full");
      return false;
    }
    this.watchers.set(conn, { conn, ip, admitted: false, status: null, sees: null, seq: 0 });
    return true;
  }

  /** Lets a reserved socket watch. It may have closed, or the game ended, while its session was checked. */
  async admit(conn: Connection, accountId?: string): Promise<void> {
    const watcher = this.watchers.get(conn);
    if (!watcher) return;
    watcher.admitted = true;
    watcher.accountId = accountId;
    this.send(watcher, this.host.build());
    await this.advance();
  }

  refuse(conn: Connection, reason: SpectateRefusal): void {
    this.remove(conn);
    conn.close(SPECTATE_CLOSE, reason);
  }

  remove(conn: Connection): void {
    this.watchers.delete(conn);
    if (this.watchers.size === 0 && this.running === null) this.release();
  }

  /** The account just joined the ship: it may not watch while it plays there. */
  closeAccount(accountId: string): void {
    for (const w of [...this.watchers.values()]) if (w.accountId === accountId) this.refuse(w.conn, "aboard");
  }

  /** Ends the feed for everyone: the game ended (its replay takes over), staff retired the ship, or the feed failed. */
  closeAll(reason: SpectateRefusal): void {
    for (const { conn } of [...this.watchers.values()]) this.refuse(conn, reason);
  }

  /** A spectator's message, except the ping, which the room answers. Only `resync` and `chatPage` do anything. */
  async onMessage(conn: Connection, raw: unknown): Promise<void> {
    const watcher = this.watchers.get(conn);
    if (!watcher?.admitted) return;
    const { msg, reqId } = typeof raw === "string" ? parseGameEnvelope(raw) : { msg: null };
    const refuse = (error: string) => this.send(watcher, reqId === undefined ? { type: "error", message: error } : { type: "ack", id: reqId, error });
    if (!this.allow(this.limiter, watcher)) return void refuse("slow_down");
    if (!msg) return void refuse("malformed_message");
    if (msg.type === "chatPage") return this.sendChatPage(watcher, msg.channel, msg.page);
    if (msg.type !== "resync") return void refuse(READ_ONLY);
    // Over the limit it is dropped silently, as a player's is.
    if (!this.allow(this.resyncLimiter, watcher)) return;
    watcher.sees = null;
    await this.advance();
  }

  private allow(limiter: RateLimiter, { ip }: Watcher): boolean {
    return limiter.allow(ip, Date.now(), this.host.rateScale());
  }

  /** The delayed state and the room on camera, in this build's shape; null while there is nothing to watch. */
  private watching(): { full: FullView; room: RoomId } | null {
    return this.frame && this.camera ? { full: readFrame(this.frame), room: this.camera.room } : null;
  }

  /**
   * An older chat page, decided by the delayed state before storage is read and again after it (the feed or the camera
   * may have moved meanwhile). A stored page may hold newer messages and ticks: `publicSpectatorPage` drops them.
   */
  private async sendChatPage(watcher: Watcher, channel: ChannelId, page: number): Promise<void> {
    if (!this.allow(this.pageLimiter, watcher)) return void this.send(watcher, { type: "error", message: "too_many_messages" });
    try {
      const before = this.watching();
      const source = before && publicSpectatorPageSource(before.full, before.room, channel, page);
      const stored = source === "stored" ? await this.host.storage().get<ChatMessage[]>(chatPageKey(channel, page)) : undefined;
      const now = source && this.watching();
      const messages = now ? publicSpectatorPage(now.full, now.room, channel, page, stored) : null;
      this.send(watcher, messages ? { type: "chatPage", channel, page, messages } : { type: "error", message: CHAT_PAGE_UNAVAILABLE });
    } catch (e) {
      logWarn("spectator_feed_failed", { roomId: this.host.roomId(), kind: "chatPage", ...snapshotFailure(e) });
      this.send(watcher, { type: "error", message: CHAT_PAGE_UNAVAILABLE });
    }
  }

  /**
   * The ship's day in the delayed state, for the list of ships to watch (#846); null while there is nothing to watch, or
   * if the record can't be read. Kept for a minute at most, so listing doesn't read the record each time: an old answer
   * is only ever further behind.
   */
  async day(): Promise<number | null> {
    const now = Date.now();
    const kept = Math.min(MAX_SLEEP_MS, this.host.delayMs());
    if (this.listed && now - this.listed.at < kept) return this.listed.day;
    let day: number | null = null;
    try {
      const due = await this.due(now - this.host.delayMs());
      // The copy the entries start from: the cycle never changes without a new one.
      if (due) day = dayOf(readFrame(rebuildHistory(stepsOf(due.entries.slice(0, 1))).at(-1)!)).day;
    } catch (e) {
      logWarn("spectator_feed_failed", { roomId: this.host.roomId(), kind: "day", ...snapshotFailure(e) });
    }
    this.listed = { day, at: now };
    return day;
  }

  /**
   * Moves the feed to `now - delay` and sends what changed. One run at a time: a call during one makes it go round
   * again. Never rejects: a failure is logged and closes the spectators' sockets, and the game never hears of it.
   */
  advance(): Promise<void> {
    if (this.running !== null) {
      this.again = true;
      return this.running;
    }
    this.running = this.run();
    return this.running;
  }

  private async run(): Promise<void> {
    try {
      do {
        this.again = false;
        await this.step();
      } while (this.again && this.watchers.size > 0);
    } catch (e) {
      logWarn("spectator_feed_failed", { roomId: this.host.roomId(), kind: "advance", ...snapshotFailure(e) });
      this.closeAll("unavailable");
    }
    // No await since the last look at `again`, so no call is missed.
    this.running = null;
    if (this.watchers.size === 0) this.release();
    else this.sleep();
  }

  private async step(): Promise<void> {
    const target = Date.now() - this.host.delayMs();
    const before = this.seq;
    if (!this.frame) await this.load(target);
    await this.follow(target);
    if (this.frame && this.camera === undefined) {
      const kept = (await this.host.storage().get<SpectatorCamera | null>(SPECTATOR_CAMERA_KEY)) ?? null;
      // One from after the delayed state was picked when the delay was shorter (a deploy): it would hold the camera until then.
      this.camera = kept && kept.since <= target ? kept : null;
    }
    const live = this.host.game();
    // Ended meanwhile: `closeAll` has closed everyone.
    if (live?.phase !== "playing") return;
    if (!this.frame) return this.show("too_young", null, target);
    const full = readFrame(this.frame);
    const previous = this.camera ?? null;
    // The camera's clock is the delayed one, so it is free to move a minute on even when nothing was recorded since.
    const camera = busiestRoom({ config: full.config, players: full.players, now: target }, previous, chatAhead(live, full));
    if (camera !== previous) {
      // Saved before anyone sees it, so a restart can't pick again.
      await this.host.storage().put(SPECTATOR_CAMERA_KEY, camera);
      this.camera = camera;
    } else if (this.seq === before && this.shown) {
      return this.show("watching", this.shown, target);
    }
    const view = camera && publicSpectatorView(full, camera.room);
    this.show(view ? "watching" : "no_room", view && { room: camera.room, view }, target);
  }

  /** Loads the delayed state at `target`. Leaves `frame` null when no entry is due. */
  private async load(target: number): Promise<void> {
    const due = await this.due(target);
    if (due) this.apply(due.entries, due.from);
  }

  /**
   * The entries that give the state at `target`: from the nearest full copy (input `from`) to the last entry due by then
   * (a binary search, as entries are in time order). Null when no entry is due.
   */
  private async due(target: number): Promise<{ entries: RecordedInput[]; from: number } | null> {
    let due = -1;
    let later = this.host.inputs();
    while (later - due > 1) {
      const mid = (due + later) >> 1;
      if ((await this.entry(mid)).at <= target) due = mid;
      else later = mid;
    }
    let entries: RecordedInput[] = [];
    let first = due + 1;
    while (first > 0 && !entries.some(hasCopy)) {
      const from = Math.max(0, first - PAGE);
      const keys = Array.from({ length: first - from }, (_, i) => this.host.inputKey(from + i));
      const got = await this.host.storage().get<RecordedInput>(keys);
      entries = [...keys.map((key) => found(got.get(key))), ...entries];
      first = from;
    }
    let copy = entries.length - 1;
    while (copy >= 0 && !hasCopy(entries[copy]!)) copy--;
    if (copy < 0) {
      if (due >= 0) throw new HistoryError("No full copy in the record");
      return null;
    }
    const since = entries.slice(copy);
    // Only if the server's clock ever went back: stop at the first entry that isn't due.
    const early = since.findIndex((r) => r.at > target);
    const usable = early < 0 ? since : since.slice(0, early);
    return usable.length === 0 ? null : { entries: usable, from: first + copy };
  }

  /** Applies every entry after `seq` that is due by `target`, in order, and reads the one after them ahead. */
  private async follow(target: number): Promise<void> {
    // With nothing loaded, the record starts at its first entry; `load` found none due.
    while (this.seq + 1 < this.host.inputs()) {
      this.next ??= await this.entry(this.seq + 1);
      if (this.next.at > target) return;
      this.apply([this.next], this.seq + 1);
    }
  }

  /** Applies `entries`, the first of which is input `from`, to the delayed state. */
  private apply(entries: readonly RecordedInput[], from: number): void {
    const { frame } = this;
    const base: HistoryStep[] = frame ? [{ v: HISTORY_VERSION, full: frame.view, ...(frame.build && { build: frame.build }) }] : [];
    this.frame = rebuildHistory([...base, ...stepsOf(entries)]).at(-1)!;
    this.seq = from + entries.length - 1;
    this.next = null;
  }

  private async entry(seq: number): Promise<RecordedInput> {
    return found(await this.host.storage().get<RecordedInput>(this.host.inputKey(seq)));
  }

  /** Sends every watcher its status when that changed, and the view: whole if it needs one or the camera moved, else the change. */
  private show(status: SpectatorStatus, next: { room: RoomId; view: PlayerView } | null, now: number): void {
    const prev = this.shown;
    const diff = prev && next && prev.room === next.room ? diffView(prev.view, next.view) : undefined;
    // Unchanged: the same object stays, so `sees` still matches.
    if (prev && next && prev.room === next.room && !diff) next = prev;
    this.shown = next;
    const meta = { cheatsAllowed: false, botSpawning: false, botsPaused: null, now, nextCycleAt: this.host.cycleAfter(now) };
    for (const w of [...this.watchers.values()]) {
      if (!w.admitted) continue;
      if (w.status !== status) {
        w.status = status;
        this.send(w, { type: "spectator", status, delayMs: this.host.delayMs() });
      }
      if (next && w.sees !== next.view) {
        const base = w.seq++;
        if (diff && w.sees === prev?.view) this.send(w, { type: "viewDiff", base, seq: w.seq, diff, ...meta });
        else this.send(w, { type: "view", seq: w.seq, view: next.view, ...meta });
      }
      w.sees = next?.view ?? null;
    }
  }

  private send(watcher: Watcher, msg: GameServerMessage): void {
    if (!this.watchers.has(watcher.conn)) return;
    try {
      watcher.conn.send(JSON.stringify(msg));
    } catch {
      // Closed: `onClose` removes it.
    }
  }

  /**
   * Wakes when the entry read ahead comes due, at most `MAX_SLEEP_MS` from now, or the delay if
   * shorter (a dev server's short cycles): an entry recorded while it sleeps is then never late.
   */
  private sleep(): void {
    if (this.timer) clearTimeout(this.timer);
    const longest = Math.min(MAX_SLEEP_MS, this.host.delayMs());
    const due = this.next ? this.next.at + this.host.delayMs() - Date.now() : longest;
    this.timer = setTimeout(() => void this.advance(), Math.min(Math.max(due, 0), longest));
  }

  /** Nobody watches: drops the delayed state. */
  private release(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.frame = null;
    this.seq = -1;
    this.next = null;
    this.camera = undefined;
    this.shown = null;
    for (const limiter of [this.limiter, this.pageLimiter, this.resyncLimiter]) limiter.prune();
  }
}

const hasCopy = ({ history }: RecordedInput): boolean => history !== undefined && "v" in history;

const stepsOf = (entries: readonly RecordedInput[]): HistoryStep[] =>
  entries.map(({ history }) => {
    if (!history) throw new HistoryError("Record entry without history");
    return history;
  });

function found(entry: RecordedInput | undefined): RecordedInput {
  if (!entry) throw new HistoryError("Missing record entry");
  return entry;
}

/** How many room chat messages each room got between the delayed state and the present: counts only, for camera ties. */
function chatAhead(live: Readonly<GameState>, delayed: Readonly<FullView>): Partial<Record<RoomId, number>> {
  const ahead: Partial<Record<RoomId, number>> = {};
  for (const [channel, count] of Object.entries(live.chatSeq) as [ChannelId, number][]) {
    if (isRoomChannel(channel)) ahead[roomFromChannel(channel)] = count - (delayed.chatSeq[channel] ?? 0);
  }
  return ahead;
}
