import { NEVER_ACKED_TYPES, PING_FRAME, PONG_FRAME, type AckedClientMessage, type GameClientMessage } from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACK_TIMEOUT_MS, createGameTransport, IDLE_MS, IDLE_PROBE_MS, SHORT_PROBE_MS, type TransportPage, type TransportSocket } from "./gameTransport.ts";
import { newReqId } from "./reqId.ts";

const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

/** A socket that records what it sent and how often it was told to reconnect. Nothing is queued, as in net.ts. */
class FakeSocket extends EventTarget implements TransportSocket {
  readyState = OPEN;
  sent: string[] = [];
  reconnects = 0;
  send(data: string) {
    if (this.readyState !== OPEN) return false;
    this.sent.push(data);
    return true;
  }
  /** As partysocket does: the old socket goes and a new one starts connecting. */
  reconnect() {
    this.reconnects++;
    this.readyState = CONNECTING;
    this.dispatchEvent(new Event("close"));
  }
  receive(data: string) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  pings() {
    return this.sent.filter((d) => d === PING_FRAME).length;
  }
}

function fakePage() {
  const page = { visible: true, document: new EventTarget(), window: new EventTarget(), isVisible: () => page.visible };
  return page satisfies TransportPage;
}

describe("GameTransport (#608)", () => {
  let socket: FakeSocket;
  let page: ReturnType<typeof fakePage>;
  beforeEach(() => {
    vi.useFakeTimers();
    socket = new FakeSocket();
    page = fakePage();
  });
  afterEach(() => vi.useRealTimers());

  const make = () => createGameTransport(socket, page, () => Date.now());
  const wake = () => {
    page.visible = true;
    page.document.dispatchEvent(new Event("visibilitychange"));
  };
  const online = () => page.window.dispatchEvent(new Event("online"));

  it("sends only on an open socket, reports failure otherwise, and queues nothing", () => {
    const t = make();
    expect(t.send({ type: "ready" } as never)).toBe(true);
    socket.readyState = CLOSED;
    expect(t.send({ type: "ready" } as never)).toBe(false);
    expect(t.request({ type: "ready" } as never)).toBe(false);
    socket.readyState = OPEN;
    socket.dispatchEvent(new Event("open"));
    expect(socket.sent).toEqual(['{"type":"ready"}']);
  });

  it("coalesces overlapping idle, wake and online probes into one ping", () => {
    make();
    vi.advanceTimersByTime(IDLE_MS);
    expect(socket.pings()).toBe(1);
    wake();
    online();
    vi.advanceTimersByTime(1000);
    online();
    expect(socket.pings()).toBe(1);
    // The wake probe brought the deadline forward from the idle probe's: dead after SHORT_PROBE_MS, reconnected once.
    vi.advanceTimersByTime(SHORT_PROBE_MS - 1000);
    expect(socket.reconnects).toBe(1);
    vi.advanceTimersByTime(IDLE_PROBE_MS);
    expect(socket.reconnects).toBe(1);
  });

  it("marks a socket with an unanswered ping dead and reconnects once", () => {
    make();
    online();
    // A fresh socket (a frame under 2 s ago) isn't probed.
    expect(socket.pings()).toBe(0);
    vi.advanceTimersByTime(3000);
    online();
    expect(socket.sent).toEqual([PING_FRAME]);
    vi.advanceTimersByTime(SHORT_PROBE_MS);
    expect(socket.reconnects).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(socket.reconnects).toBe(1);
  });

  it("keeps a socket that answers: a pong (or any frame) clears the ping", () => {
    make();
    vi.advanceTimersByTime(3000);
    wake();
    socket.receive(PONG_FRAME);
    vi.advanceTimersByTime(SHORT_PROBE_MS * 2);
    expect(socket.reconnects).toBe(0);
  });

  it("never tears down a healthy socket for being hidden, and doesn't ping while hidden", () => {
    make();
    page.visible = false;
    page.document.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(10 * IDLE_MS);
    expect(socket.pings()).toBe(0);
    wake();
    expect(socket.pings()).toBe(1);
    socket.receive(PONG_FRAME);
    vi.advanceTimersByTime(SHORT_PROBE_MS);
    expect(socket.reconnects).toBe(0);
  });

  it("trusts no ping deadline across hiding: an overdue timer on resume never reconnects a socket whose reply is on its way", () => {
    make();
    vi.advanceTimersByTime(3000);
    online();
    expect(socket.pings()).toBe(1);
    page.visible = false;
    page.document.dispatchEvent(new Event("visibilitychange"));
    // Frozen past the deadline: the dropped ping's timer never fires.
    vi.advanceTimersByTime(SHORT_PROBE_MS * 4);
    expect(socket.reconnects).toBe(0);
    wake();
    expect(socket.pings()).toBe(2);
    socket.receive(PONG_FRAME);
    vi.advanceTimersByTime(SHORT_PROBE_MS);
    expect(socket.reconnects).toBe(0);
  });

  it("never pings while hidden, even on an ack timeout or \"online\"; waking probes instead", () => {
    const t = make();
    page.visible = false;
    page.document.dispatchEvent(new Event("visibilitychange"));
    t.request({ type: "ready" } as never, "a");
    vi.advanceTimersByTime(ACK_TIMEOUT_MS * 4);
    online();
    vi.advanceTimersByTime(SHORT_PROBE_MS * 4);
    expect(socket.pings()).toBe(0);
    expect(socket.reconnects).toBe(0);
    wake();
    expect(socket.pings()).toBe(1);
    vi.advanceTimersByTime(SHORT_PROBE_MS);
    expect(socket.reconnects).toBe(1);
  });

  it("counts a resend's ack timeout from the resend", () => {
    const t = make();
    t.request({ type: "ready" } as never, "a");
    vi.advanceTimersByTime(4000);
    t.request({ type: "ready" } as never, "a");
    vi.advanceTimersByTime(ACK_TIMEOUT_MS - 1);
    expect(socket.pings()).toBe(0);
    vi.advanceTimersByTime(1);
    expect(socket.pings()).toBe(1);
  });

  it("probes when the oldest request on this socket goes unacked, not when it's acked", () => {
    const t = make();
    t.request({ type: "ready" } as never, "a");
    t.request({ type: "ready" } as never, "b");
    socket.receive('{"type":"ack","id":"a"}');
    vi.advanceTimersByTime(ACK_TIMEOUT_MS - 1);
    expect(socket.pings()).toBe(0);
    socket.receive('{"type":"ack","id":"b"}');
    vi.advanceTimersByTime(ACK_TIMEOUT_MS);
    expect(socket.pings()).toBe(0);

    t.request({ type: "ready" } as never, "c");
    expect(JSON.parse(socket.sent.at(-1) ?? "")).toEqual({ type: "ready", reqId: "c" });
    vi.advanceTimersByTime(ACK_TIMEOUT_MS);
    expect(socket.pings()).toBe(1);
    vi.advanceTimersByTime(SHORT_PROBE_MS);
    expect(socket.reconnects).toBe(1);
  });

  it("forgets requests sent on an earlier socket", () => {
    const t = make();
    t.request({ type: "ready" } as never, "a");
    socket.dispatchEvent(new Event("close"));
    socket.dispatchEvent(new Event("open"));
    vi.advanceTimersByTime(ACK_TIMEOUT_MS);
    expect(socket.pings()).toBe(0);
  });

  it.each([CONNECTING, CLOSING, CLOSED])("leaves a socket in readyState %i to partysocket's backoff", (state) => {
    const t = make();
    vi.advanceTimersByTime(3000);
    online();
    socket.readyState = state;
    vi.advanceTimersByTime(SHORT_PROBE_MS);
    t.reconnect();
    online();
    wake();
    vi.advanceTimersByTime(IDLE_MS);
    expect(socket.reconnects).toBe(0);
    expect(socket.pings()).toBe(1);
  });

  it("stops everything on dispose", () => {
    const t = make();
    t.dispose();
    vi.advanceTimersByTime(IDLE_MS * 4);
    online();
    expect(socket.sent).toEqual([]);
  });
});

describe("newReqId", () => {
  it("is a fresh valid request id, with or without randomUUID", () => {
    const pattern = /^[\w-]{1,64}$/;
    expect(newReqId()).toMatch(pattern);
    expect(newReqId()).not.toBe(newReqId());
    // Not a secure context (a phone on a LAN dev server): no randomUUID.
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      expect(newReqId()).toMatch(/^[0-9a-f]{32}$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("what may carry a reqId (#590)", () => {
  it("never a walk: `request` takes only acked types, so the compiler refuses one", () => {
    const walk: GameClientMessage = { type: "walk", x: 1, y: 2, sitting: false };
    // @ts-expect-error a walk is never acked, so it can't be a request (the server refuses one with a reqId, #587)
    const asRequest: AckedClientMessage = walk;
    expect(NEVER_ACKED_TYPES).toContain(asRequest.type);
  });
});
