import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyInput, createGame, DEFAULT_CONFIG, diffView, viewFor, type GameClientMessage, type PlayerView, type Seat, type ViewMeta } from "@mush2/shared";
import { createLiveViewClient, RESYNC_TIMEOUT_MS } from "./liveViewClient.ts";

const META: ViewMeta = {
  cheatsAllowed: false,
  botSpawning: false,
  now: 1_000,
  nextCycleAt: 10_000,
  botsPaused: null,
};

const seats: Seat[] = [
  { id: "p0", name: "Ann", isBot: false, character: "chao" },
  { id: "p1", name: "Bea", isBot: false, character: "frieda" },
  { id: "p2", name: "Cal", isBot: false, character: "jinsu" },
];

function twoViews(): [PlayerView, PlayerView] {
  const g0 = createGame(seats, { ...DEFAULT_CONFIG, manualCycles: true }, 42);
  const v0 = viewFor(g0, "p0");
  const r = applyInput(g0, { type: "chat", by: "p0", channel: "global", text: "hello" });
  if (!r.ok) throw new Error(r.error);
  return [v0, viewFor(r.state, "p0")];
}

describe("createLiveViewClient (#338)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("cancels the reconnect fallback when a full view answers resync in time", () => {
    const [v0, v1] = twoViews();
    const send = vi.fn<(msg: GameClientMessage) => boolean>(() => true);
    const reconnect = vi.fn();
    const onView = vi.fn();
    const client = createLiveViewClient(send, reconnect, onView);

    client.onMessage({ type: "view", seq: 1, view: v0, ...META });
    expect(onView).toHaveBeenCalledTimes(1);

    // Gap triggers one resync and arms the fallback timer.
    client.onMessage({ type: "viewDiff", base: 3, seq: 4, diff: diffView(v0, v1), ...META });
    expect(send).toHaveBeenCalledExactlyOnceWith({ type: "resync" });

    // Further diffs while waiting neither resend resync nor push out the deadline.
    vi.advanceTimersByTime(RESYNC_TIMEOUT_MS / 2);
    client.onMessage({ type: "viewDiff", base: 4, seq: 5, diff: diffView(v0, v1), ...META });
    expect(send).toHaveBeenCalledOnce();

    // Full view arrives before timeout: clears timer and never reconnects.
    client.onMessage({ type: "view", seq: 6, view: v1, ...META });
    expect(onView).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(RESYNC_TIMEOUT_MS * 2);
    expect(reconnect).not.toHaveBeenCalled();
  });

  it("reconnects if resync goes unanswered (e.g. rate-limited with slow_down)", () => {
    const [v0, v1] = twoViews();
    const send = vi.fn<(msg: GameClientMessage) => boolean>(() => true);
    const reconnect = vi.fn();
    const onView = vi.fn();
    const client = createLiveViewClient(send, reconnect, onView);

    client.onMessage({ type: "view", seq: 1, view: v0, ...META });
    client.onMessage({ type: "viewDiff", base: 3, seq: 4, diff: diffView(v0, v1), ...META });
    expect(send).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(RESYNC_TIMEOUT_MS - 1);
    expect(reconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reconnect).toHaveBeenCalledOnce();

    // Also clears `resyncing`, so if reconnect didn't close yet, a new diff isn't stuck in `ignore`.
    client.onMessage({ type: "viewDiff", base: 4, seq: 5, diff: diffView(v0, v1), ...META });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("reconnects immediately without wedging in resyncing when send returns false", () => {
    const [v0, v1] = twoViews();
    let open = false;
    const send = vi.fn<(msg: GameClientMessage) => boolean>(() => open);
    const reconnect = vi.fn();
    const onView = vi.fn();
    const client = createLiveViewClient(send, reconnect, onView);

    client.onMessage({ type: "view", seq: 1, view: v0, ...META });
    client.onMessage({ type: "viewDiff", base: 3, seq: 4, diff: diffView(v0, v1), ...META });
    expect(send).toHaveBeenCalledOnce();
    expect(reconnect).toHaveBeenCalledOnce();

    // Not stuck in `resyncing`: once open, a subsequent diff still requests resync.
    open = true;
    client.onMessage({ type: "viewDiff", base: 4, seq: 5, diff: diffView(v0, v1), ...META });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("cancels a pending resync timeout on close and dispose", () => {
    const [v0, v1] = twoViews();
    const send = vi.fn<(msg: GameClientMessage) => boolean>(() => true);
    const reconnect = vi.fn();
    const client = createLiveViewClient(send, reconnect, vi.fn());

    client.onMessage({ type: "view", seq: 1, view: v0, ...META });
    client.onMessage({ type: "viewDiff", base: 3, seq: 4, diff: diffView(v0, v1), ...META });
    client.onClose();
    vi.advanceTimersByTime(RESYNC_TIMEOUT_MS * 2);
    expect(reconnect).not.toHaveBeenCalled();

    client.onMessage({ type: "viewDiff", base: 4, seq: 5, diff: diffView(v0, v1), ...META });
    client.dispose();
    vi.advanceTimersByTime(RESYNC_TIMEOUT_MS * 2);
    expect(reconnect).not.toHaveBeenCalled();
  });
});
