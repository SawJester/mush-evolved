import { describe, expect, it } from "vitest";
import {
  applyInput,
  applyLiveView,
  CHAT_PAGE,
  createGame,
  DEFAULT_CONFIG,
  diffView,
  INITIAL_LIVE_VIEW,
  parseGameEnvelope,
  resetLiveViewOnClose,
  takeChatOutbox,
  viewFor,
  type GameServerMessage,
  type LiveViewMessage,
  type PlayerView,
  type Seat,
  type ViewDiff,
  type ViewMeta,
} from "../src/index.ts";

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
  const v1 = viewFor(r.state, "p0");
  return [v0, v1];
}

describe("liveView (#338)", () => {
  it("applies a full view and subsequent viewDiffs, preserving untouched subtrees", () => {
    const [v0, v1] = twoViews();
    const diff = diffView(v0, v1);
    expect(diff).toBeDefined();

    const first = applyLiveView(INITIAL_LIVE_VIEW, { type: "view", seq: 1, view: v0, ...META });
    expect(first.kind).toBe("view");
    if (first.kind !== "view") throw new Error("expected view");
    expect(first.view).toEqual(v0);
    expect(first.state.seq).toBe(1);

    const second = applyLiveView(first.state, { type: "viewDiff", base: 1, seq: 2, diff, ...META, now: 2_000 });
    expect(second.kind).toBe("view");
    if (second.kind !== "view") throw new Error("expected view");
    expect(second.view).toEqual(v1);
    expect(second.state.seq).toBe(2);
    expect(second.meta.now).toBe(2_000);
    // Untouched subtrees keep their exact reference identity.
    expect(second.view.rooms).toBe(first.view.rooms);
    expect(second.view.config).toBe(first.view.config);
  });

  it("handles metadata-only viewDiffs (no diff payload) without changing the view reference", () => {
    const [v0] = twoViews();
    const first = applyLiveView(INITIAL_LIVE_VIEW, { type: "view", seq: 1, view: v0, ...META });
    if (first.kind !== "view") throw new Error("expected view");

    const metaOnly = applyLiveView(first.state, { type: "viewDiff", base: 1, seq: 2, ...META, botsPaused: "unavailable" });
    expect(metaOnly.kind).toBe("view");
    if (metaOnly.kind !== "view") throw new Error("expected view");
    expect(metaOnly.view).toBe(first.view);
    expect(metaOnly.meta.botsPaused).toBe("unavailable");
    expect(metaOnly.state.seq).toBe(2);
  });

  it("requests resync once on a sequence gap, ignores further diffs until a full view arrives, then resumes", () => {
    const [v0, v1] = twoViews();
    const diff = diffView(v0, v1);

    const first = applyLiveView(INITIAL_LIVE_VIEW, { type: "view", seq: 1, view: v0, ...META });
    if (first.kind !== "view") throw new Error("expected view");

    // Gap: expected base 1, got base 3.
    const gapped = applyLiveView(first.state, { type: "viewDiff", base: 3, seq: 4, diff, ...META });
    expect(gapped.kind).toBe("resync");
    expect(gapped.state.resyncing).toBe(true);
    expect(gapped.state.view).toBe(v0);

    // Another diff while resyncing is ignored instead of spamming resync.
    const ignored = applyLiveView(gapped.state, { type: "viewDiff", base: 4, seq: 5, diff, ...META });
    expect(ignored.kind).toBe("ignore");
    expect(ignored.state.resyncing).toBe(true);

    // Full view arrives: clears resyncing and updates seq.
    const synced = applyLiveView(ignored.state, { type: "view", seq: 6, view: v1, ...META });
    expect(synced.kind).toBe("view");
    if (synced.kind !== "view") throw new Error("expected view");
    expect(synced.state.resyncing).toBe(false);
    expect(synced.state.seq).toBe(6);
    expect(synced.view).toEqual(v1);
  });

  it("requests resync if a viewDiff arrives before any full view", () => {
    const res = applyLiveView(INITIAL_LIVE_VIEW, { type: "viewDiff", base: 1, seq: 2, ...META });
    expect(res.kind).toBe("resync");
    expect(res.state.resyncing).toBe(true);
  });

  it("requests resync safely when applyDiff throws on a malformed diff", () => {
    const [v0] = twoViews();
    const first = applyLiveView(INITIAL_LIVE_VIEW, { type: "view", seq: 1, view: v0, ...META });
    if (first.kind !== "view") throw new Error("expected view");

    // An array diff at the root of an object throws in `applyDiff`.
    const corrupt: ViewDiff = { k: "a", a: [1] };
    const failed = applyLiveView(first.state, { type: "viewDiff", base: 1, seq: 2, diff: corrupt, ...META });
    expect(failed.kind).toBe("resync");
    expect(failed.state.view).toBe(v0);
  });

  it("resetLiveViewOnClose keeps the rendered view but clears seq so stale diffs trigger resync", () => {
    const [v0, v1] = twoViews();
    const first = applyLiveView(INITIAL_LIVE_VIEW, { type: "view", seq: 1, view: v0, ...META });
    if (first.kind !== "view") throw new Error("expected view");

    const closed = resetLiveViewOnClose(first.state);
    expect(closed.view).toBe(v0);
    expect(closed.seq).toBeNull();
    expect(closed.resyncing).toBe(false);

    const stale = applyLiveView(closed, { type: "viewDiff", base: 1, seq: 2, diff: diffView(v0, v1), ...META });
    expect(stale.kind).toBe("resync");

    // Reconnect sends a full view and passes through `share`.
    let sharedCalled = false;
    const reconnected = applyLiveView(closed, { type: "view", seq: 1, view: v1, ...META }, (prev, next) => {
      sharedCalled = prev === v0;
      return next;
    });
    expect(reconnected.kind).toBe("view");
    expect(sharedCalled).toBe(true);
  });

  it("parses resync as an unacked client message and rejects resync with a reqId", () => {
    expect(parseGameEnvelope('{"type":"resync"}')).toEqual({ msg: { type: "resync" } });
    expect(parseGameEnvelope('{"type":"resync","reqId":"r1"}')).toEqual({ msg: null });
    // Type-level check that LiveViewMessage matches GameServerMessage's view variants.
    const msg: GameServerMessage = { type: "viewDiff", base: 1, seq: 2, ...META };
    const live: LiveViewMessage = msg;
    expect(live.type).toBe("viewDiff");
  });

  it("keeps viewDiff small and preserves surviving ChatLine identities when a 50-message chat page seals", () => {
    let state = createGame(seats, { ...DEFAULT_CONFIG, manualCycles: true }, 42);
    // One botany message up front, then 50 contiguous page-0 global messages (so sealing drops 50 in a row, testing m = 50),
    // then page-1 global messages interleaved with botany messages; PlayerView strips `.id`.
    const b0 = applyInput(state, { type: "chat", by: "p1", channel: "botany", text: `botany opener ${"y".repeat(30)}` });
    if (!b0.ok) throw new Error(b0.error);
    state = b0.state;
    takeChatOutbox(state);
    for (let i = 0; i < 2 * CHAT_PAGE; i++) {
      const r = applyInput(state, { type: "chat", by: "p0", channel: "global", text: `global line ${i} ${"x".repeat(30)}` });
      if (!r.ok) throw new Error(r.error);
      state = r.state;
      takeChatOutbox(state);
      if (i >= CHAT_PAGE && i % 5 === 4) {
        const b = applyInput(state, { type: "chat", by: "p1", channel: "botany", text: `botany note ${i} ${"y".repeat(30)}` });
        if (!b.ok) throw new Error(b.error);
        state = b.state;
        takeChatOutbox(state);
      }
    }
    const beforeSeal = viewFor(state, "p0");
    // Message 101 seals page 0 (50 global messages leave `state.chat` at once).
    const seal = applyInput(state, { type: "chat", by: "p0", channel: "global", text: "triggers page 0 drop" });
    if (!seal.ok) throw new Error(seal.error);
    takeChatOutbox(seal.state);
    const afterSeal = viewFor(seal.state, "p0");

    const diff = diffView(beforeSeal, afterSeal);
    expect(diff).toBeDefined();
    // Removals + 1 append stay tiny compared to the multi-KB chat list.
    expect(JSON.stringify(diff).length).toBeLessThan(800);
    expect(JSON.stringify(afterSeal.chat).length).toBeGreaterThan(5_000);

    const first = applyLiveView(INITIAL_LIVE_VIEW, { type: "view", seq: 1, view: beforeSeal, ...META });
    if (first.kind !== "view") throw new Error("expected view");
    const second = applyLiveView(first.state, { type: "viewDiff", base: 1, seq: 2, diff, ...META });
    if (second.kind !== "view") throw new Error("expected view");
    expect(second.view).toEqual(afterSeal);
    // Surviving messages both before and after the 50-message drop keep reference identity.
    expect(second.view.chat.find((m) => m.channel === "botany" && m.seq === 0)).toBe(
      first.view.chat.find((m) => m.channel === "botany" && m.seq === 0),
    );
    expect(second.view.chat.find((m) => m.channel === "global" && m.seq === CHAT_PAGE)).toBe(
      first.view.chat.find((m) => m.channel === "global" && m.seq === CHAT_PAGE),
    );
  });
});
