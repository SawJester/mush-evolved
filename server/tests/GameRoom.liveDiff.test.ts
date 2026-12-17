import { describe, expect, it, vi } from "vitest";
import { applyLiveView, INITIAL_LIVE_VIEW, swapMinds, viewFor, type GameServerMessage, type RateLimitCount } from "@mush2/shared";
import { FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { asRoom, CHEATS, connect, gameOf, lastView, newRoom, send, type Conn } from "./gameRoomHarness.ts";

vi.mock("partyserver", () => ({ Server: FakeServer }));

const viewMsgs = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "view" || m.type === "viewDiff");

describe("GameRoom live view diffs (#338)", () => {
  it("sends a full view on connect and viewDiffs on subsequent changes, matching viewFor at every step", async () => {
    const { room } = await newRoom(3);
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");

    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view"]);
    expect(lastView(a)).toEqual(viewFor(gameOf(room), "p0"));

    // Chat changes both seats' views via viewDiff.
    await send(room, a, { type: "chat", channel: "global", text: "hello crew" });
    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view", "viewDiff"]);
    expect(viewMsgs(b).map((m) => m.type)).toEqual(["view", "viewDiff"]);
    expect(lastView(a)).toEqual(viewFor(gameOf(room), "p0"));
    expect(lastView(b)).toEqual(viewFor(gameOf(room), "p1"));

    // Diff frame is much smaller than the initial full view.
    const fullSize = a.sent.find((s) => JSON.parse(s).type === "view")!.length;
    const diffSize = a.sent.findLast((s) => JSON.parse(s).type === "viewDiff")!.length;
    expect(diffSize).toBeLessThan(fullSize / 4);
  });

  it("skips sending a frame when an input does not change a connection's view or metadata", async () => {
    const { room } = await newRoom(3);
    // Put p0 and p1 in different rooms so p0 walking does not affect p1's view.
    gameOf(room).players[0]!.room = "bridge";
    gameOf(room).players[1]!.room = "lab";
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    const bCount = b.sent.length;

    await send(room, a, { type: "walk", x: 1, y: 1, sitting: false });
    expect(b.sent.length).toBe(bCount);
  });

  it("answers resync with a full view and resumes viewDiff from the new seq", async () => {
    const { room } = await newRoom(3);
    const a = connect(room, "tok0");

    await send(room, a, { type: "chat", channel: "global", text: "first" });
    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view", "viewDiff"]);

    await send(room, a, { type: "resync" });
    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view", "viewDiff", "view"]);

    await send(room, a, { type: "chat", channel: "global", text: "second" });
    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view", "viewDiff", "view", "viewDiff"]);
    expect(lastView(a)).toEqual(viewFor(gameOf(room), "p0"));

    // Simulate a client that dropped a frame and resynced: verify it recovers cleanly.
    const msgs = viewMsgs(a);
    let client = INITIAL_LIVE_VIEW;
    const first = applyLiveView(client, msgs[0]!);
    if (first.kind !== "view") throw new Error("expected initial view");
    client = first.state;
    // Skip msgs[1] and feed a bogus gapped diff to trigger resync, then apply the server's resync full view (msgs[2]) and next diff (msgs[3]).
    const gap = applyLiveView(client, { ...msgs[3]!, type: "viewDiff", base: 999, seq: 1000 } as Extract<GameServerMessage, { type: "viewDiff" }>);
    expect(gap.kind).toBe("resync");
    const synced = applyLiveView(gap.state, msgs[2]!);
    expect(synced.kind).toBe("view");
    if (synced.kind !== "view") throw new Error("expected full view");
    const resumed = applyLiveView(synced.state, msgs[3]!);
    expect(resumed.kind).toBe("view");
    if (resumed.kind !== "view") throw new Error("expected resumed diff");
    expect(resumed.view).toEqual(viewFor(gameOf(room), "p0"));
  });

  it("sends a full view on reconnect and after a DO restart", async () => {
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    const a = connect(room, "tok0", "conn-a");
    await send(room, a, { type: "chat", channel: "global", text: "before" });
    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view", "viewDiff"]);

    // Close and reconnect with the same connection id: must get a full view.
    await room.onClose(a as never);
    const a2 = connect(room, "tok0", "conn-a");
    expect(viewMsgs(a2).map((m) => m.type)).toEqual(["view"]);

    // Restart the room from storage: a new connection gets a full view.
    const revived = asRoom(storage);
    await revived.onStart();
    const a3 = connect(revived, "tok0", "conn-b");
    expect(viewMsgs(a3).map((m) => m.type)).toEqual(["view"]);
    expect(lastView(a3)).toEqual(viewFor(gameOf(revived), "p0"));
  });

  it("sends a full view when a seat's body changes via Transfer (never diffs across bodies) and resends chatRead via afterView", async () => {
    const { room } = await newRoom(3, new FakeStorage(), {}, { p0: "human", p1: "mush" });
    const a = connect(room, "tok0");
    const b = connect(room, "tok2");
    const chatReads = () => a.messages<GameServerMessage>().filter((m) => m.type === "chatRead");
    expect(chatReads()).toHaveLength(1);

    // Simulate a Transfer swapping p0's mind into p1's Mush body (which reads the newly readable "mush" channel).
    gameOf(room).players[0]!.mind = "p1";
    gameOf(room).players[1]!.mind = "p0";

    // Another seat triggers a broadcast so `a`'s only new `chatRead` comes from `afterView` on the full-view branch.
    await send(room, b, { type: "chat", channel: "global", text: "after swap" });
    expect(viewMsgs(a).map((m) => m.type)).toEqual(["view", "view"]);
    expect(lastView(a).you.id).toBe("p1");
    expect(chatReads()).toHaveLength(2);
  });

  it("clears and does not advance lastViews/connViewSeq when conn.send throws", async () => {
    const { room } = await newRoom(3);
    const caches = room as unknown as {
      lastViews: Map<string, unknown>;
      connViewSeq: Map<string, number>;
    };
    const a = connect(room, "tok0", "conn-throw");
    const b = connect(room, "tok1", "conn-ok");
    expect(caches.connViewSeq.get("conn-throw")).toBe(1);
    expect(caches.lastViews.has("conn-throw")).toBe(true);

    // Diff branch: a dead socket that throws on send must not retain a cached view or advance seq.
    vi.spyOn(a, "send").mockImplementation(() => {
      throw new Error("socket closed");
    });
    await send(room, b, { type: "chat", channel: "global", text: "hello" });
    expect(caches.lastViews.has("conn-throw")).toBe(false);
    expect(caches.connViewSeq.has("conn-throw")).toBe(false);

    // Full-view branch: a subsequent sendView (no prev cached) that throws must also leave caches empty.
    await send(room, b, { type: "chat", channel: "global", text: "again" });
    expect(caches.lastViews.has("conn-throw")).toBe(false);
    expect(caches.connViewSeq.has("conn-throw")).toBe(false);
  });

  it("never leaks hidden Mush info to a human seat in viewDiff frames", async () => {
    const { room } = await newRoom(3, new FakeStorage(), {}, { p0: "human", p1: "mush" });
    const humanConn = connect(room, "tok0");
    const mushConn = connect(room, "tok1");
    const humanBefore = humanConn.sent.length;

    // Mush posts in the secret Mush channel: human receives no frame at all, zero leaked text, and no seq jump.
    const secret = "SECRET_MUSH_PLAN_XYZ";
    await send(room, mushConn, { type: "chat", channel: "mush", text: secret });
    await send(room, mushConn, { type: "chat", channel: "mush", text: `${secret}_2` });
    expect(humanConn.sent.length).toBe(humanBefore);
    expect(humanConn.sent.join("\n")).not.toContain(secret);
    expect(lastView(mushConn).chat.some((m) => m.text === secret)).toBe(true);

    // Next update to the human must advance seq by 1 (1 -> 2), never revealing how many Mush updates happened.
    await send(room, humanConn, { type: "chat", channel: "global", text: "hi" });
    expect(viewMsgs(humanConn).map((m) => m.seq)).toEqual([1, 2]);
  });

  it("drops cached per-connection views on socket error, seat release, session revoke, and room teardown", async () => {
    const { room } = await newRoom(3, new FakeStorage(), CHEATS);
    const caches = room as unknown as {
      lastViews: Map<string, unknown>;
      connViewSeq: Map<string, number>;
      tokenSessions: Record<string, string>;
    };
    caches.tokenSessions.tok1 = "sess-1";

    const a = connect(room, "tok0", "conn-err");
    const b = connect(room, "tok1", "conn-rev");
    const c = connect(room, "tok2", "conn-leave");
    expect([...caches.lastViews.keys()].sort()).toEqual(["conn-err", "conn-leave", "conn-rev"]);

    // Socket error without onClose still frees the cached view and seq.
    await room.onError(a as never);
    expect(caches.lastViews.has("conn-err")).toBe(false);
    expect(caches.connViewSeq.has("conn-err")).toBe(false);

    // Session revocation drops the closed socket's cached view immediately.
    await room.revokeSession("sess-1");
    expect(b.closed?.code).toBe(4001);
    expect(caches.lastViews.has("conn-rev")).toBe(false);
    expect(caches.connViewSeq.has("conn-rev")).toBe(false);

    // Leaving the ship drops the seat's closed socket cache immediately.
    await send(room, c, { type: "leaveShip" });
    expect(c.closed?.code).toBe(4001);
    expect(caches.lastViews.has("conn-leave")).toBe(false);
    expect(caches.connViewSeq.has("conn-leave")).toBe(false);

    // Reconnect a surviving token, then retire: teardownInMemory clears all remaining caches.
    connect(room, "tok0", "conn-retire");
    expect(caches.lastViews.has("conn-retire")).toBe(true);
    await room.retire();
    expect(caches.lastViews.size).toBe(0);
    expect(caches.connViewSeq.size).toBe(0);
  });

  it("detaches cached baselines so in-place GameState mutations still emit viewDiffs", async () => {
    const { room } = await newRoom(3);
    const conn = connect(room, "tok0");
    expect(lastView(conn).you.skills).not.toContain("pilot");

    // Mutate a nested PlayerState array in place (shared with raw viewFor output unless detached).
    gameOf(room).players[0]!.skills.push("pilot");
    (room as unknown as { broadcastViews(): void }).broadcastViews();

    expect(viewMsgs(conn).map((m) => m.type)).toEqual(["view", "viewDiff"]);
    expect(lastView(conn).you.skills).toContain("pilot");
  });

  it("sends full views across spectating (#514) transitions and viewDiffs for normal updates while watching", async () => {
    const { room } = await newRoom(3, new FakeStorage(), {}, { p0: "mush", p1: "mush", p2: "human" });
    const game = gameOf(room);
    const p0 = game.players.find((p) => p.id === "p0")!;
    const p1 = game.players.find((p) => p.id === "p1")!;
    const p2 = game.players.find((p) => p.id === "p2")!;
    p0.alive = false;
    const broadcast = () => (room as unknown as { broadcastViews(): void }).broadcastViews();

    const dead = connect(room, "tok0");
    const teammate = connect(room, "tok1");
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view"]);

    // Starting watch switches perspective -> full view.
    await send(room, dead, { type: "watch", target: "p1" });
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view", "view"]);
    expect(lastView(dead).you.id).toBe("p1");

    // Normal action while watching -> viewDiff.
    await send(room, teammate, { type: "chat", channel: "global", text: "still alive" });
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view", "view", "viewDiff"]);
    expect(lastView(dead).chat.some((m) => m.text === "still alive")).toBe(true);

    // Watched teammate transfers to another body -> full view for the new perspective.
    const cur = gameOf(room);
    swapMinds(cur, cur.players.find((p) => p.id === "p1")!, cur.players.find((p) => p.id === "p2")!);
    broadcast();
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view", "view", "viewDiff", "view"]);
    expect(lastView(dead).you.id).toBe("p2");

    // Stopping watch explicitly -> full view back to own seat.
    await send(room, dead, { type: "watch", target: null });
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view", "view", "viewDiff", "view", "view"]);
    expect(lastView(dead).you.id).toBe("p0");
    expect(lastView(dead).spectating).toBeUndefined();

    // Watch again, then teammate dies -> full view back to own seat.
    await send(room, dead, { type: "watch", target: "p2" });
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view", "view", "viewDiff", "view", "view", "view"]);
    expect(lastView(dead).you.id).toBe("p2");
    gameOf(room).players.find((p) => p.id === "p2")!.alive = false;
    broadcast();
    expect(viewMsgs(dead).map((m) => m.type)).toEqual(["view", "view", "viewDiff", "view", "view", "view", "view"]);
    expect(lastView(dead).you.id).toBe("p0");
    expect(lastView(dead).spectating).toBeUndefined();
  });

  it("rate-limits resync to 3 per 10 s, silently dropping the 4th while recording the hit", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14, 10) });
    try {
      const { room } = await newRoom(3);
      const conn = connect(room, "tok0");
      expect(viewMsgs(conn).map((m) => m.type)).toEqual(["view"]);

      for (let i = 0; i < 3; i++) await send(room, conn, { type: "resync" });
      expect(viewMsgs(conn).map((m) => m.type)).toEqual(["view", "view", "view", "view"]);

      const sentBefore = conn.sent.length;
      await send(room, conn, { type: "resync" });
      expect(conn.sent.length).toBe(sentBefore);
      expect(conn.messages<GameServerMessage>().filter((m) => m.type === "error")).toEqual([]);
      const hits = (room as unknown as { rateLimited: RateLimitCount[] }).rateLimited;
      expect(hits).toEqual([{ seat: "p0", accountId: null, count: 1 }]);
    } finally {
      vi.useRealTimers();
    }
  });
});
