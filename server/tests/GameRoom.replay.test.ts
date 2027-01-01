import {
  CHAT_CHANNELS,
  MUSH_CHANNEL,
  type ChannelId,
  type ChatMessage,
  fullViewFor,
  HISTORY_VERSION,
  legalIn,
  rebuildHistory,
  replayKeys,
  STANDARD_SETUP,
  type GameServerMessage,
  type GameState,
  type GameSetup,
  type ChunkEntry,
  type FullView,
  type ReplayIndex,
  type ReplayModeration,
  type RecordedInput,
  type SeatStarts,
} from "@mush2/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore } from "../src/accountStore.ts";
import { GameStore } from "../src/gameStore.ts";
import { ShipStore } from "../src/shipStore.ts";
import { FakeR2Bucket, FakeServer, FakeStorage, seats, tokensFor } from "../src/testing/fakes.ts";
import { migratedDatabase } from "./sqliteD1.ts";
import {
  GameRoom,
  RECLAIM_DELAY_MS,
  type Conn,
  type Room,
  asRoom,
  newRoom,
  connect,
  CHEATS,
  expectHistory,
  send,
  lastView,
  gameOf,
} from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

describe("GameRoom replay history (#335)", () => {
  it("stores each input's change to the full view, and the history rebuilds fullViewFor at every step, across a restart and a cycle", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 19, 14));
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage, CHEATS);
    const c = connect(room, "tok0");
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    await send(room, c, { type: "action", action: legalIn(lastView(c)).find((x) => x.type === "move")! });
    await vi.advanceTimersByTimeAsync(1600);
    // Evicted: the next input carries the view as the revived room loaded it.
    const revived = asRoom(storage, CHEATS);
    await revived.onStart();
    const c2 = connect(revived, "tok0");
    await send(revived, c2, { type: "chat", channel: CHAT_CHANNELS[0], text: "back" });
    vi.setSystemTime(Date.UTC(2026, 9, 19, 15));
    await revived.onAlarm();
    await send(revived, c2, { type: "action", action: { type: "ready" } });
    await send(revived, c2, { type: "chat", channel: CHAT_CHANNELS[0], text: "after" });
    vi.useRealTimers();

    const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T;
    const record = json<RecordedInput[]>([...(await storage.list({ prefix: "input:" })).values()]);
    const steps = record.map((r) => r.history!);
    expect(steps.every((s) => s !== undefined)).toBe(true);
    // A full copy at the launch's first input, at the restart's first input and at every cycle; changes otherwise.
    const kinds = steps.map((s) => ("full" in s ? "full" : "base" in s ? "base" : "diff"));
    expect(kinds[0]).toBe("base");
    expect(kinds.filter((k) => k === "base")).toHaveLength(2);
    record.forEach((r, i) => {
      if (r.input.type === "cycle") expect(kinds[i]).toBe("full");
    });
    expect(record.some((r) => r.input.type === "cycle")).toBe(true);
    for (const s of steps) if ("v" in s) expect(s.v).toBe(HISTORY_VERSION);

    const setup = json<GameSetup>(await storage.get("setup"));
    const { starts } = json<{ starts: SeatStarts }>(await storage.get("game"));
    expectHistory(setup, record, starts);
  });

  it("keeps an ordinary input's change small: a chat line is an append, not a copy of the log", async () => {
    const { room, storage } = await newRoom(3);
    const c = connect(room, "tok0");
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "first" });
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "second" });
    const step = (storage.data.get("input:000000001") as RecordedInput).history!;
    expect(step).not.toHaveProperty("base");
    expect(JSON.stringify(step).length).toBeLessThan(700);
    expect(step).toMatchObject({ diff: { k: "o", c: { chat: { k: "a", a: [expect.objectContaining({ text: "second" })] } } } });
  });
});

describe("GameRoom replay copy to R2 (#336)", () => {
  type Copying = { archiver: { copyReplay(): Promise<void> }; persist(): Promise<void>; game: GameState; starts: SeatStarts | null; env: Record<string, unknown> };
  const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T;
  const ready = (storage: FakeStorage) => (storage.data.get("game") as { replayReady?: boolean }).replayReady;

  /** A game with a few inputs and a cycle (two chunks), ended by hand; `last` is the full view after its last input. */
  async function endedRoom(bucket = new FakeR2Bucket(), storage = new FakeStorage()) {
    vi.setSystemTime(Date.UTC(2026, 9, 19, 14));
    const room = asRoom(storage, CHEATS);
    (room as unknown as Copying).env.REPLAYS = bucket;
    await room.setup(seats(3), tokensFor(3), { p0: "mush" });
    const c = connect(room, "tok0");
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    vi.setSystemTime(Date.UTC(2026, 9, 19, 15));
    await room.onAlarm();
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "after" });
    const inner = room as unknown as Copying;
    const last = json<FullView>(fullViewFor(inner.game, inner.starts));
    inner.game.phase = "ended";
    inner.game.winner = "humans";
    inner.game.ending = "sol";
    // Saved, as the input that ends a game is.
    await inner.persist();
    return { room, inner, storage, bucket, last };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    return () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
  });

  it("copies nothing while the game runs", async () => {
    const bucket = new FakeR2Bucket();
    const { room, storage } = await newRoom(3, new FakeStorage(), { RULES_VERSION: "test" });
    (room as unknown as Copying).env.REPLAYS = bucket;
    await (room as unknown as Copying).archiver.copyReplay();
    expect(bucket.puts).toBe(0);
    expect(ready(storage)).toBe(false);
  });

  it("copies the chunks then the index, once, and they rebuild the game's last full view", async () => {
    const { inner, storage, bucket, last } = await endedRoom();
    await inner.archiver.copyReplay();
    await inner.archiver.copyReplay();
    expect(ready(storage)).toBe(true);
    const index = await bucket.json<ReplayIndex>(replayKeys.index("test-room"));
    expect(index).toMatchObject({ v: HISTORY_VERSION, roomId: "test-room", rulesVersion: "test", realTime: true });
    expect(index.seats).toHaveLength(8);
    expect(index.moments!.length).toBeGreaterThan(0);
    expect(index.moments).toEqual((inner as unknown as { game: { keyMoments: unknown } }).game.keyMoments);
    expect(index.seats.find((s) => s.seat === "p0")).toMatchObject({ role: "mush" });
    expect(JSON.stringify(index)).not.toContain("Human 0");
    // Launch to the first cycle, then the cycle onward.
    expect(index.chunks).toHaveLength(2);
    expect(bucket.puts, "written once").toBe(index.chunks.length + 3);
    const inputs = (await storage.list({ prefix: "input:" })).size;
    expect(index.chunks.reduce((n, c) => n + c.inputs, 0)).toBe(inputs);
    const chunk = bucket.objects.get(replayKeys.chunk("test-room", 1))!;
    expect(chunk.httpMetadata).toEqual({ contentType: "application/json", contentEncoding: "gzip" });
    const entries = await bucket.json<ChunkEntry[]>(replayKeys.chunk("test-room", 1));
    expect(rebuildHistory(entries.map((e) => e.history)).at(-1)!.view).toEqual(last);
    const chatObj = bucket.objects.get(replayKeys.chat("test-room"))!;
    expect(chatObj.httpMetadata).toEqual({ contentType: "application/json", contentEncoding: "gzip" });
    const chat = await bucket.json<ChatMessage[]>(replayKeys.chat("test-room"));
    expect(chat.filter((m) => m.from !== null).map((m) => m.text)).toEqual(["hello", "after"]);
    // Each entry is only its time and history: no input, raw text or chat id.
    for (const e of entries) expect(Object.keys(e).sort()).toEqual(["at", "history"]);
    expect(await bucket.json<ReplayModeration>(replayKeys.moderation("test-room"))).toEqual({
      v: HISTORY_VERSION,
      roomId: "test-room",
      raw: {},
      rawByInput: {},
      blocked: [],
      holders: [],
      rateLimited: [],
    });
  });

  it("retries a failed copy from the alarm, and isn't ready until every chunk, moderation.json, and the index are written", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const bucket = new FakeR2Bucket();
    const { room, inner, storage } = await endedRoom(bucket);
    // The first chunk goes, the second fails: no index, not ready, a retry on the alarm.
    bucket.failAfter = 1;
    await inner.archiver.copyReplay();
    expect(ready(storage)).toBe(false);
    expect(bucket.objects.has(replayKeys.index("test-room"))).toBe(false);
    expect(storage.alarm).not.toBeNull();
    // Then only moderation.json fails: still no index, not ready.
    bucket.failAfter = bucket.puts + 2;
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(ready(storage)).toBe(false);
    expect(bucket.objects.has(replayKeys.moderation("test-room"))).toBe(false);
    expect(bucket.objects.has(replayKeys.index("test-room"))).toBe(false);
    // Then only the index fails (chunks + moderation.json + chat.json.gz succeed).
    bucket.failAfter = bucket.puts + 4;
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(ready(storage)).toBe(false);
    expect(bucket.objects.has(replayKeys.moderation("test-room"))).toBe(true);
    expect(bucket.objects.has(replayKeys.chat("test-room"))).toBe(true);
    expect(bucket.objects.has(replayKeys.index("test-room"))).toBe(false);
    bucket.failAfter = null;
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(ready(storage)).toBe(true);
    expect(bucket.objects.has(replayKeys.index("test-room"))).toBe(true);
    expect((storage.data.get("game") as { replayReady: boolean }).replayReady).toBe(true);
  });

  it("copies moderator data (raw, rawByInput, blocked, rateLimited) to moderation.json without leaking it to chunks", async () => {
    vi.setSystemTime(Date.UTC(2026, 9, 19, 14));
    const storage = new FakeStorage();
    const bucket = new FakeR2Bucket();
    const room = asRoom(storage, CHEATS);
    (room as unknown as Copying).env.REPLAYS = bucket;
    await room.setup(seats(3), tokensFor(3), { p0: "mush" });
    const [c0, c1] = [connect(room, "tok0"), connect(room, "tok1")];
    // Filtered chat message (`raw` keyed by ChatMessage.id).
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "what the zorblaxt" });
    const filteredMsg = lastView(c0).chat.at(-1)!;
    expect(filteredMsg.text).toBe("what the ********");
    // Filtered non-message input (`rawByInput` keyed by input seq).
    const threadSeq = (storage.data.get("game") as { inputs: number }).inputs;
    await send(room, c0, { type: "createThread", name: "see http://example.com" });
    // Blocked messages in order (also consumes 1 chat rate-limit token on p1).
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "   " });
    await send(room, c1, { type: "chat", channel: CHAT_CHANNELS[0], text: "x".repeat(301) });
    // 6 more messages on p1 (7 total within 10s against the 5-message limit -> 2 rejected).
    for (let i = 0; i < 6; i++) await send(room, c1, { type: "chat", channel: CHAT_CHANNELS[0], text: `msg ${i}` });

    const inner = room as unknown as Copying;
    inner.game.phase = "ended";
    inner.game.winner = "humans";
    inner.game.ending = "sol";
    await inner.persist();
    await inner.archiver.copyReplay();

    const chunkEntries = await bucket.json<ChunkEntry[]>(replayKeys.chunk("test-room", 0));
    const fullAfter = rebuildHistory(chunkEntries.map((e) => e.history)).at(-1)!.view;
    const replayChatId = fullAfter.chat.find((m) => m.text === "what the ********")!.id;
    expect(JSON.stringify(chunkEntries)).not.toContain("what the zorblaxt");
    expect(JSON.stringify(chunkEntries)).not.toContain("http://example.com");
    const replayChat = await bucket.json<ChatMessage[]>(replayKeys.chat("test-room"));
    expect(replayChat.some((m) => m.text === "what the ********")).toBe(true);
    expect(JSON.stringify(replayChat)).not.toContain("what the zorblaxt");

    const mod = await bucket.json<ReplayModeration>(replayKeys.moderation("test-room"));
    expect(mod).toMatchObject({
      v: HISTORY_VERSION,
      roomId: "test-room",
      raw: { [replayChatId]: "what the zorblaxt" },
      rawByInput: { [threadSeq]: "see http://example.com" },
      rateLimited: [{ seat: "p1", accountId: null, count: 2 }],
    });
    expect(mod.blocked).toEqual([
      expect.objectContaining({ by: "p0", type: "chat", raw: "   ", reason: "empty_message" }),
      expect.objectContaining({ by: "p1", type: "chat", raw: "x".repeat(301), reason: "message_too_long" }),
    ]);
  });

  it("finishes the copy in a room revived after one failed partway, and keeps the room's record", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const bucket = new FakeR2Bucket();
    const { inner, storage } = await endedRoom(bucket);
    bucket.failAfter = 1;
    await inner.archiver.copyReplay();
    expect(ready(storage)).toBe(false);
    bucket.failAfter = null;
    const revived = asRoom(storage, CHEATS);
    (revived as unknown as Copying).env.REPLAYS = bucket;
    await revived.onStart();
    vi.setSystemTime(storage.alarm!);
    await revived.onAlarm();
    expect(ready(storage)).toBe(true);
    expect(bucket.objects.has(replayKeys.index("test-room"))).toBe(true);
    expect((await storage.list({ prefix: "input:" })).size).toBeGreaterThan(0);
    expect(storage.data.has("setup")).toBe(true);
  });

  it("merges stored sealed chat pages with the state tail into chat.json.gz without duplicates (#606)", async () => {
    const { inner, storage, bucket } = await endedRoom();
    const sealedMsg: ChatMessage = { id: 0, seq: 0, cycle: 1, at: 1, channel: "botany", from: "p0", isBot: false, text: "older sealed" };
    const dup = inner.game.chat.find((m) => m.text === "hello")!;
    await storage.put("chat:botany:0", [sealedMsg]);
    await storage.put("chat:global:0", [dup]);
    await inner.archiver.copyReplay();
    const chat = await bucket.json<ChatMessage[]>(replayKeys.chat("test-room"));
    expect(chat.map((m) => m.id)).toEqual([...chat.map((m) => m.id)].sort((a, b) => a - b));
    expect(chat.filter((m) => m.id === dup.id)).toHaveLength(1);
    expect(chat.find((m) => m.id === sealedMsg.id)?.text).toBe("older sealed");
  });

  it("skips the copy for a single-player game played without an account", async () => {
    for (const accountId of [undefined, "acc-1"]) {
      const storage = new FakeStorage();
      const bucket = new FakeR2Bucket();
      const room = new GameRoom({ storage } as never, { RULES_VERSION: "test", REPLAYS: bucket } as never);
      const token = await room.setupSinglePlayer("Solo", "chun", "en", accountId);
      const c = connect(room, token);
      await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "hi" });
      const inner = room as unknown as Copying;
      inner.game.phase = "ended";
      inner.game.winner = "mush";
      inner.game.ending = "humans_dead";
      await inner.archiver.copyReplay();
      expect(ready(storage)).toBe(true);
      expect(bucket.puts > 0).toBe(accountId !== undefined);
      // Single-player cycles end by End cycle, not a clock: the replay shows no countdown.
      if (accountId !== undefined) expect((await bucket.json<ReplayIndex>(replayKeys.index("test-room"))).realTime).toBe(false);
    }
  });
});

describe("GameRoom chat read state (#400)", () => {
  // Feature channel with the same crew-wide access as global, starting empty (global starts with the opening hunterWave).
  const global = CHAT_CHANNELS[1]!;
  const reads = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "chatRead");
  const say = (room: Room, c: Conn, channel: ChannelId, text = "hi") => send(room, c, { type: "chat", channel, text });

  it("sends a connecting seat its counts after the view, as loaded on a restart and clamped to the channel", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    expect(a.messages<GameServerMessage>().map((m) => m.type)).toEqual(["build", "view", "chatRead", "logUnread", "notes"]);
    expect(reads(a)).toEqual([{ type: "chatRead", read: {} }]);
    await say(room, a, global);
    await storage.put("chatRead:p0", { [global]: 5 });
    const revived = asRoom(storage);
    await revived.onStart();
    expect(reads(connect(revived, "tok0"))).toEqual([{ type: "chatRead", read: { [global]: 1 } }]);
  });

  it("saves an update and sends it to the seat's other connections only, never answering the sender", async () => {
    const { room, storage } = await newRoom();
    const [a, a2, b] = [connect(room, "tok0", "a"), connect(room, "tok0", "a2"), connect(room, "tok1", "b")];
    for (let i = 0; i < 3; i++) await say(room, b, global);
    const [sentA, sentB] = [a.sent.length, reads(b).length];
    await send(room, a, { type: "chatRead", read: { [global]: 2 } });
    expect(storage.data.get("chatRead:p0")).toEqual({ [global]: 2 });
    expect(reads(a2).at(-1)).toEqual({ type: "chatRead", read: { [global]: 2 } });
    expect(a.sent.length).toBe(sentA);
    // No other seat ever hears of it.
    expect(reads(b)).toHaveLength(sentB);
    expect(JSON.stringify(b.sent)).not.toContain(`"chatRead","read":{"${global}":2}`);
  });

  it("answers an unreadable channel, an over-count and a rate-limited update alike: nothing sent, nothing stored", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), {}, { p0: "human", p1: "mush" });
    const [a, b] = [connect(room, "tok0"), connect(room, "tok1")];
    await say(room, b, global);
    await say(room, b, MUSH_CHANNEL);
    await send(room, a, { type: "chatRead", read: { [global]: 1 } });
    const [stored, sent] = [storage.data.get("chatRead:p0"), a.sent.length];
    await send(room, a, { type: "chatRead", read: { [MUSH_CHANNEL]: 1 } });
    await send(room, a, { type: "chatRead", read: { [global]: 99 } });
    expect(storage.data.get("chatRead:p0")).toEqual(stored);
    // Twelve read updates per 10 s, chat's and the room log's together: this one is the thirteenth, and would have
    // raised the count.
    await say(room, b, global);
    // Spread out, so the per-second limit on every message doesn't step in first.
    vi.useFakeTimers({ toFake: ["Date"] });
    const later = async (msg: Parameters<typeof send>[2]) => {
      vi.setSystemTime(Date.now() + 200);
      await send(room, a, msg);
    };
    for (let i = 0; i < 8; i++) await later({ type: "logRead", read: {} });
    await later({ type: "chatRead", read: {} });
    await later({ type: "chatRead", read: { [global]: 2 } });
    vi.useRealTimers();
    expect(storage.data.get("chatRead:p0")).toEqual(stored);
    expect(a.messages<GameServerMessage>().slice(sent).some((m) => m.type !== "view" && m.type !== "viewDiff")).toBe(false);
  });

  it("posting reads only the poster's own message: the count moves past it only when nothing older is unread (#513)", async () => {
    const { room, storage } = await newRoom();
    const [a, b] = [connect(room, "tok0"), connect(room, "tok1")];
    await say(room, b, global);
    // Message 0 is unread for p0: posting leaves the count alone, so message 0 stays unread.
    await say(room, a, global);
    expect(storage.data.has("chatRead:p0")).toBe(false);
    await send(room, a, { type: "chatRead", read: { [global]: 2 } });
    await say(room, b, global);
    await send(room, a, { type: "chatRead", read: { [global]: 3 } });
    // Everything before it read: the count moves past the new message, on every connection the seat has.
    await say(room, a, global);
    expect(storage.data.get("chatRead:p0")).toEqual({ [global]: 4 });
    expect(reads(a).at(-1)).toEqual({ type: "chatRead", read: { [global]: 4 } });
    // p1's first post was the channel's first message, so it read it; its second came after p0's unread one.
    expect(storage.data.get("chatRead:p1")).toEqual({ [global]: 1 });
  });

  it("keeps nothing for a bot seat", async () => {
    const { room, storage } = await newRoom();
    gameOf(room).players[1]!.isBot = true;
    const b = connect(room, "tok1");
    await say(room, b, global);
    await send(room, b, { type: "chatRead", read: { [global]: 1 } });
    expect(storage.data.has("chatRead:p1")).toBe(false);
    expect(reads(b)).toEqual([]);
  });

  it("follows the mind through a Transfer, sent filtered by the new body; the victim gets none of it", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), {}, { p0: "mush", p1: "human" });
    const game = gameOf(room);
    const [mush, victim] = [game.players[0]!, game.players[1]!];
    mush.mushSkills.push("transfert");
    mush.room = victim.room = "LABORATORY";
    for (const o of game.players.slice(2)) o.room = "REFECTORY";
    victim.modifiers = []; // Chun's Immunity stops a Transfer
    game.contamination[victim.id] = 1;
    const mushConn = connect(room, "tok0");
    await send(room, mushConn, { type: "createChannel", name: "crew" });
    const crew = lastView(mushConn).privateChannels[0]!.id;
    await say(room, mushConn, crew);
    await say(room, mushConn, global);
    expect(storage.data.get("chatRead:p0")).toEqual({ [crew]: 1, [global]: 1 });
    await send(room, mushConn, { type: "action", action: { type: "body_transfer", target: victim.id } });
    const [again, victimConn] = [connect(room, "tok0", "again"), connect(room, "tok1", "victim")];
    // The crew channel stayed with the old body; the count is kept, but not sent.
    expect(reads(again)).toEqual([{ type: "chatRead", read: { [global]: 1 } }]);
    expect(reads(victimConn)).toEqual([{ type: "chatRead", read: {} }]);
    expect(storage.data.get("chatRead:p0")).toEqual({ [crew]: 1, [global]: 1 });
  });

  it("Leave ship deletes the seat's counts", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    const a = connect(room, "tok0");
    await say(room, a, global);
    expect(storage.data.has("chatRead:p0")).toBe(true);
    await send(room, a, { type: "leaveShip" });
    expect(storage.data.has("chatRead:p0")).toBe(false);
  });

  it("drops a deleted private channel's count with the next write", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, { type: "createChannel", name: "crew" });
    const crew = lastView(a).privateChannels[0]!.id;
    await say(room, a, crew);
    await send(room, a, { type: "leaveChannel", channel: crew });
    expect(storage.data.get("chatRead:p0")).toEqual({ [crew]: 1 });
    await say(room, a, global);
    expect(storage.data.get("chatRead:p0")).toEqual({ [global]: 1 });
  });
});

describe("GameRoom room log read state (#513)", () => {
  const unreads = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "logUnread");

  it("starts a seat with empty counts and persists raised counts across a restart", async () => {
    const { room, storage } = await newRoom();
    const game = gameOf(room);
    const p0 = game.players[0]!;
    game.logSeq = { ...game.logSeq, ship: 4, [p0.room]: 6 };
    p0.privateLogSeq = 2;
    const a = connect(room, "tok0");
    expect(unreads(a)).toEqual([{ type: "logUnread", read: {} }]);
    await send(room, a, { type: "logRead", read: { [`r:${p0.room}`]: 3, ship: 2 } });
    expect(storage.data.get("logRead:p0")).toEqual({ body: "p0", read: { [`r:${p0.room}`]: 3, ship: 2 } });
    const revived = asRoom(storage);
    await revived.onStart();
    gameOf(revived).logSeq = { ...gameOf(revived).logSeq, ship: 4, [p0.room]: 6 };
    expect(unreads(connect(revived, "tok0"))).toEqual([{ type: "logUnread", read: { [`r:${p0.room}`]: 3, ship: 2 } }]);
  });

  it("raises readable scopes clamped, ignores other rooms, and sends to other connections of the same seat only", async () => {
    const { room, storage } = await newRoom();
    const game = gameOf(room);
    const p0 = game.players[0]!;
    p0.room = "BRIDGE";
    game.logSeq = { ...game.logSeq, ship: 5, BRIDGE: 4, LABORATORY: 10 };
    p0.privateLogSeq = 2;
    const [a, a2, b] = [connect(room, "tok0", "a"), connect(room, "tok0", "a2"), connect(room, "tok1", "b")];
    const [sentA, sentB] = [a.sent.length, b.sent.length];
    await send(room, a, { type: "logRead", read: { "r:BRIDGE": 2, "r:LABORATORY": 999 } });
    expect(unreads(a2).at(-1)).toEqual({ type: "logUnread", read: { "r:BRIDGE": 2 } });
    expect(storage.data.get("logRead:p0")).toEqual({ body: "p0", read: { "r:BRIDGE": 2 } });
    await send(room, a, { type: "logRead", read: { "r:BRIDGE": 999, ship: 999, private: 999 } });
    expect(unreads(a2).at(-1)).toEqual({ type: "logUnread", read: { "r:BRIDGE": 4, ship: 5, private: 2 } });
    // Not lowered, and no news is not sent.
    const before = a2.sent.length;
    await send(room, a, { type: "logRead", read: { "r:BRIDGE": 1, ship: 5 } });
    expect(a2.sent.length).toBe(before);
    expect(a.sent.length).toBe(sentA);
    expect(b.sent.length).toBe(sentB);
  });

  it("starts over empty when the seat's body changed (a Transfer)", async () => {
    const { room, storage } = await newRoom();
    await storage.put("logRead:p0", { body: "p1", read: { "r:BRIDGE": 5 } });
    const revived = asRoom(storage);
    await revived.onStart();
    expect(unreads(connect(revived, "tok0"))).toEqual([{ type: "logUnread", read: {} }]);
  });

  it("keeps nothing for a bot seat", async () => {
    const { room, storage } = await newRoom();
    gameOf(room).players[1]!.isBot = true;
    const b = connect(room, "tok1");
    await send(room, b, { type: "logRead", read: { ship: 1 } });
    expect(unreads(b)).toEqual([]);
    expect(storage.data.has("logRead:p1")).toBe(false);
  });

  it("Leave ship deletes the seat's state", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    gameOf(room).logSeq = { ship: 1 };
    const a = connect(room, "tok0");
    await send(room, a, { type: "logRead", read: { ship: 1 } });
    expect(storage.data.has("logRead:p0")).toBe(true);
    await send(room, a, { type: "leaveShip" });
    expect(storage.data.has("logRead:p0")).toBe(false);
  });
});

describe("GameRoom private notes (#503)", () => {
  const notesOf = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "notes");
  const errors = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "error");

  it("sends a connecting seat its notes after the view, as loaded on a restart", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    expect(a.messages<GameServerMessage>().map((m) => m.type)).toEqual(["build", "view", "chatRead", "logUnread", "notes"]);
    expect(notesOf(a)).toEqual([{ type: "notes", notes: [] }]);
    await send(room, a, { type: "note", tab: 0, text: "Kuan Ti is Mush" });
    expect(storage.data.get("notes:p0")).toEqual([{ text: "Kuan Ti is Mush" }]);
    const revived = asRoom(storage);
    await revived.onStart();
    expect(notesOf(connect(revived, "tok0"))).toEqual([{ type: "notes", notes: [{ text: "Kuan Ti is Mush" }] }]);
  });

  it("sends a write to the seat's other connections only, never answering the sender", async () => {
    const { room } = await newRoom();
    const [a, a2, b] = [connect(room, "tok0", "a"), connect(room, "tok0", "a2"), connect(room, "tok1", "b")];
    const sentA = a.sent.length;
    await send(room, a, { type: "note", tab: 0, text: "secret" });
    await send(room, a, { type: "note", tab: 1, text: "two" });
    expect(notesOf(a2).at(-1)).toEqual({ type: "notes", notes: [{ text: "secret" }, { text: "two" }] });
    expect(a.sent.length).toBe(sentA);
    expect(notesOf(b)).toEqual([{ type: "notes", notes: [] }]);
    expect(JSON.stringify(b.sent)).not.toContain("secret");
    // Not in the game state, so never in a view or the record.
    expect(JSON.stringify(gameOf(room))).not.toContain("secret");
  });

  it("refuses a gap or a 17th tab, storing nothing", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, { type: "note", tab: 1, text: "gap" });
    expect(errors(a).at(-1)).toEqual({ type: "error", message: "note_refused" });
    expect(storage.data.has("notes:p0")).toBe(false);
    await storage.put("notes:p0", Array.from({ length: 16 }, () => ({ text: "" })));
    const revived = asRoom(storage);
    await revived.onStart();
    const again = connect(revived, "tok0");
    await send(revived, again, { type: "note", tab: 15, text: "last" });
    expect(errors(again)).toEqual([]);
    expect(storage.data.get("notes:p0")).toHaveLength(16);
  });

  it("stores a tab's icon and deletes a tab, telling the seat's other connections", async () => {
    const { room, storage } = await newRoom();
    const [a, a2] = [connect(room, "tok0", "a"), connect(room, "tok0", "a2")];
    await send(room, a, { type: "note", tab: 0, text: "one", icon: "fire" });
    await send(room, a, { type: "note", tab: 1, text: "two" });
    expect(storage.data.get("notes:p0")).toEqual([{ text: "one", icon: "fire" }, { text: "two" }]);
    await send(room, a, { type: "noteDelete", tab: 0 });
    expect(storage.data.get("notes:p0")).toEqual([{ text: "two" }]);
    expect(notesOf(a2).at(-1)).toEqual({ type: "notes", notes: [{ text: "two" }] });
    await send(room, a, { type: "noteDelete", tab: 1 });
    expect(errors(a).at(-1)).toEqual({ type: "error", message: "note_refused" });
    expect(storage.data.get("notes:p0")).toEqual([{ text: "two" }]);
  });

  it("keeps nothing for a bot seat", async () => {
    const { room, storage } = await newRoom();
    gameOf(room).players[1]!.isBot = true;
    const b = connect(room, "tok1");
    await send(room, b, { type: "note", tab: 0, text: "x" });
    expect(storage.data.has("notes:p1")).toBe(false);
    expect(notesOf(b)).toEqual([]);
  });

  it("follows the mind through a Transfer; the victim gets none of it", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), {}, { p0: "mush", p1: "human" });
    const game = gameOf(room);
    const [mush, victim] = [game.players[0]!, game.players[1]!];
    mush.mushSkills.push("transfert");
    mush.room = victim.room = "LABORATORY";
    for (const o of game.players.slice(2)) o.room = "REFECTORY";
    victim.modifiers = []; // Chun's Immunity stops a Transfer
    game.contamination[victim.id] = 1;
    const [mushConn, victimConn] = [connect(room, "tok0"), connect(room, "tok1")];
    await send(room, mushConn, { type: "note", tab: 0, text: "plan" });
    await send(room, victimConn, { type: "note", tab: 0, text: "victim's" });
    await send(room, mushConn, { type: "action", action: { type: "body_transfer", target: victim.id } });
    const [again, victimAgain] = [connect(room, "tok0", "again"), connect(room, "tok1", "victim")];
    expect(notesOf(again)).toEqual([{ type: "notes", notes: [{ text: "plan" }] }]);
    expect(notesOf(victimAgain)).toEqual([{ type: "notes", notes: [{ text: "victim's" }] }]);
    expect(storage.data.get("notes:p0")).toEqual([{ text: "plan" }]);
  });

  it("Leave ship deletes the seat's notes", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    const a = connect(room, "tok0");
    await send(room, a, { type: "note", tab: 0, text: "x" });
    expect(storage.data.has("notes:p0")).toBe(true);
    await send(room, a, { type: "leaveShip" });
    expect(storage.data.has("notes:p0")).toBe(false);
  });
});

describe("GameRoom note acks (#591)", () => {
  const notesOf = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "notes");
  const acksOf = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "ack");
  type Inner = { sidecars: { notes: Map<string, unknown>; noteQueues: Map<string, unknown> }; dedup: { ackedIds: Record<string, unknown> } };
  const inner = (room: unknown) => room as Inner;

  it("saves pipelined new tabs in order while the first save is slow, acking each on the sender only", async () => {
    const { room, storage } = await newRoom();
    const [a, a2, b] = [connect(room, "tok0", "a"), connect(room, "tok0", "a2"), connect(room, "tok1", "b")];
    const put = storage.put.bind(storage);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let first = true;
    vi.spyOn(storage, "put").mockImplementation(async (k: string | Record<string, unknown>, v?: unknown) => {
      if (k === "notes:p0" && first) {
        first = false;
        await gate;
      }
      return put(k, v);
    });
    const one = send(room, a, { type: "note", tab: 0, text: "zero", reqId: "n-0" });
    const two = send(room, a, { type: "note", tab: 1, text: "one", reqId: "n-1" });
    await Promise.resolve();
    // Nothing shows before it is saved.
    expect(inner(room).sidecars.notes.has("p0")).toBe(false);
    expect(notesOf(a2)).toHaveLength(1);
    release();
    await Promise.all([one, two]);
    expect(storage.data.get("notes:p0")).toEqual([{ text: "zero" }, { text: "one" }]);
    expect(acksOf(a)).toEqual([
      { type: "ack", id: "n-0" },
      { type: "ack", id: "n-1" },
    ]);
    expect(notesOf(a2).at(-1)).toEqual({ type: "notes", notes: [{ text: "zero" }, { text: "one" }] });
    expect(acksOf(a2)).toEqual([]);
    expect(JSON.stringify(b.sent)).not.toContain("n-0");
    expect(inner(room).sidecars.noteQueues.size).toBe(0);
  });

  it("changes nothing when the save fails", async () => {
    const { room, storage } = await newRoom();
    const [a, a2] = [connect(room, "tok0", "a"), connect(room, "tok0", "a2")];
    await send(room, a, { type: "note", tab: 0, text: "kept", reqId: "n-ok" });
    const put = vi.spyOn(storage, "put").mockRejectedValueOnce(new Error("disk"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const before = notesOf(a2).length;
    await send(room, a, { type: "note", tab: 0, text: "lost", reqId: "n-fail" });
    expect(put).toHaveBeenCalled();
    expect(acksOf(a).at(-1)).toEqual({ type: "ack", id: "n-fail", error: "server_error" });
    expect(inner(room).sidecars.notes.get("p0")).toEqual([{ text: "kept" }]);
    expect(storage.data.get("notes:p0")).toEqual([{ text: "kept" }]);
    expect(notesOf(a2)).toHaveLength(before);
    // The next write goes through.
    await send(room, a, { type: "note", tab: 0, text: "again", reqId: "n-again" });
    expect(storage.data.get("notes:p0")).toEqual([{ text: "again" }]);
  });

  it("never remembers a note's reqId: a resend applies again, last write wins", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, { type: "note", tab: 0, text: "x", reqId: "n-same" });
    expect(JSON.stringify(inner(room).dedup.ackedIds)).not.toContain("n-same");
    expect(JSON.stringify(storage.data.get("game"))).not.toContain("n-same");
    await send(room, a, { type: "note", tab: 0, text: "x", reqId: "n-same" });
    expect(acksOf(a)).toEqual([
      { type: "ack", id: "n-same" },
      { type: "ack", id: "n-same" },
    ]);
  });

  it("drops a write still queued when the seat leaves", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    const a = connect(room, "tok0");
    const put = storage.put.bind(storage);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.spyOn(storage, "put").mockImplementation(async (k: string | Record<string, unknown>, v?: unknown) => {
      if (k === "notes:p0") await gate;
      return put(k, v);
    });
    const one = send(room, a, { type: "note", tab: 0, text: "first" });
    const two = send(room, a, { type: "note", tab: 1, text: "second" });
    await Promise.resolve();
    const leaving = send(room, a, { type: "leaveShip" });
    release();
    await Promise.all([one, two, leaving]);
    expect(inner(room).sidecars.notes.has("p0")).toBe(false);
    // The first put was issued before the delete (the real storage orders them; this fake's gate can't), but the
    // second, still queued, never is.
    expect(JSON.stringify(storage.data.get("notes:p0") ?? null)).not.toContain("second");
  });
});

describe("GameRoom storage reclamation (#339)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14) });
    return () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
  });

  async function launchedShip(opts: { db?: ReturnType<typeof migratedDatabase> | null; bucket?: FakeR2Bucket | null } = {}) {
    const db = opts.db === undefined ? migratedDatabase() : opts.db;
    const bucket = opts.bucket === undefined ? new FakeR2Bucket() : opts.bucket;
    const storage = new FakeStorage();
    const room = new GameRoom(
      { storage } as never,
      { RULES_VERSION: "test", ALLOW_CHEATS: "true", ...(db && { DB: db }), ...(bucket && { REPLAYS: bucket }) } as never,
    );
    const store = db ? new AccountStore(db) : null;
    const tokens: string[] = [];
    for (const [name, character] of [["Ann", "chao"], ["Bob", "chun"], ["Cy", "frieda"]] as const) {
      let account: { accountId: string; sessionKey: string } | undefined;
      if (store) {
        const created = await store.createAccount(name, "dev", name, Date.now());
        if (!created.ok) throw new Error(created.reason);
        await store.boardShip(created.account.id, "test-room", Date.now());
        account = { accountId: created.account.id, sessionKey: `session-${name}` };
      }
      const joined = await room.join(name, character, STANDARD_SETUP, account, "en");
      if (!joined.ok) throw new Error(joined.error);
      tokens.push(joined.token);
    }
    return { room, storage, db, bucket, tokens };
  }

  async function endViaKube(room: GameRoom, conn: ReturnType<typeof connect>) {
    await send(room, conn, { type: "cheatRoom" });
    await send(room, conn, { type: "kube", op: "returnToSol" });
  }

  it("copies no account name to the public files, even from entries recorded before #968", async () => {
    const { room, storage, bucket, tokens } = await launchedShip();
    // As an older build recorded the first join: its views held the name.
    const first = storage.data.get("input:000000000") as RecordedInput;
    const views = JSON.stringify(first.history).replaceAll('"name":""', '"name":"Ann"');
    expect(views).toContain('"name":"Ann"');
    storage.data.set("input:000000000", { ...first, history: JSON.parse(views) });
    await endViaKube(room, connect(room, tokens[0]!));
    const publicKeys = [...bucket!.objects.keys()].filter((key) => !key.endsWith("moderation.json"));
    expect(publicKeys.some((key) => key.includes("chunk-"))).toBe(true);
    for (const key of publicKeys) {
      const raw = new Response((await bucket!.get(key))!.body);
      const text = key.endsWith(".gz") ? await new Response(raw.body!.pipeThrough(new DecompressionStream("gzip"))).text() : await raw.text();
      // As a field or a change to one: the config's list of NPC names has a "Bob" too.
      expect(text).not.toMatch(/"(name|v)":"(Ann|Bob|Cy)"/);
    }
  });

  it("waits until both listed and replayReady are true, then waits 48 hours before deleting", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // Case 1: listed is false (no D1), replayReady is true -> no reclaimAt scheduled, nothing deleted even after 48h.
    const noDb = await launchedShip({ db: null });
    const c1 = connect(noDb.room, noDb.tokens[0]!);
    await endViaKube(noDb.room, c1);
    expect((noDb.storage.data.get("game") as { listed: boolean; replayReady: boolean; reclaimAt?: number })).toMatchObject({
      listed: false,
      replayReady: true,
    });
    expect((noDb.storage.data.get("game") as { reclaimAt?: number }).reclaimAt).toBeUndefined();
    vi.advanceTimersByTime(RECLAIM_DELAY_MS + 1000);
    const innerNoDb = noDb.room as unknown as { archiver: { reclaim: { dueAt: number | null }; reclaimStorage(): Promise<void> } };
    innerNoDb.archiver.reclaim.dueAt = Date.now() - 1;
    await innerNoDb.archiver.reclaimStorage();
    expect(innerNoDb.archiver.reclaim.dueAt).toBeNull();
    expect(noDb.storage.data.size).toBeGreaterThan(0);

    // Case 2: listed is true, replayReady is false (no R2) -> no reclaimAt scheduled, nothing deleted even after 48h.
    const noBucket = await launchedShip({ bucket: null });
    const c2 = connect(noBucket.room, noBucket.tokens[0]!);
    await endViaKube(noBucket.room, c2);
    expect((noBucket.storage.data.get("game") as { listed: boolean; replayReady: boolean; reclaimAt?: number })).toMatchObject({
      listed: true,
      replayReady: false,
    });
    expect((noBucket.storage.data.get("game") as { reclaimAt?: number }).reclaimAt).toBeUndefined();
    vi.advanceTimersByTime(RECLAIM_DELAY_MS + 1000);
    await (noBucket.room as unknown as { archiver: { reclaimStorage(): Promise<void> } }).archiver.reclaimStorage();
    expect(noBucket.storage.data.size).toBeGreaterThan(0);

    // Once the missing replay copy succeeds on retry, reclaimAt is set 48 hours out from then.
    const bucket = new FakeR2Bucket();
    (noBucket.room as unknown as { env: Record<string, unknown> }).env.REPLAYS = bucket;
    vi.setSystemTime(noBucket.storage.alarm!);
    await noBucket.room.onAlarm();
    const expectedReclaim = Date.now() + RECLAIM_DELAY_MS;
    expect((noBucket.storage.data.get("game") as { listed: boolean; replayReady: boolean; reclaimAt?: number })).toMatchObject({
      listed: true,
      replayReady: true,
      reclaimAt: expectedReclaim,
    });
    expect(noBucket.storage.alarm).toBe(expectedReclaim);

    // Not deleted one ms before the 48-hour mark.
    vi.setSystemTime(expectedReclaim - 1);
    await noBucket.room.onAlarm();
    expect(noBucket.storage.data.size).toBeGreaterThan(0);
  });

  it("reclaims all room storage after 48 hours across restart, keeping D1 summary and R2 replay working", async () => {
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "what the zorblaxt" });
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "   " });
    await endViaKube(room, c0);

    const expectedReclaim = Date.now() + RECLAIM_DELAY_MS;
    expect(storage.alarm).toBe(expectedReclaim);
    expect(storage.data.size).toBeGreaterThan(2);

    // Evicted and revived before the 48-hour alarm fires.
    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await revived.onStart();
    expect(storage.alarm).toBe(expectedReclaim);
    const liveConn = connect(revived, tokens[1]!);
    expect(liveConn.closed).toBeNull();

    // At 48 hours, everything in room storage is deleted and open sockets are closed.
    vi.setSystemTime(expectedReclaim);
    await revived.onAlarm();
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    expect(storage.alarm).toBeNull();
    expect(liveConn.closed?.code).toBe(4001);

    // New connections, joins, and resume see a retired/empty room; D1 and R2 still hold the game and replay.
    expect(connect(revived, tokens[0]!).closed?.code).toBe(4001);
    expect(await revived.join("Late", "janice")).toEqual({ ok: false, error: "ship_closed" });
    expect(await revived.resume("any", "s")).toEqual({ ok: false });
    expect(revived.seatAccounts()).toEqual([]);
    // Evicted again: the tombstone keeps it retired.
    const reloaded = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    await reloaded.onStart();
    expect(await reloaded.join("Later", "janice")).toEqual({ ok: false, error: "ship_closed" });
    expect(storage.alarm).toBeNull();
    expect((await new GameStore(db!).listFinished()).games).toHaveLength(1);
    expect(bucket!.objects.has(replayKeys.index("test-room"))).toBe(true);
    expect(bucket!.objects.has(replayKeys.chunk("test-room", 0))).toBe(true);
    const mod = await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"));
    expect(Object.values(mod.raw)).toEqual(["what the zorblaxt"]);
    expect(mod.blocked).toHaveLength(1);
  });

  it("writes just chat.json.gz before reclaiming when it is missing (a copy from before #606)", async () => {
    const { room, storage, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;
    bucket!.objects.delete(replayKeys.chat("test-room"));
    const puts = bucket!.puts;
    vi.setSystemTime(reclaimAt);
    await room.onAlarm();
    expect(bucket!.objects.has(replayKeys.chat("test-room"))).toBe(true);
    expect(bucket!.puts, "only the chat file is written").toBe(puts + 1);
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
  });

  it("refuses to delete and retries with backoff if R2 verification or deleteAll fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { room, storage, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // Missing moderation.json (or chunk / index), with its one re-copy already spent: keeps storage and reschedules
    // with backoff.
    (room as unknown as { archiver: { missingRecopied: boolean } }).archiver.missingRecopied = true;
    const savedMod = bucket!.objects.get(replayKeys.moderation("test-room"))!;
    bucket!.objects.delete(replayKeys.moderation("test-room"));
    vi.setSystemTime(reclaimAt);
    await room.onAlarm();
    expect(storage.data.size).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalled();
    expect(storage.alarm).toBe(reclaimAt + 60_000);

    // Missing chunk: still refuses and doubles backoff.
    bucket!.objects.set(replayKeys.moderation("test-room"), savedMod);
    const savedChunk = bucket!.objects.get(replayKeys.chunk("test-room", 0))!;
    bucket!.objects.delete(replayKeys.chunk("test-room", 0));
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(storage.data.size).toBeGreaterThan(0);
    expect(storage.alarm).toBe(reclaimAt + 60_000 + 120_000);

    // Restored in R2, but endShip fails once while aboard still has a seat: keeps storage and retries.
    bucket!.objects.set(replayKeys.chunk("test-room", 0), savedChunk);
    const endShipSpy = vi.spyOn(AccountStore.prototype, "endShip").mockRejectedValueOnce(new Error("D1 is down"));
    (room as unknown as { aboard: Record<string, string> }).aboard = { p0: "acc-1" };
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(storage.data.size).toBeGreaterThan(0);
    expect(storage.alarm).toBe(reclaimAt + 60_000 + 120_000 + 240_000);
    endShipSpy.mockRestore();

    // Restored D1 + R2, but deleteAll fails once: keeps storage and retries.
    const deleteAllSpy = vi.spyOn(storage, "deleteAll").mockRejectedValueOnce(new Error("storage hiccup"));
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(storage.data.size).toBeGreaterThan(0);
    expect(storage.alarm).not.toBeNull();
    deleteAllSpy.mockRestore();

    // Next retry succeeds.
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    expect(storage.alarm).toBeNull();
  });

  it("reclaims an unrecorded single-player game (no account) after 48 hours without R2 objects", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage, CHEATS);
    const token = await room.setupSinglePlayer("Solo", "chun", "en");
    const c = connect(room, token);
    await endViaKube(room, c);
    expect((storage.data.get("game") as { listed: boolean; replayReady: boolean; reclaimAt?: number })).toMatchObject({
      listed: true,
      replayReady: true,
      reclaimAt: Date.now() + RECLAIM_DELAY_MS,
    });
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    expect(storage.alarm).toBeNull();
  });

  it("staffRetire ends a running multiplayer ship with no winner, no role reveal, freed accounts, and a replay (#353)", async () => {
    const db = migratedDatabase();
    const accounts = new AccountStore(db);
    const games = new GameStore(db);
    const ships = new ShipStore(db);
    const bucket = new FakeR2Bucket();
    const { room, storage } = await newRoom(3, new FakeStorage(), {
      RULES_VERSION: "test",
      DB: db as unknown as string,
      REPLAYS: bucket as unknown as string,
    });
    const a0 = await accounts.createAccount("Alpha", "dev", "alpha", 1);
    const a1 = await accounts.createAccount("Beta", "dev", "beta", 1);
    if (!a0.ok || !a1.ok) throw new Error("account failed");
    await accounts.boardShip(a0.account.id, "test-room", 1);
    await accounts.boardShip(a1.account.id, "test-room", 1);
    const inner = room as unknown as {
      accounts: Record<string, string>;
      aboard: Record<string, string>;
    };
    inner.accounts = { p0: a0.account.id, p1: a1.account.id };
    inner.aboard = { p0: a0.account.id, p1: a1.account.id };
    await ships.launched({ roomId: "test-room", language: "en", singlePlayer: false, seats: 3, launchedAt: 1 });

    // Connect a human seat (p1) so we can verify what they receive on retire.
    const p1Token = Object.entries(tokensFor(3)).find(([, id]) => id === "p1")![0];
    const c = connect(room, p1Token);
    const before = c.sent.length;

    expect(await room.staffRetire()).toBe("retired");
    // A second call returns not_found.
    expect(await room.staffRetire()).toBe("not_found");

    // Connected player receives neutral ended view with no roles/crew revealed.
    expect(c.sent.length).toBeGreaterThan(before);
    const view = lastView(c);
    expect(view).toMatchObject({ phase: "ended", winner: null, ending: "retired", crew: null });
    expect(JSON.stringify(view)).not.toContain('"role":"mush"');
    expect(c.closed).toBeNull();

    // Accounts are freed immediately and the running-ships row is removed.
    expect(await accounts.currentShip(a0.account.id)).toBeNull();
    expect(await accounts.currentShip(a1.account.id)).toBeNull();
    expect(await ships.roomIds()).toEqual([]);

    // Recorded in games with ending: "retired", winner: null, hidden from public list, visible in retired list.
    expect((await games.listFinished()).games).toEqual([]);
    const retiredList = await games.listRetired();
    expect(retiredList.games).toHaveLength(1);
    expect(retiredList.games[0]).toMatchObject({ id: "test-room", winner: null, ending: "retired" });

    // Replay is copied to R2.
    expect((storage.data.get("game") as { replayReady?: boolean }).replayReady).toBe(true);
    expect(bucket.objects.has(replayKeys.index("test-room"))).toBe(true);
    expect(bucket.objects.has(replayKeys.moderation("test-room"))).toBe(true);

    // Single-player rooms cannot be staff-retired.
    const spStorage = new FakeStorage();
    const spRoom = asRoom(spStorage, CHEATS);
    await spRoom.setupSinglePlayer("Solo", "chun", "en");
    expect(await spRoom.staffRetire()).toBe("not_found");
  });

  it("does not record dropQueues on restart of an ended room that had leftover queues", async () => {
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;
    const beforeInputs = (storage.data.get("game") as { inputs: number }).inputs;

    // Simulate a pre-fix ended room whose stored snapshot still had a leftover action bar.
    const stored = storage.data.get("game") as { game: GameState; inputs: number };
    stored.game.players[0]!.current = {
      action: { type: "move", to: "bridge" },
      adjustment: { ap: 0, mp: 0 },
      since: Date.now(),
      until: Date.now() + 2000,
    };

    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await revived.onStart();

    expect((storage.data.get("game") as { inputs: number }).inputs).toBe(beforeInputs);
    expect(storage.alarm).toBe(reclaimAt);
    vi.setSystemTime(reclaimAt);
    await revived.onAlarm();
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
  });

  it("re-copies a stale R2 replay once on input-count mismatch and reclaims cleanly", async () => {
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // Simulate a stuck pre-fix room: an extra `dropQueues` input was appended to DO storage after R2 was copied,
    // and the snapshot predates `copiedInputs`.
    const stored = storage.data.get("game") as { inputs: number; copiedInputs?: number; game: GameState; starts: SeatStarts | null };
    const seq = stored.inputs;
    const key = `input:${String(seq).padStart(9, "0")}`;
    const full = fullViewFor(stored.game, stored.starts);
    storage.data.set(key, {
      at: Date.now(),
      input: { type: "dropQueues" },
      history: { v: HISTORY_VERSION, base: full },
    });
    stored.inputs = seq + 1;
    delete stored.copiedInputs;

    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await revived.onStart();

    const putsBefore = bucket!.puts;
    vi.setSystemTime(reclaimAt);
    await revived.onAlarm();

    expect(bucket!.puts).toBeGreaterThan(putsBefore);
    const index = await bucket!.json<ReplayIndex>(replayKeys.index("test-room"));
    expect(index.chunks.reduce((n, c) => n + c.inputs, 0)).toBe(seq + 1);
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
  });

  it("caps recovery re-copy to once when DO storage is genuinely missing an input key (no R2 write loop)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // Unfixable mismatch: `stored.inputs` claims 1 more input than actually exists in DO storage.
    const stored = storage.data.get("game") as { inputs: number; copiedInputs?: number };
    stored.inputs += 1;
    delete stored.copiedInputs;

    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await revived.onStart();

    // First reclaim attempt re-copies once, logs one warning, and keeps storage.
    const putsBefore = bucket!.puts;
    vi.setSystemTime(reclaimAt);
    await revived.onAlarm();
    const putsAfterFirst = bucket!.puts;
    expect(putsAfterFirst).toBeGreaterThan(putsBefore);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(storage.data.size).toBeGreaterThan(1);

    // Next retry does NOT re-copy to R2 again.
    vi.setSystemTime(storage.alarm!);
    await revived.onAlarm();
    expect(bucket!.puts).toBe(putsAfterFirst);
    expect(storage.data.size).toBeGreaterThan(1);
  });

  it("re-copies a replay R2 no longer holds and reclaims cleanly", async () => {
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // R2 lost the copy (as when a renamed local dev bucket starts empty); the room's storage still has its history.
    bucket!.objects.clear();

    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await revived.onStart();

    vi.setSystemTime(reclaimAt);
    await revived.onAlarm();

    const stored = await bucket!.json<ReplayIndex>(replayKeys.index("test-room"));
    expect(stored.roomId).toBe("test-room");
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
  });

  it("re-copies a missing replay only once when R2 keeps losing it (no R2 write loop)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // A bucket that drops every index write: the re-copy can never fix it.
    bucket!.objects.clear();
    const put = bucket!.put.bind(bucket!);
    vi.spyOn(bucket!, "put").mockImplementation(async (key, ...rest) => {
      if (key === replayKeys.index("test-room")) return;
      return put(key, ...rest);
    });

    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await revived.onStart();

    vi.setSystemTime(reclaimAt);
    await revived.onAlarm();
    const putCalls = vi.mocked(bucket!.put).mock.calls.length;
    expect(putCalls).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(storage.data.size).toBeGreaterThan(1);

    // The flag survives a restart, and the next retry does not re-copy again.
    const again = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (again as unknown as { env: Record<string, unknown> }).env = { RULES_VERSION: "test", ALLOW_CHEATS: "true", DB: db!, REPLAYS: bucket! };
    await again.onStart();
    vi.setSystemTime(storage.alarm!);
    await again.onAlarm();
    expect(vi.mocked(bucket!.put).mock.calls.length).toBe(putCalls);
    expect(storage.data.size).toBeGreaterThan(1);
  });

  it("merges post-game blocked text and rate-limit counts into moderation.json on reclaim (#972)", async () => {
    const { room, storage, db, bucket, tokens } = await launchedShip();
    const [c0, c1] = [connect(room, tokens[0]!), connect(room, tokens[1]!)];
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "   " });
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // Snapshot the public replay files before post-game activity.
    const publicBefore = new Map(
      [...bucket!.objects.entries()].filter(([key]) => key !== replayKeys.moderation("test-room")),
    );
    const putsBefore = bucket!.puts;

    // After the game ended (and copyReplay ran), moderation blocks a post-game commentary and p1 hits the rate limit.
    const blockedCommentary = "line\n".repeat(14);
    await send(room, c0, { type: "postGame", commentary: blockedCommentary, upvotes: [] });
    // Resync limiter allows 3/10s, so 5 resyncs trigger 2 rejections.
    for (let i = 0; i < 5; i++) await send(room, c1, { type: "resync" });
    await room.onClose(c1 as never);

    // Evicted and revived before reclaim: post-game rate-limit counts must survive eviction too.
    const revived = asRoom(storage, { RULES_VERSION: "test", ALLOW_CHEATS: "true" });
    (revived as unknown as { env: Record<string, unknown> }).env = {
      RULES_VERSION: "test",
      ALLOW_CHEATS: "true",
      DB: db!,
      REPLAYS: bucket!,
    };
    await revived.onStart();

    vi.setSystemTime(reclaimAt);
    await revived.onAlarm();

    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    expect(bucket!.puts, "only moderation.json is rewritten").toBe(putsBefore + 1);
    const publicAfter = new Map(
      [...bucket!.objects.entries()].filter(([key]) => key !== replayKeys.moderation("test-room")),
    );
    expect(publicAfter).toEqual(publicBefore);

    const mod = await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"));
    expect(mod.blocked).toEqual([
      expect.objectContaining({ by: "p0", type: "chat", raw: "   ", reason: "empty_message" }),
      expect.objectContaining({ by: "p0", type: "postGame", raw: blockedCommentary, reason: "too_many_lines" }),
    ]);
    expect(mod.rateLimited).toEqual([expect.objectContaining({ seat: "p1", count: 2 })]);
    expect(mod.rateLimited[0]!.accountId).not.toBeNull();
  });

  it("preserves staff removals in moderation.json when merging post-game blocked text on reclaim (#972, #969)", async () => {
    const { room, storage, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "what the zorblaxt" });
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "   " });
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    // Simulate staff (#969) removing text from moderation.json in R2 (redacting raw and dropping a blocked entry).
    const existing = await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"));
    const chatId = Number(Object.keys(existing.raw)[0]!);
    const redacted: ReplayModeration = {
      ...existing,
      raw: { [chatId]: "[removed]" },
      blocked: [],
    };
    await bucket!.put(replayKeys.moderation("test-room"), JSON.stringify(redacted));

    // A post-game commentary is blocked later.
    const blockedCommentary = "note\n".repeat(14);
    await send(room, c0, { type: "postGame", commentary: blockedCommentary, upvotes: [] });

    vi.setSystemTime(reclaimAt);
    await room.onAlarm();

    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    const mod = await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"));
    expect(mod.raw).toEqual({ [chatId]: "[removed]" });
    expect(mod.blocked).toEqual([
      expect.objectContaining({ by: "p0", type: "postGame", raw: blockedCommentary, reason: "too_many_lines" }),
    ]);
  });

  it("keeps text blocked and messages rate-limited while moderation.json is being rewritten on reclaim (#972)", async () => {
    const { room, storage, bucket, tokens } = await launchedShip();
    const [c0, c1] = [connect(room, tokens[0]!), connect(room, tokens[1]!)];
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    const first = "first\n".repeat(14);
    const second = "second\n".repeat(14);
    await send(room, c0, { type: "postGame", commentary: first, upvotes: [] });
    // Resync limiter allows 3/10s: one rejection before the reclaim, so the count's entry already exists.
    vi.setSystemTime(reclaimAt);
    for (let i = 0; i < 4; i++) await send(room, c1, { type: "resync" });

    // More arrives while the first rewrite is under way.
    const put = bucket!.put.bind(bucket!);
    const putSpy = vi.spyOn(bucket!, "put").mockImplementationOnce(async (...args: Parameters<typeof put>) => {
      await send(room, c0, { type: "postGame", commentary: second, upvotes: [] });
      await send(room, c1, { type: "resync" });
      return put(...args);
    });
    await room.onAlarm();

    expect(putSpy).toHaveBeenCalledTimes(2);
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    const mod = await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"));
    expect(mod.blocked.map((entry) => entry.raw)).toEqual([first, second]);
    expect(mod.rateLimited).toEqual([expect.objectContaining({ seat: "p1", count: 2 })]);
  });

  it("keeps room storage and backs off if rate-limit hits arrive during every moderation.json rewrite (#972)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { room, storage, bucket, tokens } = await launchedShip();
    const c1 = connect(room, tokens[1]!);
    await endViaKube(room, connect(room, tokens[0]!));
    const reclaimAt = storage.alarm!;
    vi.setSystemTime(reclaimAt);
    for (let i = 0; i < 4; i++) await send(room, c1, { type: "resync" });

    const put = bucket!.put.bind(bucket!);
    const putSpy = vi.spyOn(bucket!, "put").mockImplementation(async (...args: Parameters<typeof put>) => {
      await send(room, c1, { type: "resync" });
      return put(...args);
    });
    await room.onAlarm();
    expect(storage.data.size).toBeGreaterThan(1);
    expect(storage.alarm).toBe(reclaimAt + 60_000);
    putSpy.mockRestore();

    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
  });

  it("retries if updating moderation.json fails and avoids duplicates on a later deleteAll retry (#972)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { room, storage, bucket, tokens } = await launchedShip();
    const c0 = connect(room, tokens[0]!);
    await endViaKube(room, c0);
    const reclaimAt = storage.alarm!;

    const blockedCommentary = "spam\n".repeat(14);
    await send(room, c0, { type: "postGame", commentary: blockedCommentary, upvotes: [] });

    // Writing the updated moderation.json fails: storage stays intact and reclaim retries with backoff.
    const putSpy = vi.spyOn(bucket!, "put").mockRejectedValueOnce(new Error("r2 unavailable"));
    vi.setSystemTime(reclaimAt);
    await room.onAlarm();
    expect(putSpy).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
    expect(storage.data.size).toBeGreaterThan(1);
    expect(storage.alarm).toBe(reclaimAt + 60_000);
    putSpy.mockRestore();

    // Next attempt updates moderation.json, then deleteAll fails: storage stays, file has the entry once.
    const deleteAllSpy = vi.spyOn(storage, "deleteAll").mockRejectedValueOnce(new Error("storage hiccup"));
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect(storage.data.size).toBeGreaterThan(1);
    expect((await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"))).blocked).toHaveLength(1);
    deleteAllSpy.mockRestore();

    // Final retry deletes storage without appending the blocked entry a second time.
    const putsBeforeFinal = bucket!.puts;
    vi.setSystemTime(storage.alarm!);
    await room.onAlarm();
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
    expect(bucket!.puts).toBe(putsBeforeFinal);
    expect((await bucket!.json<ReplayModeration>(replayKeys.moderation("test-room"))).blocked).toEqual([
      expect.objectContaining({ by: "p0", type: "postGame", raw: blockedCommentary, reason: "too_many_lines" }),
    ]);
  });
});
