import {
  CHARACTERS,
  CHAT_CHANNELS,
  CHEAT_ROOM,
  CHAT_PAGE,
  chatPageKey,
  MAX_CHAT_LENGTH,
  type ChannelId,
  type ChatMessage,
  DEFAULT_CONFIG,
  killPlayer,
  legalIn,
  PRESELECTION,
  rebuildGame,
  resolveConfig,
  roomChannel,
  setupOverrides,
  STANDARD_KNOBS,
  type ConfigOverrides,
  type GameServerMessage,
  type GameState,
  type GameSetup,
  type RecordedInput,
  type SeatStarts,
  TOO_MANY_SOCKETS_CLOSE,
} from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import { addDisease } from "../../shared/src/diseases.ts";

const { configBump } = vi.hoisted(() => ({ configBump: { maxAp: undefined as number | undefined } }));
vi.mock("../../shared/src/config.ts", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../shared/src/config.ts")>();
  return {
    ...mod,
    resolveConfig: (o?: Parameters<typeof mod.resolveConfig>[0]) => {
      const resolved = mod.resolveConfig(o);
      return configBump.maxAp !== undefined ? { ...resolved, maxAp: configBump.maxAp } : resolved;
    },
  };
});
// A rules call `act` makes while preparing an input, made to throw when named in `breaks.fn` (#586).
const { breaks, breakable } = vi.hoisted(() => {
  const breaks = { fn: null as string | null };
  const breakable = <F extends (...args: never[]) => unknown>(name: string, real: F): F =>
    ((...args: Parameters<F>) => {
      if (breaks.fn === name) throw new Error(`${name} broke`);
      return real(...args);
    }) as F;
  return { breaks, breakable };
});
vi.mock("../../shared/src/replay.ts", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../shared/src/replay.ts")>();
  return { ...mod, applyInput: breakable("applyInput", mod.applyInput) };
});
vi.mock("../../shared/src/fullView.ts", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../shared/src/fullView.ts")>();
  return { ...mod, fullViewFor: breakable("fullViewFor", mod.fullViewFor) };
});
vi.mock("../../shared/src/viewHistory.ts", async (importOriginal) => {
  const mod = await importOriginal<typeof import("../../shared/src/viewHistory.ts")>();
  return { ...mod, historyStep: breakable("historyStep", mod.historyStep) };
});
import { FakeConnection, FakeServer, FakeStorage, seats, tokensFor } from "../src/testing/fakes.ts";
import {
  GameRoom,
  type Conn,
  type Room,
  asRoom,
  newRoom,
  connect,
  connected,
  CHEATS,
  DEV,
  HOUR,
  expectHistory,
  nextCycleAt,
  send,
  lastMsg,
  lastView,
  gameOf,
} from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

describe("GameRoom connections and seat tokens", () => {
  it("rejects a missing token with close code 4001 and sends nothing", async () => {
    const { room } = await newRoom();
    const c = connect(room, null);
    expect(c.closed?.code).toBe(4001);
    expect(c.sent).toEqual([]);
  });

  it("rejects an unknown token", async () => {
    const { room } = await newRoom();
    const c = connect(room, "guess");
    expect(c.closed?.code).toBe(4001);
    expect(c.sent).toEqual([]);
  });

  it("rejects everyone before the game is set up", async () => {
    const room = asRoom(new FakeStorage());
    expect(connect(room, "tok0").closed?.code).toBe(4001);
  });

  it("gives each token exactly its own seat's view", async () => {
    const { room } = await newRoom(3);
    for (const i of [0, 1, 2]) expect(lastView(connect(room, `tok${i}`)).you.id).toBe(`p${i}`);
  });

  it("refuses to be set up twice", async () => {
    const { room } = await newRoom();
    await expect(room.setup(seats(3), tokensFor(3))).rejects.toThrow("already set up");
  });
});

describe("GameRoom build", () => {
  it("tells a connecting seat the server's build first, for the client's reload notice", async () => {
    const c = connect((await newRoom(3, new FakeStorage(), { RULES_VERSION: "abc123" })).room, "tok0");
    expect(c.messages<GameServerMessage>()[0]).toEqual({ type: "build", version: "abc123", release: null });
  });

  it("includes the release tag when the deploy has patch notes (#720)", async () => {
    const c = connect(
      (await newRoom(3, new FakeStorage(), { RULES_VERSION: "abc123", PATCH_NOTES_RELEASE: "2026.12.15" })).room,
      "tok0",
    );
    expect(c.messages<GameServerMessage>()[0]).toEqual({ type: "build", version: "abc123", release: "2026.12.15" });
  });
});

describe("GameRoom views never leak", () => {
  it("sends other seats as OtherPlayerView only, and never the RNG state", async () => {
    const { room } = await newRoom(3);
    const c = connect(room, "tok0");
    const payload = JSON.parse(c.sent[1]!); // [0] is the build
    const view = payload.view;
    expect(JSON.stringify(payload)).not.toContain('"rng"');
    expect(view.players.length).toBeGreaterThan(0);
    for (const other of view.players) {
      for (const secret of ["role", "alpha", "hp", "morale", "ap", "mp", "modifiers", "inventory"]) {
        expect(other).not.toHaveProperty(secret);
      }
    }
  });

  it("broadcasts a change to every connection, each with its own seat's view", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14) });
    try {
      const { room, storage } = await newRoom(3);
      const a = connect(room, "tok0");
      const b = connect(room, "tok1");
      const move = legalIn(lastView(a)).find((x) => x.type === "move")!;
      await send(room, a, { type: "action", action: move });
      vi.setSystemTime(storage.alarm!); // the move's bar runs out
      await room.onAlarm();
      expect(lastView(a).you.id).toBe("p0");
      expect(lastView(b).you.id).toBe("p1");
      expect(lastView(a).you.room).not.toBe(lastView(b).you.room);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GameRoom input handling", () => {
  it("replies 'Malformed message' to garbage and non-string frames", async () => {
    const { room } = await newRoom();
    const c = connect(room, "tok0");
    await send(room, c, "not json");
    expect(lastMsg(c)).toEqual({ type: "error", message: "malformed_message" });
    await send(room, c, { type: "action", action: { type: "launchMissiles" } });
    expect(lastMsg(c)).toEqual({ type: "error", message: "malformed_message" });
    await room.onMessage(c as never, new ArrayBuffer(4));
    expect(lastMsg(c)).toEqual({ type: "error", message: "malformed_message" });
  });

  it("acts as the authenticated seat, ignoring any 'by' the client claims", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14) });
    try {
      const { room, storage } = await newRoom(3);
      const a = connect(room, "tok0");
      const b = connect(room, "tok1");
      const move = legalIn(lastView(a)).find((x) => x.type === "move")!;
      const before = lastView(b).you.room;
      await send(room, a, { type: "action", by: "p1", action: move });
      vi.setSystemTime(storage.alarm!);
      await room.onAlarm();
      expect(lastView(b).you.room).toBe(before);
      expect(lastView(a).you.room).toBe((move as { to: string }).to);
      expect(storage.data.get("input:000000000")).toMatchObject({ input: { by: "p0" } });
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers an illegal action with a generic error and leaves the game alone", async () => {
    const { room, storage } = await newRoom();
    const c = connect(room, "tok0");
    const before = c.sent.length;
    await send(room, c, { type: "action", action: { type: "move", to: "no-such-room" } });
    expect(lastMsg(c).type).toBe("error");
    expect(c.sent.length).toBe(before + 1);
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);
  });

  it("rate limits a connection and counts the rejections per seat and holder", async () => {
    const { room, storage } = await newRoom();
    const c = connect(room, "tok0");
    for (let i = 0; i < 15; i++) await send(room, c, "x");
    const errors = c.messages<GameServerMessage>().filter((m) => m.type === "error");
    expect(errors.filter((e) => (e as { message: string }).message === "slow_down")).toHaveLength(5);
    // The counter is saved with the next accepted change, anyone's.
    const c2 = connect(room, "tok1");
    const move = legalIn(lastView(c2)).find((x) => x.type === "move")!;
    await send(room, c2, { type: "action", action: move });
    expect((storage.data.get("game") as { rateLimited: unknown }).rateLimited).toEqual([{ seat: "p0", accountId: null, count: 5 }]);
  });

  it("loosens the rate limit only on a local dev server, not where cheats alone are on", async () => {
    const slowDowns = async (env: Record<string, string>) => {
      const { room } = await newRoom(3, new FakeStorage(), env);
      const c = connect(room, "tok0");
      for (let i = 0; i < 15; i++) await send(room, c, "x");
      return c.messages<GameServerMessage>().filter((m) => m.type === "error" && m.message === "slow_down").length;
    };
    expect(await slowDowns(CHEATS)).toBe(5);
    expect(await slowDowns(DEV)).toBe(0);
  });

  it("caps open sockets per address, freeing a place when one closes (#626)", async () => {
    const { room } = await newRoom();
    const from = (ip: string, id: string): Conn => {
      const conn: Conn = new FakeConnection(id);
      (room as unknown as FakeServer).connections.add(conn as never);
      void room.onConnect(conn as never, { request: new Request("http://x/parties/game-room/r?token=tok0", { headers: { "CF-Connecting-IP": ip } }) } as never);
      return conn;
    };
    const open = Array.from({ length: 8 }, (_, i) => from("1.2.3.4", `s${i}`));
    expect(open.every((c) => c.closed === null)).toBe(true);
    const ninth = from("1.2.3.4", "s8");
    expect(ninth.closed?.code).toBe(TOO_MANY_SOCKETS_CLOSE);
    // Another address has its own.
    expect(from("5.6.7.8", "t0").closed).toBeNull();
    open[0]!.close(1000, "bye");
    expect(from("1.2.3.4", "s9").closed).toBeNull();
  });

  it("rate limits per seat, so reconnecting or a second device doesn't reset or double it (#285)", async () => {
    const { room } = await newRoom();
    const c = connect(room, "tok0", "same-id");
    for (let i = 0; i < 10; i++) await send(room, c, "x");
    room.onClose(c as never);
    const phone = connect(room, "tok0", "phone");
    await send(room, phone, "x");
    expect(lastMsg(phone)).toEqual({ type: "error", message: "slow_down" });
    // Another seat has its own.
    const other = connect(room, "tok1");
    await send(room, other, "x");
    expect(lastMsg(other)).toEqual({ type: "error", message: "malformed_message" });
  });
});

describe("GameRoom cheats", () => {
  const cheatMsg = { type: "cheat", cheat: "infiniteHp", on: true };

  it("refuses cheat inputs unless ALLOW_CHEATS is set, and records nothing", async () => {
    const { room, storage } = await newRoom(3);
    const c = connect(room, "tok0");
    await send(room, c, cheatMsg);
    expect(lastMsg(c)).toEqual({ type: "error", message: "cheats_disabled" });
    expect(lastView(c).you.cheats).toEqual([]);
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);
  });

  it("takes the sender to the cheat room only where cheats are allowed (#170)", async () => {
    const { room: closed, storage } = await newRoom(3);
    const closedConn = connect(closed, "tok0");
    await send(closed, closedConn, { type: "cheatRoom" });
    expect(lastMsg(closedConn)).toEqual({ type: "error", message: "cheats_disabled" });
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);

    const { room } = await newRoom(3, new FakeStorage(), CHEATS);
    const [a, b] = [connect(room, "tok0"), connect(room, "tok1")];
    const logBefore = lastView(b).log.length;
    await send(room, a, { type: "cheatRoom" });
    expect(lastView(a).you.room).toBe(CHEAT_ROOM);
    expect(lastView(a).roomEquipment.some((e) => e.type === "SUPERKUBE")).toBe(true);
    // The others get a fresh view too, with no log line about it.
    expect(lastView(b).log).toHaveLength(logBefore);
  });

  it("takes Superkube options only where cheats are allowed and from inside the cheat room (#170)", async () => {
    const { room: closed, storage } = await newRoom(3);
    const closedConn = connect(closed, "tok0");
    await send(closed, closedConn, { type: "kube", op: "dirty" });
    expect(lastMsg(closedConn)).toEqual({ type: "error", message: "cheats_disabled" });
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);

    const { room } = await newRoom(3, new FakeStorage(), CHEATS);
    const a = connect(room, "tok0");
    await send(room, a, { type: "kube", op: "dirty" });
    expect(lastMsg(a)).toEqual({ type: "error", message: "not_in_cheat_room" });
    await send(room, a, { type: "cheatRoom" });
    await send(room, a, { type: "kube", op: "dirty" });
    expect(lastView(a).statuses).toContain("dirty");
    await send(room, a, { type: "kube", op: "teleport", arg: "LABORATORY" });
    expect(lastView(a).you.room).toBe("LABORATORY");
  });

  it("tells the client whether cheats are allowed", async () => {
    const off = connect((await newRoom(3)).room, "tok0");
    const on = connect((await newRoom(3, new FakeStorage(), { ALLOW_CHEATS: "true" })).room, "tok0");
    expect((off.messages<{ cheatsAllowed: boolean }>()[1])!.cheatsAllowed).toBe(false);
    expect((on.messages<{ cheatsAllowed: boolean }>()[1])!.cheatsAllowed).toBe(true);
  });

  it("applies them for the sender only when allowed, and keeps them out of other views", async () => {
    const { room } = await newRoom(3, new FakeStorage(), { ALLOW_CHEATS: "true" });
    const [a, b] = [connect(room, "tok0"), connect(room, "tok1")];
    await send(room, a, cheatMsg);
    expect(lastView(a).you.cheats).toEqual(["infiniteHp"]);
    expect(lastView(b).you.cheats).toEqual([]);
    expect(JSON.stringify(lastView(b))).not.toContain("infiniteHp");
  });
});

describe("GameRoom chat", () => {
  const channel = CHAT_CHANNELS[0]!;

  it("starts a thread and its first message in one input, under chat's rules and hooks (#589)", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    const internals = room as unknown as { chatLimiter: object; sidecars: { chatRead: Map<string, object>; raiseChatRead: () => Promise<void> }; botDriver: { wakeBots: (...args: unknown[]) => void } };
    const proto = Object.getPrototypeOf(room) as { allow: (limiter: object, seat: string) => boolean };
    const allow = vi.spyOn(proto, "allow");
    const raise = vi.spyOn(internals.sidecars, "raiseChatRead");
    const wake = vi.spyOn(internals.botDriver, "wakeBots");
    try {
      // Refused starters leave no thread: too long for chat (moderation), then blank after Missing Teeth (the rules).
      await send(room, a, { type: "createThread", name: "Plans", text: "x".repeat(MAX_CHAT_LENGTH + 1), reqId: "r-long" });
      expect(lastMsg(a)).toMatchObject({ type: "ack", id: "r-long", error: "message_too_long" });
      const game = gameOf(room);
      const healthy = game.players.find((p) => p.id === "p0")!;
      const prevShipStats = { ...game.shipStats };
      const teeth = structuredClone(healthy);
      addDisease(game, teeth, "missing_teeth_injury");
      game.players = game.players.map((p) => (p.id === "p0" ? teeth : p));
      await send(room, a, { type: "createThread", name: "Plans", text: "TFVSDL", reqId: "r-teeth" });
      expect(lastMsg(a)).toMatchObject({ type: "ack", id: "r-teeth", error: "empty_message" });
      game.players = game.players.map((p) => (p.id === "p0" ? healthy : p));
      game.shipStats = prevShipStats;
      expect(gameOf(room).threads).toEqual([]);
      expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);

      allow.mockClear();
      await send(room, a, { type: "createThread", name: "Plans", text: "who has the wrench?", reqId: "r-ok" });
      expect(a.messages<{ type: string; id?: string }>().filter((m) => m.type === "ack" && m.id === "r-ok")).toEqual([{ type: "ack", id: "r-ok" }]);
      expect(allow.mock.calls.filter(([limiter]) => limiter === internals.chatLimiter)).toHaveLength(1);
      const thread = gameOf(room).threads[0]!.id;
      const message = gameOf(room).chat.at(-1)!;
      expect(message).toMatchObject({ channel: thread, from: "p0", text: "who has the wrench?" });
      expect(wake).toHaveBeenCalledWith("p0", thread, 0);
      expect(raise).toHaveBeenCalledWith("p0", { [thread]: 1 });
      const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
      expect(record).toHaveLength(1);
      expect(record[0]).toMatchObject({ input: { type: "createThread", name: "Plans", text: "who has the wrench?" }, chatId: message.id });
      const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T;
      const setup = json<GameSetup>(await storage.get("setup"));
      const { game: stored, overrides } = json<{ game: object; overrides: ConfigOverrides }>(await storage.get("game"));
      expect(rebuildGame(setup, json(record))).toEqual({ ...stored, config: resolveConfig(overrides) });
    } finally {
      allow.mockRestore();
      raise.mockRestore();
      wake.mockRestore();
    }
  });

  it("wakes no bot for an announcement, but marks it read (#589)", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const internals = room as unknown as { sidecars: { chatRead: Map<string, object>; raiseChatRead: () => Promise<void> }; botDriver: { wakeBots: (...args: unknown[]) => void } };
    const raise = vi.spyOn(internals.sidecars, "raiseChatRead");
    const wake = vi.spyOn(internals.botDriver, "wakeBots");
    try {
      // A Megaphone lets anyone announce.
      gameOf(room).items.push({ id: "it-mega", type: "megaphone", at: { kind: "player", id: "p0" } } as never);
      // Everything before it is read, so posting it raises the poster's read count.
      internals.sidecars.chatRead.set("p0", { announcements: gameOf(room).chatSeq.announcements ?? 0 });
      await send(room, a, { type: "announce", text: "Meeting at the bridge", source: "megaphone" });
      expect(gameOf(room).chat.some((m) => m.from === "p0" && m.announcement !== undefined)).toBe(true);
      expect(raise).toHaveBeenCalled();
      expect(wake).not.toHaveBeenCalled();
    } finally {
      raise.mockRestore();
      wake.mockRestore();
    }
  });

  it("sends a channel's read count again when it becomes readable again (an iTrackie picked up)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await newRoom();
      const a = connect(room, "tok0");
      const b = connect(room, "tok1");
      /** Sends an action and lets its bar run out. */
      const act = async (conn: Conn, action: unknown) => {
        await send(room, conn, { type: "action", action });
        if (storage.alarm !== null && storage.alarm !== undefined) vi.setSystemTime(storage.alarm);
        await room.onAlarm();
      };
      await send(room, b, { type: "chat", channel: "global", text: "hello there" });
      const count = gameOf(room).chatSeq.global!;
      await send(room, a, { type: "chatRead", read: { global: count } });
      const iTrackie = gameOf(room).items.find((i) => i.type === "super_talky" && i.privateTo === "p0")!;
      await act(a, { type: "drop", item: iTrackie.id });
      expect(gameOf(room).items.find((i) => i.id === iTrackie.id)!.at.kind).toBe("room");
      // A client that starts while the iTrackie is down (a reload, another device) is sent no count for global.
      const c = await connected(room, "tok0", "c-tok0-2");
      const reads = () => c.messages<GameServerMessage>().filter((m) => m.type === "chatRead");
      expect(reads()).toEqual([{ type: "chatRead", read: {} }]);
      // Other views send nothing more.
      await send(room, b, { type: "chat", channel: "global", text: "still there?" });
      expect(reads()).toHaveLength(1);
      // Picked up: global's count goes out with the view that makes it readable.
      await act(c, { type: "take", item: iTrackie.id });
      expect(gameOf(room).items.find((i) => i.id === iTrackie.id)!.at).toEqual({ kind: "player", id: "p0" });
      expect(reads()).toEqual([
        { type: "chatRead", read: {} },
        { type: "chatRead", read: expect.objectContaining({ global: count }) },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses blocked text, stores it for moderators only, and never records it as game input", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    await send(room, a, { type: "chat", channel, text: "   " });
    expect(lastMsg(a)).toEqual({ type: "error", message: "empty_message" });
    const blocked = [...storage.data].filter(([k]) => k.startsWith("blocked:"));
    expect(blocked).toHaveLength(1);
    expect(blocked[0]![1]).toMatchObject({ by: "p0", type: "chat" });
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);
  });

  it("tells the sender, and logs it, when handling a message throws", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const proto = Object.getPrototypeOf(room) as { social: () => Promise<string | null> };
    const social = vi.spyOn(proto, "social").mockRejectedValueOnce(new Error("D1 down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await send(room, a, { type: "chat", channel, text: "hello there" });
      expect(lastMsg(a)).toEqual({ type: "error", message: "server_error" });
      const line = JSON.parse(errors.mock.calls[0]![0] as string);
      expect(line).toMatchObject({ level: "error", event: "message_failed", seat: "p0", kind: "chat", message: "D1 down" });
      expect(JSON.stringify(line)).not.toContain("hello there");
    } finally {
      social.mockRestore();
      errors.mockRestore();
    }
  });

  it("doesn't tell the sender a saved message failed when a step after the save throws", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    const proto = Object.getPrototypeOf(room) as { scheduleTick: () => Promise<void> };
    const tick = vi.spyOn(proto, "scheduleTick").mockRejectedValueOnce(new Error("alarm down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await send(room, a, { type: "chat", channel, text: "hello there" });
      expect(a.sent.map((s) => JSON.parse(s as string)).some((m: { type: string }) => m.type === "error")).toBe(false);
      expect(JSON.stringify(lastView(b))).toContain("hello there");
      expect(storage.data.get("input:000000000")).toMatchObject({ input: { type: "chat", text: "hello there" } });
      expect(JSON.parse(errors.mock.calls[0]![0] as string)).toMatchObject({ event: "after_save_failed", kind: "chat", message: "alarm down" });
    } finally {
      tick.mockRestore();
      errors.mockRestore();
    }
  });

  it("runs the bots and the alarm after the save even when an earlier step after it throws", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const proto = Object.getPrototypeOf(room) as { releaseAccounts: () => Promise<void>; scheduleTick: () => Promise<void> };
    const release = vi.spyOn(proto, "releaseAccounts").mockRejectedValueOnce(new Error("D1 down"));
    const tick = vi.spyOn(proto, "scheduleTick");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await send(room, a, { type: "chat", channel, text: "hello there" });
      expect(tick).toHaveBeenCalled();
      expect(a.sent.map((s) => JSON.parse(s as string)).some((m: { type: string }) => m.type === "error")).toBe(false);
      expect(JSON.parse(errors.mock.calls[0]![0] as string)).toMatchObject({ event: "after_save_failed", kind: "chat", message: "D1 down" });
    } finally {
      release.mockRestore();
      tick.mockRestore();
      errors.mockRestore();
    }
  });

  it("doesn't tell the sender a saved message failed when marking it read throws", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    // Everything before the message is read, so posting it raises the poster's read count.
    const sidecars = (room as unknown as { sidecars: { chatRead: Map<string, object>; raiseChatRead: () => Promise<void> } }).sidecars;
    sidecars.chatRead.set("p0", { [channel]: gameOf(room).chatSeq[channel] ?? 0 });
    const raise = vi.spyOn(sidecars, "raiseChatRead").mockRejectedValueOnce(new Error("read down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await send(room, a, { type: "chat", channel, text: "hello there" });
      expect(raise).toHaveBeenCalled();
      expect(a.sent.map((s) => JSON.parse(s as string)).some((m: { type: string }) => m.type === "error")).toBe(false);
      expect(storage.data.get("input:000000000")).toMatchObject({ input: { type: "chat", text: "hello there" } });
      expect(JSON.parse(errors.mock.calls[0]![0] as string)).toMatchObject({ event: "after_save_failed", kind: "chat", message: "read down" });
    } finally {
      raise.mockRestore();
      errors.mockRestore();
    }
  });

  it("still sends everyone else their view when one seat's view fails to build", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    const c = connect(room, "tok2");
    const proto = Object.getPrototypeOf(room) as { sendView: (conn: unknown, seat: string) => void };
    const real = proto.sendView;
    const sendView = vi.spyOn(proto, "sendView").mockImplementation(function (this: unknown, conn, seat) {
      if (seat === "p1") throw new TypeError("boom");
      return real.call(this, conn, seat);
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await send(room, a, { type: "chat", channel, text: "hello there" });
      for (const conn of [a, c]) expect(JSON.stringify(lastView(conn))).toContain("hello there");
      expect(JSON.stringify(lastView(b))).not.toContain("hello there");
      expect(JSON.parse(errors.mock.calls[0]![0] as string)).toMatchObject({ event: "view_failed", seat: "p1" });
    } finally {
      sendView.mockRestore();
      errors.mockRestore();
    }
  });

  it("strips links before anyone sees them, keeping the raw text for moderators only", async () => {
    const { room, storage } = await newRoom();
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    await send(room, a, { type: "chat", channel, text: "visit https://evil.example now" });
    for (const c of [a, b]) expect(JSON.stringify(c.sent)).not.toContain("evil.example");
    expect(storage.data.get("input:000000000")).toMatchObject({ raw: "visit https://evil.example now" });
  });

  it("limits chat per seat across reconnects", async () => {
    const { room } = await newRoom();
    let errors = 0;
    for (let i = 0; i < 7; i++) {
      const c = connect(room, "tok0", `conn-${i}`); // a new connection each time
      await send(room, c, { type: "chat", channel, text: "hello" });
      if (lastMsg(c).type === "error") errors++;
    }
    expect(errors).toBeGreaterThanOrEqual(2);
  });
});

describe("GameRoom timed actions", () => {
  it("stamps an action with the server's time, sets an alarm for its end, and does it when the alarm fires", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await newRoom(3);
      const c = connect(room, "tok0");
      const move = legalIn(lastView(c)).find((x) => x.type === "move")! as { to: string };
      const from = lastView(c).you.room;
      const d = DEFAULT_CONFIG.action.durationMs;
      await send(room, c, { type: "action", action: move, at: 5 });
      expect(storage.data.get("input:000000000")).toMatchObject({ input: { type: "action", at: 1_000_000 } });
      expect(lastView(c).you.current).toMatchObject({ since: 1_000_000, until: 1_000_000 + d });
      expect(lastView(c).you.room).toBe(from);
      expect(storage.alarm).toBe(1_000_000 + d);
      expect(lastMsg(c)).toMatchObject({ now: 1_000_000 });

      vi.setSystemTime(1_000_000 + d);
      await room.onAlarm();
      expect(storage.data.get("input:000000001")).toMatchObject({ input: { type: "tick", at: 1_000_000 + d } });
      expect(lastView(c).you.room).toBe(move.to);
      expect(storage.alarm).toBe(3 * HOUR); // the next cycle
    } finally {
      vi.useRealTimers();
    }
  });

  it("does nothing early when the alarm fires before anything is due: no cycle, no bar (staging, 2026-12-02 UTC)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await newRoom(3);
      const c = connect(room, "tok0");
      const cycle = lastView(c).cycle;
      // Nothing pending (a re-run handler, or a retry's alarm): the cycle boundary is hours away. The runtime deletes
      // the alarm that fired once the handler returns, so the handler must set it again even if getAlarm still shows it.
      const setAlarm = vi.spyOn(storage, "setAlarm");
      await room.onAlarm();
      expect(setAlarm).toHaveBeenCalledWith(3 * HOUR);
      expect(lastView(c).cycle).toBe(cycle);
      expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(false);
      expect(storage.alarm).toBe(3 * HOUR);
      const d = DEFAULT_CONFIG.action.durationMs;
      // Two quick timed actions, the alarm firing again after the second one is done.
      const move = legalIn(lastView(c)).find((x) => x.type === "move")!;
      await send(room, c, { type: "action", action: move });
      vi.setSystemTime(1_000_000 + d);
      await room.onAlarm();
      const back = legalIn(lastView(c)).find((x) => x.type === "move")!;
      await send(room, c, { type: "action", action: back });
      vi.setSystemTime(1_000_000 + 2 * d);
      await room.onAlarm();
      vi.setSystemTime(1_000_000 + 2 * d + 2000);
      await room.onAlarm();
      expect(lastView(c).cycle).toBe(cycle);
      // A bar is never ended before its time either.
      await send(room, c, { type: "action", action: move });
      await room.onAlarm();
      expect(lastView(c).you.current).not.toBeNull();
      expect(storage.alarm).toBe(1_000_000 + 3 * d + 2000);
      // The boundary itself still changes the cycle.
      vi.setSystemTime(3 * HOUR);
      await room.onAlarm();
      expect(lastView(c).cycle).toBe(cycle + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("Clear queue cancels the action under way and the alarm, outside the chat rate limit", async () => {
    const { room, storage } = await newRoom(3);
    const c = connect(room, "tok0");
    const move = legalIn(lastView(c)).find((x) => x.type === "move")!;
    for (let i = 0; i < 3; i++) {
      await send(room, c, { type: "action", action: move });
      await send(room, c, { type: "clearQueue" });
    }
    expect(lastView(c).you.current).toBeNull();
    expect(storage.alarm).toBe(nextCycleAt(Date.now()));
    expect(c.messages<GameServerMessage>().some((m) => m.type === "error")).toBe(false);
  });
});

describe("GameRoom after a Transfer", () => {
  it("moves each seat token to its new body, and the victim acknowledges the pop-up", async () => {
    // p0 (a human seat) is the Mush; p1 the victim.
    const { room } = await newRoom(3, new FakeStorage(), {}, { p0: "mush", p1: "human" });
    const game = (room as unknown as { game: import("@mush2/shared").GameState }).game;
    const [mush, victim] = [game.players[0]!, game.players[1]!];
    mush.mushSkills.push("transfert");
    mush.room = victim.room = "LABORATORY";
    for (const o of game.players.slice(2)) o.room = "REFECTORY";
    game.contamination[victim.id] = 1;
    const victimConn = connect(room, "tok1");
    const mushConn = connect(room, "tok0");
    await send(room, mushConn, { type: "action", action: { type: "body_transfer", target: victim.id } });
    expect(lastView(mushConn).you.id).toBe(victim.id);
    expect(lastView(victimConn).you.id).toBe(mush.id);
    expect(lastView(victimConn).you.bodyTakenBy).toBe(mush.character);
    // A reconnect with the same token lands in the new body.
    expect(lastView(connect(room, "tok1", "c-again")).you.id).toBe(mush.id);
    await send(room, victimConn, { type: "acknowledgeTransfer" });
    expect(lastView(victimConn).you.bodyTakenBy).toBeUndefined();
  });
});

/** Each way a room launches (returning a seat token), with the config overrides it should record. */
const LAUNCHES: { name: string; env: Record<string, string>; launch: (room: Room) => Promise<string>; overrides: ConfigOverrides }[] = [
  { name: "setup", env: {}, launch: (r) => r.setup(seats(3), tokensFor(3)).then(() => "tok0"), overrides: {} },
  { name: "setup, cheats", env: CHEATS, launch: (r) => r.setup(seats(3), tokensFor(3)).then(() => "tok0"), overrides: { manualCycles: true, cheatRoom: true } },
  { name: "ship", env: {}, launch: (r) => r.join("Ann", "chao").then((j) => (j.ok ? j.token : "")), overrides: { ...setupOverrides(STANDARD_KNOBS), setupId: "standard" } },
  {
    name: "dev ship",
    env: CHEATS,
    launch: (r) => r.join("Ann", "chao").then((j) => (j.ok ? j.token : "")),
    overrides: { ...setupOverrides(STANDARD_KNOBS), setupId: "standard", manualCycles: true, cheatRoom: true },
  },
  { name: "single player", env: {}, launch: (r) => r.setupSinglePlayer("Guest 1", "chun"), overrides: { mushCount: 1, manualCycles: true, instantExpeditions: true } },
];
/** The room's in-memory game, config included. */
const gameOf = (room: Room) => (room as unknown as { game: GameState }).game;

describe("GameRoom persistence", () => {
  it("gives a ship the cheat room only if cheats were allowed at launch, whatever the flag says later (#170)", async () => {
    const hasRoom = (room: Room) => Object.hasOwn(gameOf(room).config.rooms, CHEAT_ROOM) && Object.hasOwn(gameOf(room).equipment, CHEAT_ROOM);
    for (const [launchEnv, laterEnv] of [[{}, CHEATS], [CHEATS, {}]] as const) {
      const storage = new FakeStorage();
      const room = asRoom(storage, launchEnv);
      await room.setup(seats(3), tokensFor(3));
      expect(hasRoom(room)).toBe(launchEnv === CHEATS);
      const revived = asRoom(storage, laterEnv);
      await revived.onStart();
      expect(hasRoom(revived)).toBe(launchEnv === CHEATS);
    }
  });

  it.each(LAUNCHES)("records the launch's config and the overrides it came from ($name)", async ({ env, launch, overrides }) => {
    // The dev ship seats its bots on a timer, which must not outlive the test.
    vi.useFakeTimers();
    const storage = new FakeStorage();
    await launch(asRoom(storage, env)).finally(() => vi.useRealTimers());
    const setup = (await storage.get<GameSetup>("setup"))!;
    expect(setup.overrides).toEqual(overrides);
    expect(setup.config).toEqual(resolveConfig(overrides));
  });

  it.each(LAUNCHES)("stores the overrides instead of the config, and resolves it again on reload ($name)", async ({ env, launch, overrides }) => {
    vi.useFakeTimers();
    try {
      const storage = new FakeStorage();
      const token = await launch(asRoom(storage, env));
      const stored = () => storage.data.get("game") as { game: object; overrides: ConfigOverrides };
      expect(stored().game).not.toHaveProperty("config");
      expect(stored().overrides).toEqual(overrides);

      const revived = asRoom(storage, env);
      await revived.onStart();
      expect(gameOf(revived).config).toEqual(resolveConfig(overrides));
      // Saved again after the reload, still with the same overrides.
      // Bot memory (#440) isn't counted: a single-player ship's first save after launch also writes a key per bot.
      const keys = () => [...storage.data.keys()].filter((k) => !k.startsWith("bot:")).length;
      const inputs = keys();
      await send(revived, connect(revived, token), { type: "chat", channel: CHAT_CHANNELS[1], text: "hello" });
      // The input, the poster's read count (#400) and the message's sender seat (#74).
      expect(keys()).toBe(inputs + 3);
      expect(stored().overrides).toEqual(overrides);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps equipment built, installed, dismantled or uninstalled during the game across a reload", async () => {
    const { room, storage } = await newRoom();
    const { equipment } = gameOf(room);
    const [room1, room2] = Object.keys(equipment).filter((r) => equipment[r]!.length > 0);
    // As build and dismantle leave it: one piece added, one room's map equipment gone.
    equipment[room1!]!.push({ id: "built-sofa", type: "SOFA" });
    equipment[room2!] = [];
    await send(room, connect(room, "tok0"), { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    const revived = asRoom(storage);
    await revived.onStart();
    expect(gameOf(revived).equipment).toEqual(equipment);
    expect(gameOf(revived).equipment).not.toEqual(DEFAULT_CONFIG.equipment);
  });

  it("keeps a ship's pre-selection rules from launch when PRESELECTION changes", async () => {
    const storage = new FakeStorage();
    await asRoom(storage).join("Ann", "chao");
    const before = structuredClone(PRESELECTION);
    try {
      PRESELECTION.seats = 6;
      PRESELECTION.endsOn = { day: 5, cycle: 1 };
      const revived = asRoom(storage);
      await revived.onStart();
      expect(gameOf(revived).config.preselection).toEqual(before);
    } finally {
      Object.assign(PRESELECTION, before);
    }
  });

  it("picks up a balance change (an edit to DEFAULT_CONFIG) on the next load", async () => {
    const { storage } = await newRoom();
    try {
      configBump.maxAp = 99;
      const revived = asRoom(storage);
      await revived.onStart();
      expect(gameOf(revived).config.maxAp).toBe(99);
    } finally {
      configBump.maxAp = undefined;
    }
  });

  it("records each accepted input in order, beside the setup", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    const c = connect(room, "tok0");
    await send(room, c, { type: "action", action: legalIn(lastView(c)).find((x) => x.type === "move")! });
    await send(room, c, { type: "action", action: { type: "ready" } });
    expect(storage.data.has("setup")).toBe(true);
    expect([...storage.data.keys()].filter((k) => k.startsWith("input:"))).toEqual(["input:000000000", "input:000000001"]);
  });

  it("restores the game, tokens and input count after a restart, dropping the action under way (#384)", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    const c = connect(room, "tok0");
    const start = lastView(c).you.room;
    const move = legalIn(lastView(c)).find((x) => x.type === "move")! as { to: string };
    await send(room, c, { type: "action", action: move });
    const bar = storage.alarm;
    expect(lastView(c).you.current).not.toBeNull();

    // Evicted with the move under way: the load drops it, and the record says so with a dropQueues input.
    const revived = asRoom(storage, CHEATS);
    await revived.onStart();
    expect(storage.alarm).not.toBe(bar);
    expect(storage.data.get("input:000000001")).toEqual(expect.objectContaining({ input: { type: "dropQueues" } }));
    const c2 = connect(revived, "tok0");
    expect(lastView(c2).you.room).toBe(start);
    expect(lastView(c2).you.current).toBeNull();
    // The player presses again.
    await send(revived, c2, { type: "action", action: move });
    expect(storage.data.get("input:000000002")).toMatchObject({ input: { type: "action" } }); // continued the record, didn't overwrite it
  });

  it("records the actions a restart dropped, so the record still rebuilds the stored state and the history every view (#384)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 19, 14));
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage, CHEATS);
    const c0 = connect(room, "tok0");
    const c1 = connect(room, "tok1");
    await send(room, c0, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    // Two players mid-action, the first with more queued behind it.
    const moves = legalIn(lastView(c0)).filter((x) => x.type === "move");
    await send(room, c0, { type: "action", action: moves[0]! });
    await send(room, c0, { type: "action", action: moves.at(-1)! });
    await send(room, c1, { type: "action", action: legalIn(lastView(c1)).find((x) => x.type === "move")! });
    const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T;
    const before = json<{ game: GameState }>(await storage.get("game")).game;
    expect(before.players.find((p) => p.id === "p0")!.queue.length).toBeGreaterThan(0);
    expect(before.players.find((p) => p.id === "p1")!.current).not.toBeNull();

    const revived = asRoom(storage, CHEATS);
    await revived.onStart();
    const c2 = connect(revived, "tok0");
    await send(revived, c2, { type: "chat", channel: CHAT_CHANNELS[0], text: "back" });
    vi.useRealTimers();

    const record = json<RecordedInput[]>([...(await storage.list({ prefix: "input:" })).values()]);
    // One input for both players, carrying the view as loaded and no change.
    const dropped = record.filter((r) => r.input.type === "dropQueues");
    expect(dropped).toHaveLength(1);
    expect(dropped[0]!.history).toHaveProperty("base");
    expect(dropped[0]!.history).not.toHaveProperty("diff");

    const setup = json<GameSetup>(await storage.get("setup"));
    const { game: stored, overrides, starts } = json<{ game: object; overrides: ConfigOverrides; starts: SeatStarts }>(await storage.get("game"));
    expect(rebuildGame(setup, record)).toEqual({ ...stored, config: resolveConfig(overrides) });
    expectHistory(setup, record, starts);
  });

  it("records each chat message's id, so a report can cite it after the state drops it (#292)", async () => {
    const { room, storage } = await newRoom(3);
    const c = connect(room, "tok0");
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "again" });
    const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
    const ids = record.filter((r) => r.input.type === "chat").map((r) => r.chatId);
    const kept = (storage.data.get("game") as { game: GameState }).game.chat.filter((m) => m.from !== null);
    expect(kept.map((m) => m.text)).toEqual(["hello", "again"]);
    expect(ids).toEqual(kept.map((m) => m.id));
    // The live view names them by seq, never by the id (#355).
    expect(lastView(c).chat.some((m) => "id" in m)).toBe(false);
    // Other inputs carry none.
    await send(room, c, { type: "action", action: legalIn(lastView(c)).find((x) => x.type === "move")! });
    expect(storage.data.get("input:000000002")).toMatchObject({ input: { type: "action" } });
    expect(storage.data.get("input:000000002")).not.toHaveProperty("chatId");
  });

  it("sends a checklist's ticks from a page two back to its channel's readers only, and the record's id finds it on its stored page (#355, #292)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await newRoom(3);
      const [c0, c1, c2] = ["tok0", "tok1", "tok2"].map((t) => connect(room, t));
      await send(room, c0, { type: "createChannel", name: "crew", members: [lastView(c1!).you.id] });
      const channel = lastView(c0!).privateChannels[0]!.id;
      // Each past the chat rate limit, well short of a cycle.
      const social = async (msg: unknown) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0!, msg);
      };
      const say = (text: string) => social({ type: "chat", channel, text });
      const edits = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "chatEdit");
      // Seq 0 is c1's join line; the checklist is seq 1.
      await say("- [ ] hull\n- [ ] oxygen");
      // On the open page, the views carry the tick.
      await social({ type: "toggleCheckbox", channel, seq: 1, line: 0 });
      expect(lastView(c1!).chat.find((m) => m.channel === channel && m.seq === 1)!.text).toBe("- [x] hull\n- [ ] oxygen");
      expect(edits(c1!)).toEqual([]);
      for (let i = 1; i <= 2 * CHAT_PAGE; i++) await say(`line ${i}`);
      expect(lastView(c1!).chatCounts[channel]).toBe(2 * CHAT_PAGE + 2);
      expect(lastView(c1!).chat.some((m) => m.channel === channel && m.seq === 1)).toBe(false);
      await social({ type: "toggleCheckbox", channel, seq: 1, line: 1 });
      const edit = { type: "chatEdit", channel, seq: 1, mark: { tasks: [0, 1], checked: [0, 1] } };
      expect(edits(c0!)).toEqual([edit]);
      expect(edits(c1!)).toEqual([edit]);
      expect(edits(c2!)).toEqual([]);
      // The stored page keeps the text as typed, and the recorded id names the message on it.
      const page = storage.data.get(chatPageKey(channel, 0)) as ChatMessage[];
      expect(page[1]!.text).toBe("- [ ] hull\n- [ ] oxygen");
      const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
      expect(record.find((r) => r.input.type === "chat")!.chatId).toBe(page[1]!.id);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not send chatEdit to a dead player for their frozen death-room channel (#605)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room } = await newRoom(3);
      const [c0, c1] = ["tok0", "tok1"].map((t) => connect(room, t));
      const game = gameOf(room)!;
      const roomId = game.players[0]!.room;
      game.players[1]!.room = roomId;
      const channel = roomChannel(roomId);
      const social = async (msg: unknown) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0!, msg);
      };
      const edits = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "chatEdit");
      // Post a checklist before p1 dies in the room.
      await social({ type: "chat", channel, text: "- [ ] hull" });
      killPlayer(gameOf(room)!, gameOf(room)!.players[1]!, "injury");
      // Post enough messages after death to seal and evict page 0 from state.chat.
      for (let i = 0; i < 2 * CHAT_PAGE; i++) await social({ type: "chat", channel, text: `after ${i}` });
      await social({ type: "toggleCheckbox", channel, seq: 0, line: 0 });
      expect(edits(c0!)).toHaveLength(1);
      expect(edits(c1!)).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers chatPage from storage or the state for a reader, and refuses everyone else alike without reading storage (#355)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await newRoom(3);
      const [c0, c1, c2] = ["tok0", "tok1", "tok2"].map((t) => connect(room, t));
      await send(room, c0, { type: "createChannel", name: "crew", members: [lastView(c1!).you.id] });
      const channel = lastView(c0!).privateChannels[0]!.id;
      const say = async (text: string) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0!, { type: "chat", channel, text });
      };
      // Seq 0 is c1's join line; the first checklist is seq 1.
      await say("- [ ] hull");
      for (let i = 1; i < 2 * CHAT_PAGE; i++) await say(`line ${i}`);
      await say("- [ ] hull");
      vi.setSystemTime(Date.now() + 2_001);
      await send(room, c0!, { type: "toggleCheckbox", channel, seq: 1, line: 0 });
      const ask = async (c: Conn, page: number, on: string = channel) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c, { type: "chatPage", channel: on, page });
        return c.messages<GameServerMessage>().at(-1)!;
      };
      const page0 = await ask(c1!, 0);
      expect(page0.type).toBe("chatPage");
      const lines = (page0 as Extract<GameServerMessage, { type: "chatPage" }>).messages;
      expect(lines.map((m) => m.seq)).toEqual(Array.from({ length: CHAT_PAGE }, (_, i) => i));
      expect(lines[1]!.text).toBe("- [x] hull");
      for (const m of lines) expect(m).not.toHaveProperty("id");
      const page2 = (await ask(c1!, 2)) as Extract<GameServerMessage, { type: "chatPage" }>;
      expect(page2.messages.map((m) => m.seq)).toEqual([2 * CHAT_PAGE, 2 * CHAT_PAGE + 1]);
      // Not a member, a page not begun, a channel with no messages: one error, and storage is never read.
      const get = vi.spyOn(storage, "get");
      const refused = { type: "error", message: "chat_page_unavailable" };
      expect(await ask(c2!, 0)).toEqual(refused);
      expect(await ask(c1!, 3)).toEqual(refused);
      expect(await ask(c1!, 0, "mush")).toEqual(refused);
      expect(await ask(c1!, 0, "pc-999")).toEqual(refused);
      expect(get).not.toHaveBeenCalled();
      // Not an input: nothing recorded.
      const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
      expect(record.some((r) => (r.input.type as string) === "chatPage")).toBe(false);
      // Rate-limited apart from chat, at chat's numbers.
      for (let i = 0; i < 5; i++) await send(room, c1!, { type: "chatPage", channel, page: 2 });
      expect(c1!.messages<GameServerMessage>().at(-1)).toEqual({ type: "error", message: "too_many_messages" });
    } finally {
      vi.useRealTimers();
    }
  });

  describe("chatSearch (#617)", () => {
    type Search = Extract<GameServerMessage, { type: "chatSearch" }>;
    /** c0 and c1 share a private channel; c2 isn't in it. c0 posts `texts` there, past the chat rate limit. */
    async function searchRoom(texts: string[]) {
      const { room, storage } = await newRoom(3);
      const [c0, c1, c2] = ["tok0", "tok1", "tok2"].map((t) => connect(room, t)) as [Conn, Conn, Conn];
      await send(room, c0, { type: "createChannel", name: "crew", members: [lastView(c1).you.id] });
      const channel = lastView(c0).privateChannels[0]!.id;
      const say = async (text: string) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0, { type: "chat", channel, text });
      };
      for (const text of texts) await say(text);
      return { room, storage, c0, c1, c2, channel, say };
    }
    /** Holds every multi-key storage read until `release`, so the test can act while a search waits on storage. */
    function holdReads(storage: { get: (keys: never) => Promise<unknown> }) {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const real = storage.get.bind(storage);
      const get = vi.spyOn(storage, "get").mockImplementation((async (keys: string | string[]) => {
        if (Array.isArray(keys)) await gate;
        return real(keys as never);
      }) as never);
      return { get, release };
    }
    const settle = async () => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    const filler = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `${tag} ${i}`);

    it("finds stored and held messages newest first, without ids, for members only; not recorded; rate-limited", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, storage, c1, c2 } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE, "x"), "needle new"]);
        await send(room, c1, { type: "chatSearch", query: "NEEDLE" });
        const answer = c1.messages<GameServerMessage>().at(-1) as Search;
        expect(answer).toMatchObject({ type: "chatSearch", query: "NEEDLE", more: false });
        expect(answer.hits.map((h) => h.text)).toEqual(["needle new", "needle old"]);
        for (const h of answer.hits) expect(h).not.toHaveProperty("id");
        // Not a member: the same answer as nothing found, no error.
        await send(room, c2, { type: "chatSearch", query: "needle" });
        expect(c2.messages<GameServerMessage>().at(-1)).toEqual({ type: "chatSearch", query: "needle", hits: [], more: false });
        const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
        expect(record.some((r) => (r.input.type as string) === "chatSearch")).toBe(false);
        // One search per 10 s per seat; a bad query doesn't parse.
        await send(room, c1, { type: "chatSearch", query: "needle" });
        expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "error", message: "too_many_searches" });
        vi.setSystemTime(Date.now() + 10_001);
        await send(room, c1, { type: "chatSearch", query: "n" });
        expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "error", message: "malformed_message" });
      } finally {
        vi.useRealTimers();
      }
    });

    it("filters by the body that posted, echoing the whole filter, with or without text (#619)", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, c0, c1 } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE, "x"), "needle new"]);
        const author = lastView(c0).you.id;
        await send(room, c1, { type: "chatSearch", query: "", author });
        const all = c1.messages<GameServerMessage>().at(-1) as Search;
        expect(all).toMatchObject({ type: "chatSearch", query: "", author, more: true });
        expect(all.hits[0]!.text).toBe("needle new");
        vi.setSystemTime(Date.now() + 10_001);
        await send(room, c1, { type: "chatSearch", query: "needle", author });
        expect((c1.messages<GameServerMessage>().at(-1) as Search).hits.map((h) => h.text)).toEqual(["needle new", "needle old"]);
        // Someone who said none of it, and an id nobody has: no hits, no error.
        for (const other of [lastView(c1).you.id, "nobody"]) {
          vi.setSystemTime(Date.now() + 10_001);
          await send(room, c1, { type: "chatSearch", query: "needle", author: other });
          expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "chatSearch", query: "needle", author: other, hits: [], more: false });
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it("loses no hit and doubles none when a page seals while storage is read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        // Seq 0 is c1's join line, so "needle a" (seq 100) opens page 2, which is held in the state.
        const { room, storage, c1, say } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE - 2, "x"), "needle a"]);
        const { get, release } = holdReads(storage);
        const pending = send(room, c1, { type: "chatSearch", query: "needle" });
        await settle();
        expect(get).toHaveBeenCalled();
        // Page 2 leaves the state (stored) as page 4 begins.
        for (const text of filler(2 * CHAT_PAGE, "y")) await say(text);
        release();
        await pending;
        const answer = c1.messages<GameServerMessage>().at(-1) as Search;
        expect(answer.hits.map((h) => h.text)).toEqual(["needle a", "needle old"]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("drops the hits of a channel deleted while storage is read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, storage, c0, c1, channel } = await searchRoom(["needle old", ...filler(2 * CHAT_PAGE, "x"), "needle new"]);
        const { release } = holdReads(storage);
        const pending = send(room, c1, { type: "chatSearch", query: "needle" });
        await settle();
        await send(room, c1, { type: "leaveChannel", channel });
        await send(room, c0, { type: "leaveChannel", channel });
        expect(storage.data.has(chatPageKey(channel, 0))).toBe(false);
        release();
        await pending;
        expect(c1.messages<GameServerMessage>().at(-1)).toEqual({ type: "chatSearch", query: "needle", hits: [], more: false });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe("chatExport (#701)", () => {
    type Export = Extract<GameServerMessage, { type: "chatExport" }>;
    /** c0 and c1 share a private channel; c2 isn't in it. c0 posts `n` lines there, past the chat rate limit. */
    async function exportRoom(n: number) {
      const { room, storage } = await newRoom(3);
      const [c0, c1, c2] = ["tok0", "tok1", "tok2"].map((t) => connect(room, t)) as [Conn, Conn, Conn];
      await send(room, c0, { type: "createChannel", name: "crew", members: [lastView(c1).you.id] });
      const channel = lastView(c0).privateChannels[0]!.id;
      const say = async (text: string) => {
        vi.setSystemTime(Date.now() + 2_001);
        await send(room, c0, { type: "chat", channel, text });
      };
      for (let i = 0; i < n; i++) await say(`line ${i}`);
      return { room, storage, c0, c1, c2, channel, say };
    }
    const last = (c: Conn) => c.messages<GameServerMessage>().at(-1)!;

    it("sends the whole channel in one answer, oldest first, without ids, for members only; not recorded; rate-limited apart", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        // Seq 0 is c1's join line.
        const { room, storage, c1, c2, channel } = await exportRoom(3 * CHAT_PAGE);
        expect(storage.data.has(chatPageKey(channel, 1))).toBe(true);
        await send(room, c1, { type: "chatExport", channel });
        const answer = last(c1) as Export;
        expect(answer.type).toBe("chatExport");
        expect(answer.messages.map((m) => m.seq)).toEqual(Array.from({ length: 3 * CHAT_PAGE + 1 }, (_, i) => i));
        expect(answer.messages.at(-1)!.text).toBe(`line ${3 * CHAT_PAGE - 1}`);
        for (const m of answer.messages) expect(m).not.toHaveProperty("id");
        // One per 30 s per seat, and it never stops paging or searching.
        await send(room, c1, { type: "chatExport", channel });
        expect(last(c1)).toEqual({ type: "error", message: "too_many_exports" });
        await send(room, c1, { type: "chatPage", channel, page: 0 });
        expect(last(c1).type).toBe("chatPage");
        await send(room, c1, { type: "chatSearch", query: "line" });
        expect(last(c1).type).toBe("chatSearch");
        // Not a member, an unknown channel, the Mush channel to a human: one error, and storage is never read.
        const get = vi.spyOn(storage, "get");
        const refused = { type: "error", message: "chat_export_unavailable" };
        for (const on of [channel, "pc-999", "mush"]) {
          vi.setSystemTime(Date.now() + 30_001);
          await send(room, c2, { type: "chatExport", channel: on as ChannelId });
          expect(last(c2)).toEqual(refused);
        }
        expect(get).not.toHaveBeenCalled();
        const record = [...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[];
        expect(record.some((r) => (r.input.type as string) === "chatExport")).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("loses no message and doubles none when pages seal while storage is read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        // With the join line, 2 * CHAT_PAGE + 1 messages: page 0 stored, page 2 open with one message.
        const { room, storage, c1, channel, say } = await exportRoom(2 * CHAT_PAGE);
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        const real = storage.get.bind(storage);
        const get = vi.spyOn(storage, "get").mockImplementation((async (keys: string | string[]) => {
          if (Array.isArray(keys)) await gate;
          return real(keys as never);
        }) as never);
        const pending = send(room, c1, { type: "chatExport", channel });
        for (let i = 0; i < 20; i++) await Promise.resolve();
        expect(get).toHaveBeenCalled();
        // Pages 1 to 3 leave the state as page 5 begins.
        for (let i = 0; i < 3 * CHAT_PAGE; i++) await say(`more ${i}`);
        release();
        await pending;
        const answer = last(c1) as Export;
        expect(answer.messages.map((m) => m.seq)).toEqual(Array.from({ length: 5 * CHAT_PAGE + 1 }, (_, i) => i));
      } finally {
        vi.useRealTimers();
      }
    });

    it("refuses when the channel is gone by the time storage has been read", async () => {
      vi.useFakeTimers({ now: 1_000_000 });
      try {
        const { room, storage, c0, c1, channel } = await exportRoom(2 * CHAT_PAGE);
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        const real = storage.get.bind(storage);
        vi.spyOn(storage, "get").mockImplementation((async (keys: string | string[]) => {
          if (Array.isArray(keys)) await gate;
          return real(keys as never);
        }) as never);
        const pending = send(room, c1, { type: "chatExport", channel });
        for (let i = 0; i < 20; i++) await Promise.resolve();
        await send(room, c1, { type: "leaveChannel", channel });
        await send(room, c0, { type: "leaveChannel", channel });
        release();
        await pending;
        expect(last(c1)).toEqual({ type: "error", message: "chat_export_unavailable" });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("stores each sealed chat page beside the snapshot, and deletes a private channel's pages with it (#355)", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, storage } = await newRoom(3);
      const c = connect(room, "tok0");
      await send(room, c, { type: "createChannel", name: "crew" });
      const channel = lastView(c).privateChannels[0]!.id;
      const say = async (target: ChannelId, n: number) => {
        for (let i = 0; i < n; i++) {
          // Past the chat rate limit, well short of a cycle.
          vi.setSystemTime(Date.now() + 2_001);
          await send(room, c, { type: "chat", channel: target, text: `${target} ${i}` });
        }
      };
      await say(channel, CHAT_PAGE + 1);
      await say(CHAT_CHANNELS[0], CHAT_PAGE + 1);
      const page = storage.data.get(chatPageKey(channel, 0)) as ChatMessage[];
      expect(page.map((m) => m.text)).toEqual(Array.from({ length: CHAT_PAGE }, (_, i) => `${channel} ${i}`));
      expect(page.every((m) => m.at !== undefined)).toBe(true);
      expect(storage.data.has(chatPageKey(CHAT_CHANNELS[0], 0))).toBe(true);
      const stored = (storage.data.get("game") as { game: GameState }).game;
      expect(stored.chatOutbox).toEqual({ sealed: [], dropped: [] });
      expect(lastView(c).chatCounts[channel]).toBe(CHAT_PAGE + 1);
      await send(room, c, { type: "leaveChannel", channel });
      expect(storage.data.has(chatPageKey(channel, 0))).toBe(false);
      expect(storage.data.has(chatPageKey(CHAT_CHANNELS[0], 0))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a snapshot stored before MIN_STATE_VERSION, but keeps the record and launches nothing over it", async () => {
    const { room, storage } = await newRoom(3, new FakeStorage(), CHEATS);
    const c = connect(room, "tok0");
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    const stored = storage.data.get("game") as { version: number };
    stored.version = -1;
    const record = [...storage.data.keys()].filter((k) => k !== "game");
    for (const restart of [1, 2]) {
      const revived = asRoom(storage);
      await revived.onStart();
      expect([...storage.data.keys()], `restart ${restart}`).toEqual(record);
      expect(connect(revived, "tok0").closed?.code).toBe(4001);
      await expect(revived.setup(seats(3), tokensFor(3))).rejects.toThrow("already set up");
      expect(await revived.join("Ann", CHARACTERS[0]!.id)).toEqual({ ok: false, error: "ship_closed" });
    }
    expect(storage.data.get("input:000000000")).toMatchObject({ input: { type: "chat", text: "hello" } });
  });

  it("stores exactly the state its record rebuilds: bots, ticks, cycles and chat all go through the record (#167)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 9, 19, 14));
    const { room, storage } = await newRoom(1, new FakeStorage(), CHEATS);
    const c = connect(room, "tok0");
    await send(room, c, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
    await send(room, c, { type: "action", action: legalIn(lastView(c)).find((x) => x.type === "move")! });
    await vi.advanceTimersByTimeAsync(1600);
    vi.setSystemTime(Date.UTC(2026, 9, 19, 15));
    await room.onAlarm();
    await vi.advanceTimersByTimeAsync(1600);
    vi.useRealTimers();
    // Through JSON, as the runtime stores it.
    const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T;
    const record = json<RecordedInput[]>([...(await storage.list({ prefix: "input:" })).values()]);
    const types = new Set(record.map((r) => r.input.type));
    for (const type of ["chat", "action", "tick", "cycle"]) expect(types, type).toContain(type);
    expect(record.some((r) => "by" in r.input && r.input.by !== "p0"), "a bot input").toBe(true);
    const { game: stored, overrides } = json<{ game: object; overrides: ConfigOverrides }>(await storage.get("game"));
    expect(stored).not.toHaveProperty("config");
    expect(rebuildGame(json<GameSetup>(await storage.get("setup")), record)).toEqual({ ...stored, config: resolveConfig(overrides) });
  });
});

describe("GameRoom act() commits atomically (#586)", () => {
  const channel = CHAT_CHANNELS[0]!;
  type Inner = {
    act: (input: unknown, raw?: string, room?: string | null, hooks?: { onCommit?: () => void; onSaved?: () => void }) => Promise<string | null>;
    send: (conn: unknown, msg: GameServerMessage) => void;
    botDriver: { memories: () => Record<string, unknown> };
  };
  const inner = (room: Room) => room as unknown as Inner;
  const fake = (room: Room) => room as unknown as FakeServer;
  const stored = (storage: FakeStorage) => JSON.stringify([...storage.data]);
  const errorLines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(c[0] as string) as Record<string, unknown>);

  for (const fn of ["applyInput", "fullViewFor", "historyStep", "bot.snapshot"]) {
    it(`keeps a ${fn} throw local: server_error to the sender, nothing saved, aborted or sent`, async () => {
      const { room, storage } = await newRoom();
      const a = connect(room, "tok0");
      const b = connect(room, "tok1");
      const before = stored(storage);
      const game = gameOf(room);
      const seenByB = b.sent.length;
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      let lines: Record<string, unknown>[] = [];
      const memories = fn === "bot.snapshot" ? vi.spyOn(inner(room).botDriver, "memories").mockImplementation(() => {
        throw new Error("snapshot broke");
      }) : null;
      breaks.fn = fn;
      try {
        await send(room, a, { type: "chat", channel, text: "hello there" });
      } finally {
        breaks.fn = null;
        memories?.mockRestore();
        lines = errorLines(errors);
        errors.mockRestore();
      }
      expect(lastMsg(a)).toEqual({ type: "error", message: "server_error" });
      expect(lines).toEqual([expect.objectContaining({ event: "act_prepare_failed", kind: "chat" })]);
      expect(fake(room).aborted).toBeNull();
      expect([a.closed, b.closed]).toEqual([null, null]);
      expect(b.sent.length).toBe(seenByB);
      expect(stored(storage)).toBe(before);
      expect(gameOf(room)).toBe(game);
      // The room carries on: the same message goes through once nothing breaks.
      await send(room, a, { type: "chat", channel, text: "hello again" });
      expect(storage.data.get("input:000000000")).toMatchObject({ input: { type: "chat", text: "hello again" } });
    });
  }

  it("aborts the room when the save fails, without the saved hook or any view", async () => {
    const { room, storage } = await newRoom();
    const b = connect(room, "tok1");
    const seenByB = b.sent.length;
    const put = vi.spyOn(storage, "put").mockRejectedValueOnce(new Error("storage down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const onCommit = vi.fn();
    const onSaved = vi.fn();
    let lines: Record<string, unknown>[] = [];
    try {
      await expect(inner(room).act({ type: "seen", players: ["p1"], at: Date.now() }, undefined, undefined, { onCommit, onSaved })).rejects.toThrow("storage down");
    } finally {
      put.mockRestore();
      lines = errorLines(errors);
      errors.mockRestore();
    }
    expect(lines).toEqual([expect.objectContaining({ event: "persist_failed", kind: "seen" })]);
    expect(fake(room).aborted).toBe("persist_failed");
    expect(onCommit).toHaveBeenCalledOnce();
    expect(onSaved).not.toHaveBeenCalled();
    expect(b.sent.length).toBe(seenByB);
    expect(storage.data.has("input:000000000")).toBe(false);
  });

  it("runs every step after the save when the saved hook sends to a closed socket", async () => {
    const { room } = await newRoom();
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    a.send = () => {
      throw new Error("WebSocket is closed");
    };
    const proto = Object.getPrototypeOf(room) as { scheduleTick: () => Promise<void> };
    const tick = vi.spyOn(proto, "scheduleTick");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const seenByB = b.sent.length;
    try {
      const error = await inner(room).act({ type: "seen", players: ["p1"], at: Date.now() }, undefined, undefined, {
        onSaved: () => inner(room).send(a, { type: "error", message: "server_error" }),
      });
      expect(error).toBeNull();
      expect(tick).toHaveBeenCalled();
      expect(b.sent.length).toBeGreaterThan(seenByB);
      expect(errors).not.toHaveBeenCalled();
    } finally {
      tick.mockRestore();
      errors.mockRestore();
    }
  });
});

describe("GameRoom clock backoff (#607)", () => {
  type Inner = { clockCycle: number; archiver: { shipRetry: { dueAt: number | null }; recordShip: () => Promise<void> } };
  const inner = (room: Room) => room as unknown as Inner;
  const START = 1_000_000;
  const BOUNDARY = 3 * HOUR;
  /** The recorded inputs' types, oldest first. */
  const recorded = (storage: FakeStorage) =>
    [...storage.data].filter(([k]) => k.startsWith("input:")).map(([, v]) => (v as RecordedInput).input.type);
  const storedClock = (storage: FakeStorage) => (storage.data.get("game") as { clockCycle: number; inputs: number });
  const errorLines = (spy: { mock: { calls: unknown[][] } }) => spy.mock.calls.map((c) => JSON.parse(c[0] as string) as Record<string, unknown>);

  it("backs off a cycle that fails to prepare, still runs the retries, and applies it once fixed", async () => {
    vi.useFakeTimers({ now: START });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { room, storage } = await newRoom(3);
      const c = connect(room, "tok0");
      const cycle = lastView(c).cycle;
      const clock = inner(room).clockCycle;
      const before = recorded(storage);
      const stored = storedClock(storage);
      // A running-ships row due again (the housekeeping the alarm also does), written this time.
      const recordShip = vi.spyOn(inner(room).archiver, "recordShip").mockImplementation(async () => {
        inner(room).archiver.shipRetry.dueAt = null;
      });
      breaks.fn = "applyInput";
      vi.setSystemTime(BOUNDARY);
      inner(room).archiver.shipRetry.dueAt = BOUNDARY;
      await room.onAlarm();
      expect(recordShip, "the housekeeping retries still run").toHaveBeenCalledOnce();
      expect(storage.alarm).toBe(BOUNDARY + 2_000);
      // Early fires (a retry's alarm, a re-run handler) don't try it again; a due one fails again and waits twice as long.
      vi.setSystemTime(BOUNDARY + 1_000);
      await room.onAlarm();
      expect(storage.alarm).toBe(BOUNDARY + 2_000);
      vi.setSystemTime(BOUNDARY + 2_000);
      await room.onAlarm();
      expect(storage.alarm).toBe(BOUNDARY + 6_000);
      expect(inner(room).clockCycle).toBe(clock);
      expect(recorded(storage), "no seen inputs pile up").toEqual(before);
      expect(storedClock(storage)).toEqual(stored);
      expect(errorLines(errors).filter((l) => l.event === "clock_failed")).toEqual([
        expect.objectContaining({ level: "error", kind: "cycle" }),
        expect.objectContaining({ level: "error", kind: "cycle" }),
      ]);
      // tok1, inactive, connects after the boundary while the cycle waits: news, so seen then.
      breaks.fn = null;
      gameOf(room).players[1]!.inactivity = "inactive";
      vi.setSystemTime(BOUNDARY + 3_000);
      connect(room, "tok1");
      await vi.waitFor(() => expect(gameOf(room).players[1]!.lastSeenAt).toBe(BOUNDARY + 3_000));
      const seenInputs = recorded(storage).length;
      // The hotfix: the next due try applies the cycle, as one input with the connected seats seen at the boundary.
      vi.setSystemTime(BOUNDARY + 6_000);
      await room.onAlarm();
      expect(lastView(c).cycle).toBe(cycle + 1);
      expect(inner(room).clockCycle).toBe(clock + 1);
      expect(storedClock(storage).clockCycle).toBe(clock + 1);
      expect(storage.data.get(`input:${String(seenInputs).padStart(9, "0")}`)).toMatchObject({ input: { type: "cycle", at: BOUNDARY, seen: ["p0", "p1"] } });
      // Seen only ever moves forward: tok1's later connection isn't set back to the boundary.
      expect(gameOf(room).players.slice(0, 2).map((p) => p.lastSeenAt)).toEqual([BOUNDARY, BOUNDARY + 3_000]);
      expect(storage.alarm).toBe(2 * BOUNDARY);
    } finally {
      breaks.fn = null;
      errors.mockRestore();
      vi.useRealTimers();
    }
  });

  it("lets a cycle's failed save throw out of the alarm, and the room reloaded from storage applies it once", async () => {
    vi.useFakeTimers({ now: START });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { room, storage } = await newRoom(3);
      connect(room, "tok0");
      const clock = inner(room).clockCycle;
      const before = recorded(storage);
      const stored = storedClock(storage);
      vi.setSystemTime(BOUNDARY);
      const put = vi.spyOn(storage, "put").mockRejectedValueOnce(new Error("storage down"));
      try {
        // The abort's error leaves the handler, so Cloudflare retries the alarm; nothing after it runs.
        await expect(room.onAlarm()).rejects.toThrow("storage down");
      } finally {
        put.mockRestore();
      }
      expect((room as unknown as FakeServer).aborted).toBe("persist_failed");
      expect(errorLines(errors).map((l) => l.event)).toEqual(["persist_failed"]);
      expect(recorded(storage)).toEqual(before);
      expect(storedClock(storage)).toEqual(stored);
      // The abort resets the room: it reloads what was saved, and the retried alarm applies the cycle once.
      vi.setSystemTime(BOUNDARY + 2_000);
      const revived = asRoom(storage);
      await revived.onStart();
      expect(inner(revived).clockCycle).toBe(clock);
      await revived.onAlarm();
      expect(inner(revived).clockCycle).toBe(clock + 1);
      expect(recorded(storage).filter((t) => t === "cycle" || t === "seen")).toEqual(["cycle"]);
      expect(storage.alarm).toBe(2 * BOUNDARY);
    } finally {
      errors.mockRestore();
      vi.useRealTimers();
    }
  });

  it("backs off a tick that fails instead of setting a past-due alarm, and says once that the alarm is stuck", async () => {
    vi.useFakeTimers({ now: START });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { room, storage } = await newRoom(3);
      const c = connect(room, "tok0");
      const move = legalIn(lastView(c)).find((x) => x.type === "move")! as { to: string };
      await send(room, c, { type: "action", action: move });
      const before = recorded(storage);
      const due = START + DEFAULT_CONFIG.action.durationMs;
      breaks.fn = "applyInput";
      let now = due;
      let wait = 2_000;
      for (let i = 0; i < 8; i++) {
        vi.setSystemTime(now);
        await room.onAlarm();
        expect(storage.alarm).toBe(now + wait);
        now += wait;
        wait *= 2;
      }
      expect(recorded(storage)).toEqual(before);
      const lines = errorLines(errors);
      expect(lines.filter((l) => l.event === "clock_failed")).toHaveLength(8);
      expect(lines.filter((l) => l.event === "alarm_stuck")).toEqual([expect.objectContaining({ level: "error", attempt: 6 })]);
      breaks.fn = null;
      vi.setSystemTime(now);
      await room.onAlarm();
      expect(lastView(c).you.room).toBe(move.to);
    } finally {
      breaks.fn = null;
      errors.mockRestore();
      vi.useRealTimers();
    }
  });
});
