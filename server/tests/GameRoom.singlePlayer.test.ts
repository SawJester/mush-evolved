import { BOT_MEMORY_VERSION } from "../src/bots/memoryStore.ts";
import { legalIn } from "@mush2/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeServer, FakeStorage, seats, tokensFor } from "../src/testing/fakes.ts";
import {
  GameRoom,
  type Conn,
  type Room,
  asRoom,
  connect,
  DEV,
  nextCycleAt,
  wakeAll,
  send,
  lastMsg,
  lastViewMsg,
  lastView,
  gameOf,
} from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

describe("GameRoom single player", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 9, 19, 14, 10) });
    return () => vi.useRealTimers();
  });

  /** Runs the bots' timers and fires each alarm (their action bars) as it comes due, for 30 seconds of game time. */
  async function playOut(room: Room, storage: FakeStorage) {
    for (let i = 0; i < 60; i++) {
      await vi.advanceTimersByTimeAsync(500);
      if (storage.alarm !== null && storage.alarm <= Date.now()) await room.onAlarm();
    }
  }

  async function soloRoom(env: Record<string, string> = {}) {
    const storage = new FakeStorage();
    const room = asRoom(storage, env);
    const token = await room.setupSinglePlayer("Guest 1", "chun");
    return { room, storage, token };
  }

  it("seats the player as the only Mush with 8 AI bots, and gives out one token", async () => {
    const { room, storage, token } = await soloRoom();
    const c = connect(room, token);
    const view = lastView(c);
    expect(view.you).toMatchObject({ id: "p0", character: "chun", role: "mush" });
    expect(view.players).toHaveLength(8);
    expect(view.players.every((p) => p.isBot)).toBe(true);
    expect(Object.keys((storage.data.get("game") as { tokens: object }).tokens)).toEqual([token]);
    await expect(room.setupSinglePlayer("Guest 2", "ian")).rejects.toThrow("already set up");
  });

  it("has no cycle clock: no countdown, no alarm, and End cycle on without cheats", async () => {
    const { room, storage, token } = await soloRoom();
    const c = connect(room, token);
    expect(lastViewMsg(c)).toMatchObject({ type: "view", nextCycleAt: null });
    expect(storage.alarm).toBeNull();
    expect(legalIn(lastView(c))).toContainEqual({ type: "ready" });
    // Hours pass on the clock; the cycle doesn't change.
    vi.setSystemTime(Date.UTC(2026, 9, 19, 20));
    await room.onAlarm();
    expect(lastView(c).cycleOfDay).toBe(5);
  });

  it("ends the cycle once the player and every bot have ended theirs, while bots stay unready and responsive until the human readies", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { room, storage, token } = await soloRoom();
    const c = connect(room, token);
    // Let bots finish their solo actions while the human is still unready: no bot sends `ready` yet.
    for (let i = 0; i < 3; i++) await playOut(room, storage);
    expect(lastView(c).cycleOfDay).toBe(5);
    expect(lastView(c).players.every((p) => !p.ready)).toBe(true);
    await send(room, c, { type: "action", action: { type: "ready" } });
    for (let i = 0; i < 20 && lastView(c).cycleOfDay === 5; i++) await playOut(room, storage);
    expect(lastView(c).cycleOfDay).toBe(6);
    vi.unstubAllGlobals();
  }, 60_000);

  it("drops a chat wake when a woken bot dies before its turn, so the cycle still ends", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const [system, user] = (JSON.parse(init.body as string) as { messages: { content: string }[] }).messages.map((m) => m.content);
        const content = system!.startsWith("You route chat") ? wakeAll(user!) : "GOAL: 1";
        return new Response(JSON.stringify({ choices: [{ message: { content } }] }));
      }),
    );
    const { room, storage, token } = await soloRoom({ ...DEV, MODEL_BASE_URL: "https://example.test/v1", MODEL_NAME: "m", MODEL_API_KEY: "dev-key" });
    const c = connect(room, token);
    // Wake every model bot with a chat message, then kill one before the 500ms bot timer fires.
    await send(room, c, { type: "chat", channel: "global", text: "anyone there?" });
    const victim = gameOf(room).players.find((p) => p.id !== "p0" && p.alive)!;
    victim.alive = false;
    victim.hp = 0;
    await send(room, c, { type: "action", action: { type: "ready" } });
    for (let i = 0; i < 20 && lastView(c).cycleOfDay === 5; i++) await playOut(room, storage);
    expect(lastView(c).cycleOfDay).toBe(6);
    vi.unstubAllGlobals();
  }, 60_000);

  it("keeps waiting for paused bots: the cycle doesn't end while the model is down", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 503 })));
    const { room, storage, token } = await soloRoom({ ...DEV, MODEL_BASE_URL: "https://example.test/v1", MODEL_NAME: "m", MODEL_API_KEY: "dev-key" });
    const c = connect(room, token);
    await send(room, c, { type: "action", action: { type: "ready" } });
    await playOut(room, storage);
    expect(lastView(c).cycleOfDay).toBe(5);
    expect(lastViewMsg(c)).toMatchObject({ botsPaused: "unavailable" });
    vi.unstubAllGlobals();
  });

  describe("the test deployment's hosted model (#954)", () => {
    const CAP = "8000";
    const usage = { prompt_tokens: 1000, completion_tokens: 10 };
    const answer = (_model: string, inputs: { messages: { content: string }[] }) => {
      const [system, user] = inputs.messages.map((m) => m.content);
      if (system!.startsWith("You route chat")) return { response: wakeAll(user!), usage };
      return { response: user!.includes("anyone there?") ? "SAY: global: I am here" : "GOAL: 1", usage };
    };
    const hostedEnv = (run: unknown, cap = CAP) => ({ DEPLOYMENT: "test", ALLOW_CHEATS: "true", HOSTED_MODEL_DAILY_NEURONS: cap, AI: { run } }) as never;

    it("chooses the bots' goals with no key, and after a restart", async () => {
      const run = vi.fn(async (model: string, inputs: never) => answer(model, inputs));
      const env = hostedEnv(run);
      const { storage } = await soloRoom(env);
      await vi.advanceTimersByTimeAsync(1600);
      expect(run).toHaveBeenCalled();
      const before = run.mock.calls.length;
      const restarted = asRoom(storage, env);
      await restarted.onStart();
      await playOut(restarted, storage);
      expect(run.mock.calls.length).toBeGreaterThan(before);
    });

    it("answers the player in chat", async () => {
      const run = vi.fn(async (model: string, inputs: never) => answer(model, inputs));
      const { room, storage, token } = await soloRoom(hostedEnv(run));
      const c = connect(room, token);
      await send(room, c, { type: "chat", channel: "global", text: "anyone there?" });
      await playOut(room, storage);
      const replies = gameOf(room).chat.filter((m) => m.from !== "p0" && m.text === "I am here");
      expect(replies.length).toBeGreaterThan(0);
      expect(replies.every((m) => m.isBot)).toBe(true);
    });

    it("plays on scripted, unpaused, once the daily cap is spent", async () => {
      const run = vi.fn(async (model: string, inputs: never) => answer(model, inputs));
      const { room, storage, token } = await soloRoom(hostedEnv(run, "1"));
      const c = connect(room, token);
      await send(room, c, { type: "action", action: { type: "ready" } });
      for (let i = 0; i < 20 && lastView(c).cycleOfDay === 5; i++) await playOut(room, storage);
      expect(run).not.toHaveBeenCalled();
      expect(lastView(c).cycleOfDay).toBe(6);
      expect(lastViewMsg(c)).toMatchObject({ botsPaused: null });
    }, 60_000);

    it("is never asked on staging or production", async () => {
      const run = vi.fn(async (model: string, inputs: never) => answer(model, inputs));
      for (const DEPLOYMENT of ["staging", "production"]) {
        await soloRoom({ ...(hostedEnv(run) as Record<string, string>), DEPLOYMENT });
        await vi.advanceTimersByTimeAsync(1600);
      }
      expect(run).not.toHaveBeenCalled();
    });
  });

  describe("the player's own model key (BYOK, #216)", () => {
    const KEY = "sk-or-v1-secret-player-key";
    const setModel = { type: "setModel", provider: "openrouter", model: "some/model", apiKey: KEY };
    const reply = () => new Response(JSON.stringify({ choices: [{ message: { content: "GOAL: 1" } }] }));
    const disconnect = (room: Room, c: Conn) => {
      (room as unknown as FakeServer).connections.delete(c as never);
      room.onClose(c as never);
    };

    it("plays the bots on the player's key at the provider's fixed URL, and never stores, sends or logs it", async () => {
      const fetch = vi.fn(async () => reply());
      vi.stubGlobal("fetch", fetch);
      const warn = vi.spyOn(console, "warn");
      const { room, storage, token } = await soloRoom();
      const c = connect(room, token);
      await send(room, c, setModel);
      await playOut(room, storage);
      expect(fetch).toHaveBeenCalled();
      const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
      expect(JSON.parse(init.body as string)).toMatchObject({ model: "some/model" });
      expect(JSON.stringify([...storage.data])).not.toContain(KEY);
      expect(c.sent.join("\n")).not.toContain(KEY);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(KEY);
      warn.mockRestore();
      vi.unstubAllGlobals();
    });

    it("is refused outside single player, and from a seat that isn't the human's", async () => {
      const fetch = vi.fn(async () => reply());
      vi.stubGlobal("fetch", fetch);
      const storage = new FakeStorage();
      const room = asRoom(storage, {});
      await room.setup(seats(2).map((seat, i) => (i >= 2 ? { ...seat, botKind: "model" as const } : seat)), tokensFor(2));
      for (const token of ["tok0", "tok1"]) {
        const c = connect(room, token);
        await send(room, c, setModel);
        expect(lastMsg(c)).toEqual({ type: "error", message: "not_single_player" });
      }
      await vi.advanceTimersByTimeAsync(1600);
      expect(fetch).not.toHaveBeenCalled();
      expect(JSON.stringify([...storage.data])).not.toContain(KEY);
      vi.unstubAllGlobals();
    });

    it("is dropped when the player's last connection closes, so the bots go back to scripted", async () => {
      const fetch = vi.fn(async () => reply());
      vi.stubGlobal("fetch", fetch);
      const { room, storage, token } = await soloRoom();
      const a = connect(room, token, "a");
      const b = connect(room, token, "b");
      await send(room, a, setModel);
      disconnect(room, a);
      await vi.advanceTimersByTimeAsync(1600);
      // Another tab is still open: the key stays.
      expect(fetch).toHaveBeenCalled();
      disconnect(room, b);
      await vi.advanceTimersByTimeAsync(1000);
      const calls = fetch.mock.calls.length;
      await send(room, connect(room, token, "c"), { type: "action", action: { type: "ready" } });
      await playOut(room, storage);
      expect(fetch.mock.calls.length).toBe(calls);
      vi.unstubAllGlobals();
    });

    it("clearModel drops it too", async () => {
      const fetch = vi.fn(async () => reply());
      vi.stubGlobal("fetch", fetch);
      const { room, storage, token } = await soloRoom();
      const c = connect(room, token);
      await send(room, c, setModel);
      await send(room, c, { type: "clearModel" });
      await playOut(room, storage);
      expect(fetch).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it("wakes bots paused on a refused key once the player sets a new one", async () => {
      const fetch = vi.fn(async (_url: string, init: RequestInit) =>
        (init.headers as Record<string, string>).authorization === "Bearer bad-key" ? new Response("no", { status: 401 }) : reply(),
      );
      vi.stubGlobal("fetch", fetch);
      const { room, storage, token } = await soloRoom();
      const c = connect(room, token);
      await send(room, c, { ...setModel, apiKey: "bad-key" });
      await vi.advanceTimersByTimeAsync(1000);
      expect(lastViewMsg(c)).toMatchObject({ botsPaused: "key" });
      const inputs = () => [...storage.data.keys()].filter((k) => k.startsWith("input:")).length;
      const before = inputs();
      await send(room, c, setModel);
      await vi.advanceTimersByTimeAsync(1000);
      expect(lastViewMsg(c)).toMatchObject({ botsPaused: null });
      expect(inputs()).toBeGreaterThan(before);
      vi.unstubAllGlobals();
    });
  });

  it("keeps each bot's memory in room storage across a restart, and never in a view or the record (#440)", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const { room, storage, token } = await soloRoom();
    connect(room, token);
    await playOut(room, storage);
    const botKeys = [...storage.data.keys()].filter((k) => k.startsWith("bot:")).sort();
    expect(botKeys).toEqual(["p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"].map((s) => `bot:${s}`));
    // A fact only the stored memory holds: a marker no game input could put anywhere else.
    const marker = "remembered-440";
    const p1 = storage.data.get("bot:p1") as { shrinks: string[]; version: number };
    p1.shrinks.push(marker);
    (storage.data.get("bot:p2") as { version: number }).version = -1; // another version's snapshot
    const revived = asRoom(storage);
    await revived.onStart();
    const bots = (revived as unknown as { botDriver: { bots: Map<string, { snapshot(): { shrinks: string[]; version: number } }> } }).botDriver.bots;
    expect(bots.get("p1")!.snapshot().shrinks).toContain(marker);
    expect(bots.get("p2")!.snapshot().shrinks).not.toContain(marker);
    const c = connect(revived, token);
    await playOut(revived, storage);
    expect((storage.data.get("bot:p2") as { version: number }).version).toBe(BOT_MEMORY_VERSION);
    expect((storage.data.get("bot:p1") as { shrinks: string[] }).shrinks).toContain(marker);
    expect(JSON.stringify(c.messages())).not.toContain(marker);
    for (const [key, value] of storage.data) if (!key.startsWith("bot:")) expect(JSON.stringify(value), key).not.toContain(marker);
    vi.unstubAllGlobals();
  }, 60_000);

  it("stays single player after a restart", async () => {
    const { storage, token } = await soloRoom();
    const revived = asRoom(storage);
    await revived.onStart();
    expect(lastViewMsg(connect(revived, token))).toMatchObject({ type: "view", nextCycleAt: null });
  });
});
