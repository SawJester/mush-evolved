// Request ids, acks, dedup and ping/pong on the game socket (#587).
import { CHAT_CHANNELS, legalIn, MAX_MESSAGE_BYTES, PING_FRAME, type GameServerMessage, type GameState } from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { asRoom, CHEATS, connect, DEV, gameOf, lastMsg, lastView, newRoom, send, type Conn, type Room } from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

const channel = CHAT_CHANNELS[0]!;
const chat = (text: string, reqId?: string) => ({ type: "chat", channel, text, ...(reqId !== undefined && { reqId }) });
const acks = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "ack");
const errors = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "error");
const posted = (room: Room, text: string) => gameOf(room).chat.filter((m) => m.text === text).length;
type Inner = { dedup: { ackedIds: Record<string, unknown> }; freeSeat(seat: string): Promise<void>; archiver: { listed: boolean; replayReady: boolean; reclaimStorage(): Promise<void> }; act: (...args: unknown[]) => Promise<string | null> };
const inner = (room: Room) => room as unknown as Inner;
const storedAcked = (storage: FakeStorage) => (storage.data.get("game") as { ackedIds?: Record<string, unknown> } | undefined)?.ackedIds;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14) });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("GameRoom acks and dedup (#587)", () => {
  it("applies a repeated reqId once and acks every copy, without using the chat limit", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    for (let i = 0; i < 8; i++) await send(room, a, chat("once only", "r-1"));
    // Past the general limit (10 a second), still inside the chat limit's 10 s.
    vi.advanceTimersByTime(1000);
    expect(posted(room, "once only")).toBe(1);
    expect(acks(a)).toEqual(Array.from({ length: 8 }, () => ({ type: "ack", id: "r-1" })));
    expect(errors(a)).toEqual([]);
    // The chat limit (5 per 10 s) saw one message.
    for (let i = 0; i < 4; i++) await send(room, a, chat(`more ${i}`, `r-more-${i}`));
    expect(acks(a).slice(-4)).toEqual([0, 1, 2, 3].map((i) => ({ type: "ack", id: `r-more-${i}` })));
  });

  it("applies a repeated action reqId once and acks both copies (#590)", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    const move = legalIn(lastView(a)).find((x) => x.type === "move")!;
    const msg = { type: "action", action: move, reqId: "r-move" };
    await send(room, a, msg);
    await send(room, a, msg);
    expect(acks(a)).toEqual([
      { type: "ack", id: "r-move" },
      { type: "ack", id: "r-move" },
    ]);
    expect(errors(a)).toEqual([]);
    expect([...storage.data.keys()].filter((k) => k.startsWith("input:"))).toHaveLength(1);
  });

  it("sends the ack before the new view", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const before = a.sent.length;
    await send(room, a, chat("ordered", "r-order"));
    const types = a.messages<GameServerMessage>().slice(before).map((m) => m.type);
    expect(types.indexOf("ack")).toBeLessThan(types.indexOf("viewDiff"));
    expect(types.filter((t) => t === "ack")).toHaveLength(1);
  });

  it("keeps seats apart: two seats using the same reqId both apply", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    await send(room, a, chat("from a", "same"));
    await send(room, b, chat("from b", "same"));
    expect([posted(room, "from a"), posted(room, "from b")]).toEqual([1, 1]);
    expect(lastMsg(a)).not.toMatchObject({ type: "ack", error: expect.anything() });
  });

  it("gives a resend that arrives mid-processing the original's outcome on its own connection, applied once", async () => {
    const { room } = await newRoom();
    const phone = connect(room, "tok0", "phone");
    const laptop = connect(room, "tok0", "laptop");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const proto = Object.getPrototypeOf(room) as Inner;
    const act = proto.act;
    vi.spyOn(proto, "act").mockImplementationOnce(async function (this: Inner, ...args: unknown[]) {
      await gate;
      return act.apply(this, args);
    });
    const first = send(room, phone, chat("in flight", "r-fly"));
    const second = send(room, laptop, chat("in flight", "r-fly"));
    await Promise.resolve();
    expect(acks(phone).concat(acks(laptop))).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect(posted(room, "in flight")).toBe(1);
    expect(acks(phone)).toEqual([{ type: "ack", id: "r-fly" }]);
    expect(acks(laptop)).toEqual([{ type: "ack", id: "r-fly" }]);
  });

  it("makes a resend that arrives while the original is being saved wait for the save", async () => {
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    const phone = connect(room, "tok0", "phone");
    const laptop = connect(room, "tok0", "laptop");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let saving!: () => void;
    const started = new Promise<void>((r) => (saving = r));
    const put = storage.put.bind(storage);
    vi.spyOn(storage, "put").mockImplementationOnce(async (...args: Parameters<FakeStorage["put"]>) => {
      saving();
      await gate;
      return put(...args);
    });
    const first = send(room, phone, chat("saving", "r-save"));
    await started;
    // The id is remembered in the commit, but the save isn't confirmed: no ack yet.
    const second = send(room, laptop, chat("saving", "r-save"));
    await Promise.resolve();
    expect(acks(laptop)).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect(posted(room, "saving")).toBe(1);
    expect(acks(laptop)).toEqual([{ type: "ack", id: "r-save" }]);
  });

  it("gives a resend mid-processing the original's refusal too, and remembers neither", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0", "a");
    const a2 = connect(room, "tok0", "a2");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const proto = Object.getPrototypeOf(room) as Inner;
    const act = proto.act;
    vi.spyOn(proto, "act").mockImplementationOnce(async function (this: Inner, ...args: unknown[]) {
      await gate;
      return act.apply(this, args);
    });
    const bad = { type: "action", action: { type: "move", to: "no-such-room" }, reqId: "r-bad" };
    const first = send(room, a, bad);
    const second = send(room, a2, bad);
    release();
    await Promise.all([first, second]);
    const [ackA] = acks(a);
    expect(ackA).toMatchObject({ type: "ack", id: "r-bad", error: expect.any(String) });
    expect(acks(a2)).toEqual([ackA]);
    expect(inner(room).dedup.ackedIds).toEqual({});
  });

  it("acks a refusal with its error and no extra error frame, and checks a resend again", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, chat("   ", "r-blank"));
    await send(room, a, chat("   ", "r-blank"));
    expect(acks(a)).toEqual([
      { type: "ack", id: "r-blank", error: "empty_message" },
      { type: "ack", id: "r-blank", error: "empty_message" },
    ]);
    expect(errors(a)).toEqual([]);
    // Moderated both times: each refusal is kept.
    expect([...storage.data.keys()].filter((k) => k.startsWith("blocked:"))).toHaveLength(2);
  });

  it("never remembers a rules refusal, so a resend is checked again", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    const bad = { type: "action", action: { type: "move", to: "no-such-room" }, reqId: "r-illegal" };
    await send(room, a, bad);
    await send(room, a, bad);
    expect(acks(a).map((m) => "error" in m && m.error)).toEqual([expect.any(String), expect.any(String)]);
    expect(inner(room).dedup.ackedIds).toEqual({});
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);
  });

  it("acks slow_down and cheats_disabled with an error, never remembering them", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, { type: "cheatRoom", reqId: "r-cheat" });
    expect(lastMsg(a)).toEqual({ type: "ack", id: "r-cheat", error: "cheats_disabled" });
    for (let i = 0; i < 10; i++) await send(room, a, "x");
    await send(room, a, chat("too fast", "r-fast"));
    expect(lastMsg(a)).toEqual({ type: "ack", id: "r-fast", error: "slow_down" });
    expect(posted(room, "too fast")).toBe(0);
    expect(inner(room).dedup.ackedIds).toEqual({});
  });

  it("answers a message without a reqId as before: errors only", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const before = a.sent.length;
    await send(room, a, chat("no id"));
    expect(a.messages<GameServerMessage>().slice(before).some((m) => m.type === "ack" || m.type === "error")).toBe(false);
    await send(room, a, chat("   "));
    expect(lastMsg(a)).toEqual({ type: "error", message: "empty_message" });
  });

  it("acks a malformed message with a valid reqId, and refuses a bad reqId as malformed", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, { type: "chat", channel: "no-such-channel", text: "x", reqId: "r-mal" });
    expect(lastMsg(a)).toEqual({ type: "ack", id: "r-mal", error: "malformed_message" });
    for (const reqId of ["", "has space", "x".repeat(65), 7, null]) {
      await send(room, a, chat("bad id", reqId as string));
      expect(lastMsg(a)).toEqual({ type: "error", message: "malformed_message" });
    }
    expect(posted(room, "bad id")).toBe(0);
  });

  it("refuses a reqId on a type that is never acked", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const never = [
      { type: "walk", x: 1, y: 1, sitting: false },
      { type: "chatRead", read: {} },
      { type: "logRead", read: {} },
      { type: "chatPage", channel, page: 0 },
      { type: "clearModel" },
      { type: "setModel", provider: "openrouter", model: "m", apiKey: "k" },
      { type: "resync" },
    ];
    for (const msg of never) {
      const before = a.sent.length;
      await send(room, a, { ...msg, reqId: "r-never" });
      expect(a.messages<GameServerMessage>().slice(before), msg.type).toEqual([{ type: "error", message: "malformed_message" }]);
    }
    expect(inner(room).dedup.ackedIds).toEqual({});
  });

  it("counts malformed and oversized frames against the rate limit", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const huge = JSON.stringify(chat("y".repeat(MAX_MESSAGE_BYTES), "r-huge"));
    await send(room, a, huge);
    expect(lastMsg(a)).toEqual({ type: "error", message: "malformed_message" });
    // Short in characters, long in bytes.
    await send(room, a, JSON.stringify({ type: "note", tab: 0, text: "€".repeat(MAX_MESSAGE_BYTES / 3 + 1) }));
    expect(lastMsg(a)).toEqual({ type: "error", message: "malformed_message" });
    for (let i = 0; i < 8; i++) await send(room, a, huge);
    await send(room, a, chat("after junk", "r-after"));
    expect(lastMsg(a)).toEqual({ type: "ack", id: "r-after", error: "slow_down" });
  });

  it("acks Superkube bot spawning once, and a resend doesn't spawn again", async () => {
    const room = asRoom(new FakeStorage(), DEV);
    const first = await room.join("Ann", "chao");
    if (!first.ok) throw new Error(first.error);
    const conn = connect(room, first.token);
    await send(room, conn, { type: "cheatRoom" });
    await send(room, conn, { type: "spawnBot", character: "frieda", reqId: "r-bot" });
    await send(room, conn, { type: "spawnBot", character: "frieda", reqId: "r-bot" });
    expect(acks(conn)).toEqual([
      { type: "ack", id: "r-bot" },
      { type: "ack", id: "r-bot" },
    ]);
    expect(errors(conn)).toEqual([]);
    expect(gameOf(room).players.filter((p) => p.character === "frieda")).toHaveLength(1);
  });

  it("closes the cheat Leave ship cleanly and drops its ack on the non-live socket (#611)", async () => {
    const { room } = await newRoom(3, new FakeStorage(), CHEATS);
    const a = connect(room, "tok0");
    await send(room, a, { type: "leaveShip", reqId: "r-leave" });
    expect(a.closed?.code).toBe(4001);
    expect(errors(a)).toEqual([]);
    // Once the seat is released, the socket is no longer live so the ack is dropped; the client sees 4001.
    expect(acks(a)).toEqual([]);
    expect(inner(room).dedup.ackedIds).toEqual({});
  });

  it("remembers accepted ids across a reload, and forgets them with time", async () => {
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    await send(room, connect(room, "tok0"), chat("kept", "r-kept"));
    expect(storedAcked(storage)).toEqual({ p0: [{ id: "r-kept", at: Date.now() }] });
    const reloaded = asRoom(storage);
    await reloaded.onStart();
    const a = connect(reloaded, "tok0");
    await send(reloaded, a, chat("kept", "r-kept"));
    expect(lastMsg(a)).toEqual({ type: "ack", id: "r-kept" });
    expect(posted(reloaded, "kept")).toBe(1);
    // Long after any resend: applied as new.
    vi.advanceTimersByTime(3 * 60 * 1000);
    await send(reloaded, a, chat("kept", "r-kept"));
    expect(posted(reloaded, "kept")).toBe(2);
    // The old entry is dropped when the new one is added.
    expect(storedAcked(storage)).toEqual({ p0: [{ id: "r-kept", at: Date.now() }] });
  });

  it("drops expired ids from the snapshot on any save", async () => {
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    await send(room, connect(room, "tok0"), chat("old", "r-old"));
    vi.advanceTimersByTime(3 * 60 * 1000);
    // A save that remembers nothing (no reqId).
    await send(room, connect(room, "tok1"), chat("unrelated"));
    expect(storedAcked(storage)).toEqual({});
  });

  it("keeps at most 16 ids per seat", async () => {
    const { room } = await newRoom(3, new FakeStorage(), CHEATS);
    const a = connect(room, "tok0");
    for (let i = 0; i < 20; i++) {
      await send(room, a, { type: "cheat", cheat: "infiniteAp", on: i % 2 === 0, reqId: `r-${i}` });
      vi.advanceTimersByTime(200);
    }
    const ids = (inner(room).dedup.ackedIds.p0 as { id: string }[]).map((x) => x.id);
    expect(ids).toEqual(Array.from({ length: 16 }, (_, i) => `r-${i + 4}`));
  });

  it("forgets a seat's ids when it is freed, retired or reclaimed", async () => {
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    await send(room, connect(room, "tok0"), chat("one", "r-1"));
    await send(room, connect(room, "tok1"), chat("two", "r-2"));
    await inner(room).freeSeat("p0");
    expect(storedAcked(storage)).toEqual({ p1: [expect.objectContaining({ id: "r-2" })] });
    expect(await room.retire()).toBe(true);
    expect(inner(room).dedup.ackedIds).toEqual({});

    const other = await newRoom(3);
    await send(other.room, connect(other.room, "tok0"), chat("three", "r-3"));
    const ended = other.room as unknown as Inner & { game: GameState; singlePlayer: boolean };
    ended.game.phase = "ended";
    ended.archiver.listed = true;
    ended.archiver.replayReady = true;
    ended.singlePlayer = true;
    await ended.archiver.reclaimStorage();
    expect(ended.dedup.ackedIds).toEqual({});
  });

  it("answers the exact ping frame with a pong, at most once a second, before the rate limit", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    for (let i = 0; i < 10; i++) await send(room, a, "x");
    const before = a.sent.length;
    await send(room, a, PING_FRAME);
    expect(a.sent.slice(before)).toEqual(['{"type":"pong"}']);
    await send(room, a, PING_FRAME);
    expect(a.sent.length).toBe(before + 1);
    vi.advanceTimersByTime(1000);
    await send(room, a, PING_FRAME);
    expect(a.sent.length).toBe(before + 2);
    // Any other spelling is malformed (and counted).
    vi.advanceTimersByTime(1000);
    for (const raw of ['{"type": "ping"}', '{"type":"ping","reqId":"r-ping"}']) {
      await send(room, a, raw);
      expect(lastMsg(a)).toEqual({ type: "error", message: "malformed_message" });
    }
  });
});

describe("GameRoom reqIds never leak (#587)", () => {
  it("keeps a sentinel reqId to the connection that sent it", async () => {
    const SENTINEL = "SENTINEL-req-587";
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    const a = connect(room, "tok0", "a");
    const aOther = connect(room, "tok0", "a-other");
    const b = connect(room, "tok1");
    await send(room, a, chat("hello all", SENTINEL));
    await send(room, b, { type: "chatPage", channel, page: 0 });
    await send(room, a, { type: "chatPage", channel, page: 0 });
    expect(a.sent.join("")).toContain(SENTINEL);
    for (const msg of [...aOther.sent, ...b.sent, ...a.sent.filter((m) => !m.startsWith('{"type":"ack"'))]) expect(msg).not.toContain(SENTINEL);
    // Nowhere in storage but the remembered ids: not the state, the record, chat pages or bot memories.
    for (const [key, value] of storage.data) {
      if (key === "game") {
        const { ackedIds, ...rest } = value as { ackedIds: unknown };
        expect(JSON.stringify(ackedIds)).toContain(SENTINEL);
        expect(JSON.stringify(rest)).not.toContain(SENTINEL);
      } else expect(JSON.stringify(value), key).not.toContain(SENTINEL);
    }
  });
});
