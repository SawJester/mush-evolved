// The game socket's delivery and liveness (#608, part of #585). Owned by `GameScreen`, one per socket, and the only
// caller of `socket.reconnect()`.
//
// Nothing is queued: the socket is made with `maxEnqueuedMessages: 0` (net.ts), so a send either goes out on an open
// socket now or reports that it didn't, and later phases decide what to do about it (#609, #588).
//
// A phone that locks or changes networks can leave the socket half-open: `readyState` stays OPEN, sends "succeed",
// and nothing arrives. So the socket is probed with `PING_FRAME` and judged dead when no server frame comes back by a
// deadline, and only then reconnected. A probe is a no-op if a frame arrived in the last `FRESH_MS`, and overlapping
// triggers share one ping (a later trigger can only bring its deadline forward). Triggers:
// - an acked request (`request`) unanswered after `ACK_TIMEOUT_MS` (the oldest one sent on this socket);
// - `IDLE_MS` without a server frame while the page is visible;
// - the page becoming visible again, and the browser's "online" event (a short probe each).
// A CONNECTING, CLOSING or CLOSED socket is left alone: partysocket's own backoff already reconnects it, and a second
// `reconnect()` would abort its handshake. The client never relies on the server rate-limiting pings (#476 may answer
// them without waking the room), and never pings while hidden, so an idle background tab lets the room hibernate.

import { type AckedClientMessage, type GameClientMessage, PING_FRAME } from "@mush2/shared";
import { newReqId } from "./reqId.ts";

/** How long an acked request may go unanswered before the socket is probed. */
export const ACK_TIMEOUT_MS = 5_000;
/** How long a visible page goes without a server frame before it probes. */
export const IDLE_MS = 15_000;
/** The idle probe's deadline. */
export const IDLE_PROBE_MS = 8_000;
/** The deadline of a probe on waking, on "online", and after an ack timeout. */
export const SHORT_PROBE_MS = 2_500;
/** A server frame this recent proves the socket alive: no probe needed. */
export const FRESH_MS = 2_000;

/** What the transport needs of a PartySocket (a fake in tests). */
export interface TransportSocket extends EventTarget {
  readonly readyState: number;
  send(data: string): boolean;
  reconnect(): void;
}

/** What the transport needs of the page (`document` and `window` by default; fakes in tests). */
export interface TransportPage {
  isVisible(): boolean;
  /** Fires "visibilitychange". */
  document: EventTarget;
  /** Fires "online". */
  window: EventTarget;
}

/** A client message as sent, with its request id when the server should ack it. */
export type WireMessage = GameClientMessage & { reqId?: string };

export interface GameTransport {
  /** Sends `msg` if the socket is open; whether it went out. Nothing is queued. */
  send(msg: GameClientMessage): boolean;
  /**
   * Sends `msg` with a request id, so the server acks it (#587), and watches for the ack; whether it went out. A resend
   * passes the same `reqId` (the server applies it at most once). Only acked types: a `walk` or a read never carries one.
   */
  request(msg: AckedClientMessage, reqId?: string): boolean;
  /** Whether the socket is open now. */
  isOpen(): boolean;
  /** Calls `fn` whenever the socket opens or closes (#609). Returns the unsubscribe. */
  subscribe(fn: () => void): () => void;
  /** Calls `fn` with the server's answer to the request `reqId`: its refusal code, or undefined (#589). Returns the unsubscribe. */
  onAck(reqId: string, fn: (error: string | undefined) => void): () => void;
}

/** `GameScreen`'s transport, with the hooks only the owner uses. */
export interface OwnedGameTransport extends GameTransport {
  /** Reconnects, but only an OPEN socket (the build gate's retry); anything else is already reconnecting. */
  reconnect(): void;
  dispose(): void;
}

const OPEN = 1;

function browserPage(): TransportPage {
  return { isVisible: () => document.visibilityState === "visible", document, window };
}

export function createGameTransport(socket: TransportSocket, page: TransportPage = browserPage(), now: () => number = Date.now): OwnedGameTransport {
  /** When the last server frame arrived on this socket (or it opened). */
  let lastFrameAt = now();
  /** When the last ping went out, so the idle timer counts from it too and never re-arms at once on a silent socket. */
  let lastPingAt = Number.NEGATIVE_INFINITY;
  /** Requests sent on this socket and not yet acked, oldest first (Map keeps insertion order), by when they went out. */
  const unacked = new Map<string, number>();
  /** Requests whose ack timeout already probed, so one slow ack probes once. */
  const timedOut = new Set<string>();
  let ackTimer: ReturnType<typeof setTimeout> | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  /** The deadline of the ping in flight, if any, and its timer. */
  let pingDeadline: number | null = null;
  let pingTimer: ReturnType<typeof setTimeout> | undefined;

  const isOpen = () => socket.readyState === OPEN;
  const listeners = new Set<() => void>();
  const ackListeners = new Map<string, Set<(error: string | undefined) => void>>();

  const reconnect = () => {
    if (isOpen()) socket.reconnect();
  };

  const clearPing = () => {
    clearTimeout(pingTimer);
    pingTimer = undefined;
    pingDeadline = null;
  };

  /**
   * Pings unless the socket is fresh or the page hidden; a ping already in flight only has its deadline brought
   * forward. Never while hidden: a hidden tab's timers can be frozen and fire overdue on resume, before the reply on
   * its way is delivered, and the room may hibernate. Waking probes instead.
   */
  const probe = (deadlineMs: number) => {
    if (!isOpen() || !page.isVisible()) return;
    const t = now();
    if (t - lastFrameAt < FRESH_MS) return;
    const deadline = t + deadlineMs;
    if (pingDeadline !== null) {
      if (deadline >= pingDeadline) return;
    } else if (socket.send(PING_FRAME)) lastPingAt = t;
    else return;
    clearTimeout(pingTimer);
    pingDeadline = deadline;
    pingTimer = setTimeout(() => {
      clearPing();
      // Judged dead: no frame since the ping. The next `open` resets everything.
      reconnect();
    }, deadline - now());
    scheduleIdle();
  };

  const scheduleIdle = () => {
    clearTimeout(idleTimer);
    idleTimer = undefined;
    if (!isOpen() || !page.isVisible()) return;
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      if (!page.isVisible()) return;
      probe(IDLE_PROBE_MS);
      scheduleIdle();
    }, Math.max(0, Math.max(lastFrameAt, lastPingAt) + IDLE_MS - now()));
  };

  /** Arms the ack timeout on the oldest request not yet timed out. */
  const scheduleAck = () => {
    clearTimeout(ackTimer);
    ackTimer = undefined;
    for (const [id, sentAt] of unacked) {
      if (timedOut.has(id)) continue;
      ackTimer = setTimeout(() => {
        ackTimer = undefined;
        timedOut.add(id);
        probe(SHORT_PROBE_MS);
        scheduleAck();
      }, Math.max(0, sentAt + ACK_TIMEOUT_MS - now()));
      return;
    }
  };

  /** A new socket (open) or none (close): forget everything about the old one. */
  const reset = () => {
    lastFrameAt = now();
    unacked.clear();
    timedOut.clear();
    clearTimeout(ackTimer);
    ackTimer = undefined;
    clearPing();
    scheduleIdle();
    for (const fn of [...listeners]) fn();
  };

  const onMessage = (e: Event) => {
    lastFrameAt = now();
    clearPing();
    const data = (e as MessageEvent<unknown>).data;
    // Only acks need reading here; GameScreen parses every frame for itself.
    if (typeof data === "string" && data.startsWith('{"type":"ack"')) {
      const { id, error } = JSON.parse(data) as { id?: unknown; error?: unknown };
      if (typeof id === "string" && unacked.delete(id)) {
        timedOut.delete(id);
        scheduleAck();
      }
      if (typeof id === "string") for (const fn of [...(ackListeners.get(id) ?? [])]) fn(typeof error === "string" ? error : undefined);
    }
    scheduleIdle();
  };

  // No deadline is trusted across hiding (see `probe`): going hidden drops the ping in flight, and waking probes afresh.
  const onVisibility = () => {
    if (page.isVisible()) probe(SHORT_PROBE_MS);
    else clearPing();
    scheduleIdle();
  };
  const onOnline = () => probe(SHORT_PROBE_MS);

  socket.addEventListener("open", reset);
  socket.addEventListener("close", reset);
  socket.addEventListener("message", onMessage);
  page.document.addEventListener("visibilitychange", onVisibility);
  page.window.addEventListener("online", onOnline);
  scheduleIdle();

  const sendWire = (msg: WireMessage) => isOpen() && socket.send(JSON.stringify(msg));

  return {
    send: (msg) => sendWire(msg),
    request(msg, reqId = newReqId()) {
      if (!sendWire({ ...msg, reqId })) return false;
      // A resend moves to the back: its timeout counts from now.
      unacked.delete(reqId);
      timedOut.delete(reqId);
      unacked.set(reqId, now());
      scheduleAck();
      return true;
    },
    isOpen,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onAck: (reqId, fn) => addAckListener(ackListeners, reqId, fn),
    reconnect,
    dispose() {
      listeners.clear();
      ackListeners.clear();
      socket.removeEventListener("open", reset);
      socket.removeEventListener("close", reset);
      socket.removeEventListener("message", onMessage);
      page.document.removeEventListener("visibilitychange", onVisibility);
      page.window.removeEventListener("online", onOnline);
      clearTimeout(ackTimer);
      clearTimeout(idleTimer);
      clearPing();
    },
  };
}

/** Adds `fn` to `reqId`'s ack listeners in `map`; returns its removal. */
export function addAckListener(map: Map<string, Set<(error: string | undefined) => void>>, reqId: string, fn: (error: string | undefined) => void): () => void {
  let set = map.get(reqId);
  if (!set) map.set(reqId, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
    if (set.size === 0 && map.get(reqId) === set) map.delete(reqId);
  };
}
