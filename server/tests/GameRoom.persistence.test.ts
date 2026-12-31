// GameRoom persistence: launches, reloads, storage and the record. Chat search and export are in GameRoom.chatHistory.test.ts.
import {
  CHARACTERS,
  CHAT_CHANNELS,
  CHEAT_ROOM,
  CHAT_PAGE,
  chatPageKey,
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
} from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";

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
import { FakeServer, FakeStorage, seats, tokensFor } from "../src/testing/fakes.ts";
import {
  GameRoom,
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
      expect(stored.chatOutbox).toEqual({ sealed: [], dropped: [], texts: [] });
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
