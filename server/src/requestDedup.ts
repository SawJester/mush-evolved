// Reliable-send deduplication (`reqId` / acks, #587) and per-connection ping/pong pacing for GameRoom.

import type { Connection } from "partyserver";
import { PONG_FRAME, type GameClientMessage, type PlayerId } from "@mush2/shared";

/** What `act()` runs in its commit block (`onCommit`, optionally returning storage keys to delete with the save) and once the input is saved, before any view (`onSaved`). */
export interface ActHooks {
  onCommit?: () => readonly string[] | void;
  onSaved?: () => void;
}

/** One remembered `reqId` (#587). */
export interface AckedId {
  id: string;
  at: number;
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

export class RequestDeduplicator {
  /** Accepted `reqId`s per seat (#587, `StoredRoom.ackedIds`): saved with the snapshot, written in the input's commit. */
  private ackedIds: Record<PlayerId, AckedId[]> = {};
  /**
   * Requests being handled, by "seat:reqId", each settling with the error code it was acked with (null when applied):
   * a resend meanwhile waits for it and gets the same ack on its own connection (#587). In memory only.
   */
  private inFlight = new Map<string, Promise<string | null>>();
  /** When each connection (by id) was last answered a pong. In memory only: hibernation may reset it (#476). */
  private lastPingAt = new Map<string, number>();

  /** Restores remembered ids from the room's snapshot on start. */
  restore(ackedIds: Record<PlayerId, AckedId[]> | undefined): void {
    this.ackedIds = ackedIds ?? {};
  }

  /** Drops one seat's remembered ids when its seat is freed so a takeover starts clean (#529). */
  clearSeat(seat: PlayerId): void {
    delete this.ackedIds[seat];
  }

  /** Drops per-connection ping tracking when a socket closes. */
  clearConnection(connectionId: string): void {
    this.lastPingAt.delete(connectionId);
  }

  /** Resets all state when the room is retired or reclaimed. */
  clear(): void {
    this.ackedIds = {};
    this.lastPingAt.clear();
  }

  /** Answers a ping, at most once per `PING_INTERVAL_MS` per connection; extra pings are dropped silently. */
  pong(connection: Connection): void {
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
  liveAckedIds(): Record<PlayerId, AckedId[]> {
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
   * Runs one acked message under per-seat `(seat, reqId)` deduplication (#587):
   * - If the same request is already in flight, waits for its result and replies with the same outcome.
   * - If it was already accepted within `ACK_MEMORY_MS`, replies with `null` without re-applying.
   * - Otherwise runs `execute(hooks)` and delivers the first outcome to both the caller and any waiting resends.
   */
  async run(
    seat: PlayerId,
    reqId: string,
    type: GameClientMessage["type"],
    reply: (error: string | null) => void,
    execute: (hooks: ActHooks) => Promise<string | null>,
  ): Promise<void> {
    // Checked before anything a handler does (the chat limit, moderation). In flight first: the original's id is
    // remembered in its commit, before its save is confirmed, so a resend meanwhile waits for the real outcome.
    const key = `${seat}:${reqId}`;
    const pending = this.inFlight.get(key);
    if (pending !== undefined) return reply(await pending);
    // A resend of an applied message is only acked.
    if (this.isRemembered(seat, reqId)) return reply(null);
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
      const hooks: ActHooks = { onCommit: () => this.remember(seat, reqId), onSaved: () => answer(null) };
      const error = await execute(hooks);
      if (!error && REMEMBER_AFTER.has(type)) this.remember(seat, reqId);
      answer(error);
    } finally {
      answer("server_error");
      this.inFlight.delete(key);
    }
  }
}
