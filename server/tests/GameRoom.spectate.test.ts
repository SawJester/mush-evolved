// The delayed spectator feed (#845): the room side, headless. `spectatorFeed.ts` never sends anything newer than eight
// cycles, takes nothing but a ping, a resync and a page request, and never shows in the game or its record.
import {
  applyLiveView,
  CHAT_PAGE,
  chatPageKey,
  INITIAL_LIVE_VIEW,
  PING_FRAME,
  PONG_FRAME,
  publicSpectatorView,
  readFrame,
  rebuildHistory,
  roomChannel,
  SPECTATE_CLOSE,
  STANDARD_SETUP,
  TOO_MANY_SOCKETS_CLOSE,
  dayOf,
  type GameServerMessage,
  type PlayerView,
  type RecordedInput,
} from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore } from "../src/accountStore.ts";
import { MAX_SOCKETS_PER_IP } from "../src/rateLimit.ts";
import { MAX_SPECTATORS, SPECTATOR_CAMERA_KEY } from "../src/spectatorFeed.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { issueTicket } from "../src/staffStore.ts";
import { FakeConnection, FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { asRoom, connected, gameOf, HOUR, newRoom, send, type Conn, type Room } from "./gameRoomHarness.ts";
import { migratedDatabase } from "./sqliteD1.ts";

vi.mock("partyserver", () => ({ Server: FakeServer }));

/** Eight 3-hour cycles. */
const DELAY = 24 * HOUR;
const START = Date.UTC(2026, 11, 25, 1);
const OPEN = { SPECTATE_WITHOUT_LOGIN: "true" };

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => void vi.useRealTimers());

let sockets = 0;
/** Opens a spectator's socket, once `onConnect` has finished. */
async function spectate(room: Room, { ip, cookie, id = `s-${sockets++}` }: { ip?: string; cookie?: string; id?: string } = {}): Promise<Conn> {
  const conn: Conn = new FakeConnection(id);
  (room as unknown as FakeServer).connections.add(conn as never);
  const headers = { "CF-Connecting-IP": ip ?? `ip-${id}`, ...(cookie && { Cookie: cookie }) };
  await room.onConnect(conn as never, { request: new Request("http://x/parties/game-room/r?spectate=1", { headers }) } as never);
  return conn;
}

const messages = (c: Conn) => c.messages<GameServerMessage>();
const statuses = (c: Conn) => messages(c).flatMap((m) => (m.type === "spectator" ? [m.status] : []));
const errors = (c: Conn) => messages(c).flatMap((m) => (m.type === "error" ? [m.message] : []));
const views = (c: Conn) => messages(c).filter((m) => m.type === "view" || m.type === "viewDiff");
const record = (storage: FakeStorage) => [...storage.data].filter(([k]) => k.startsWith("input:")).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v as RecordedInput);

function seen(c: Conn): PlayerView | null {
  let state = INITIAL_LIVE_VIEW;
  for (const m of views(c)) {
    const res = applyLiveView(state, m as never);
    if (res.kind !== "view") throw new Error(`Didn't apply: ${res.kind}`);
    state = res.state;
  }
  return state.view;
}

/** What people wrote (a new ship also has a system line). */
const said = (c: Conn) => seen(c)!.chat.map((m) => m.text).filter(Boolean);

/** Runs the spectators' timers up to `at`. */
const until = (at: number) => vi.advanceTimersByTimeAsync(at - Date.now());

/** A ship of 8 in one room; `say` posts in its room chat at `at`, as p0. */
async function ship(env: Record<string, string> = OPEN) {
  const { room, storage } = await newRoom(3, new FakeStorage(), env);
  const here = gameOf(room).players[0]!.room;
  // One socket per room, so a long chat doesn't pile up connections that all get views.
  const speakers = new Map<Room, Conn>();
  const say = async (text: string, at: number, on: Room = room) => {
    vi.setSystemTime(at);
    if (!speakers.has(on)) speakers.set(on, await connected(on, "tok0"));
    await send(on, speakers.get(on)!, { type: "chat", channel: roomChannel(here), text });
  };
  return { room, storage, here, say };
}

describe("the delay", () => {
  it("sends each event when it is exactly eight cycles old, never before", async () => {
    const { room, say } = await ship();
    await say("alpha", START + 1000);
    await say("bravo", START + 5000);
    await say("charlie", START + 9000);

    vi.setSystemTime(START + DELAY + 4999);
    const s = await spectate(room);
    expect(statuses(s)).toEqual(["watching"]);
    expect(said(s)).toContain("alpha");
    expect(s.sent.join()).not.toMatch(/bravo|charlie/);

    await until(START + DELAY + 5000);
    expect(s.sent.join()).toContain("bravo");
    expect(messages(s).at(-1)!.type).toBe("viewDiff");
    await until(START + DELAY + 8999);
    expect(s.sent.join()).not.toContain("charlie");
    await until(START + DELAY + 9000);
    expect(s.sent.join()).toContain("charlie");
  });

  it("shows what the record says the ship was, across cycles", async () => {
    const { room, storage, here, say } = await ship();
    for (let i = 0; i < 6; i++) {
      await say(`line ${i}`, START + i * HOUR + 1000);
      await room.onAlarm();
    }
    const entries = record(storage);
    expect(entries.some((r) => r.input.type === "cycle")).toBe(true);
    const frames = rebuildHistory(entries.map((r) => r.history!));
    const at = (time: number) => publicSpectatorView(readFrame(frames[entries.findLastIndex((r) => r.at <= time - DELAY)]!), here);
    vi.setSystemTime(START + DELAY + HOUR);
    const stayed = await spectate(room);
    for (const { at: when } of entries.filter((r) => r.at > START + HOUR)) {
      await until(when + DELAY);
      const expected = JSON.parse(JSON.stringify(at(Date.now())));
      expect(seen(stayed)).toEqual(expected);
      const fresh = await spectate(room);
      expect(seen(fresh)).toEqual(expected);
      await room.onClose(fresh as never);
    }
  });

  it("has nothing for a ship younger than eight cycles, then starts on its own", async () => {
    const { room, say } = await ship();
    await say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 999);
    const s = await spectate(room);
    expect(messages(s)).toEqual([
      { type: "build", version: "test", release: null },
      { type: "spectator", status: "too_young", delayMs: DELAY },
    ]);
    await until(START + DELAY + 1000);
    expect(statuses(s)).toEqual(["too_young", "watching"]);
    expect(seen(s)).not.toBeNull();
  });

  it("uses the ship's own cycle length", async () => {
    const { room, say } = await ship({ ...OPEN, CYCLE_SECONDS: "10" });
    await say("alpha", START + 1000);
    await say("bravo", START + 2000);
    vi.setSystemTime(START + 81_999);
    const s = await spectate(room);
    expect(said(s)).toEqual(["alpha"]);
  });

  it("is on time when the whole delay is shorter than its longest sleep", async () => {
    const { room, say } = await ship({ ...OPEN, CYCLE_SECONDS: "5" });
    await say("alpha", START + 1000);
    vi.setSystemTime(START + 41_000);
    const s = await spectate(room);
    // Recorded once the feed has nothing left to wait for.
    await say("bravo", START + 42_000);
    await until(START + 81_999);
    expect(s.sent.join()).not.toContain("bravo");
    await until(START + 82_000);
    expect(s.sent.join()).toContain("bravo");
  });

  it("dates the view by the delayed clock", async () => {
    const { room, say } = await ship();
    await say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 2000);
    const s = await spectate(room);
    expect(views(s)[0]).toMatchObject({ now: START + 2000, nextCycleAt: START + 2 * HOUR, cheatsAllowed: false, botSpawning: false });
  });

  it("stays delayed after a restart, and keeps the camera", async () => {
    const { room, storage, say } = await ship();
    await say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 2000);
    await spectate(room);
    const camera = storage.data.get(SPECTATOR_CAMERA_KEY);
    expect(camera).toMatchObject({ since: START + 2000 });

    const revived = asRoom(storage, OPEN);
    await revived.onStart();
    // Its first input carries a fresh full copy of the present: the feed must not start from that one.
    await say("bravo", START + DELAY + 3000, revived);
    const s = await spectate(revived);
    expect(said(s)).toEqual(["alpha"]);
    expect(s.sent.join()).not.toContain("bravo");
    expect(storage.data.get(SPECTATOR_CAMERA_KEY)).toEqual(camera);
  });

  it("picks the camera again if the stored one is from after the delayed state", async () => {
    const { room, storage, say } = await ship();
    await say("alpha", START + 1000);
    const revived = asRoom(storage, OPEN);
    await revived.onStart();
    storage.data.set(SPECTATOR_CAMERA_KEY, { room: gameOf(room).players[0]!.room, since: START + 12 * HOUR });
    vi.setSystemTime(START + DELAY + 2000);
    await spectate(revived);
    expect(storage.data.get(SPECTATOR_CAMERA_KEY)).toMatchObject({ since: START + 2000 });
  });

  it("reads frames an older build recorded, once the diffs are applied", async () => {
    const { room, storage, say } = await ship();
    await say("alpha", START + 1000);
    await say("bravo", START + 2000);
    // As a build before STATE_VERSION 129 stored it: the stacking statuses each in a field of their own.
    const key = [...storage.data.keys()].filter((k) => k.startsWith("input:")).sort()[0]!;
    const { history } = storage.data.get(key) as { history: { base: { players: Record<string, unknown>[] }; build: { stateVersion: number } } };
    for (const p of history.base.players) delete p.statusStacks;
    history.base.players[0]!.coldBloodStacks = 2;
    history.build.stateVersion = 128;
    vi.setSystemTime(START + DELAY + 2000);
    expect(said(await spectate(room))).toEqual(["alpha", "bravo"]);
  });
});

describe("the day on the public list (#846)", () => {
  it("is the delayed one, null before eight cycles, and turns only once the new day is eight cycles old", async () => {
    const { room, storage, say } = await ship();
    await say("alpha", START + 1000);
    expect(await room.spectatorDay()).toBeNull();
    let turned = 0;
    for (let i = 1; !turned; i++) {
      vi.setSystemTime(START + i * HOUR);
      await room.onAlarm();
      if (dayOf(gameOf(room)).day === 2) turned = record(storage).at(-1)!.at;
    }
    vi.setSystemTime(turned + DELAY - 60_000);
    expect(await room.spectatorDay()).toBe(1);
    vi.setSystemTime(turned + DELAY - 1);
    expect(await room.spectatorDay()).toBe(1);
    // The answer is kept for up to a minute, so it can be late, never early.
    vi.setSystemTime(turned + DELAY + 60_000);
    expect(await room.spectatorDay()).toBe(2);
    expect(await asRoom(storage, OPEN).spectatorDay()).toBeNull();
    const revived = asRoom(storage, OPEN);
    await revived.onStart();
    expect(await revived.spectatorDay()).toBe(2);
  });

  it("is null for single player, a room with no ship, a retired ship and an unreadable record", async () => {
    const solo = asRoom(new FakeStorage(), OPEN);
    await solo.setupSinglePlayer("Ann", "chao");
    vi.setSystemTime(START + 2 * DELAY);
    expect(await solo.spectatorDay()).toBeNull();
    expect(await asRoom(new FakeStorage(), OPEN).spectatorDay()).toBeNull();

    vi.setSystemTime(START);
    const { room, storage, say } = await ship();
    await say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 1000);
    expect(await room.spectatorDay()).toBe(1);
    await room.staffRetire();
    expect(await room.spectatorDay()).toBeNull();

    const broken = await ship();
    await broken.say("alpha", START + DELAY + 2000);
    for (const [key, value] of broken.storage.data) if (key.startsWith("input:")) delete (value as RecordedInput).history;
    vi.setSystemTime(START + 2 * DELAY + 3000);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await broken.room.spectatorDay()).toBeNull();
    expect(warn.mock.calls.join()).toContain("spectator_feed_failed");
    warn.mockRestore();
    expect(storage.data.size).toBeGreaterThan(0);
  });
});

describe("the camera", () => {
  it("says so when no room has two people, and sends a whole view once one does", async () => {
    const { room, say } = await ship();
    const game = gameOf(room);
    const rooms = Object.keys(game.config.rooms);
    const home = game.players.map((p) => p.room);
    game.players.forEach((p, i) => (p.room = rooms[i]!));
    // The room's first entry copies the state as it is before the input.
    vi.setSystemTime(START + 1000);
    await send(room, await connected(room, "tok0"), { type: "chat", channel: "global", text: "alone" });
    gameOf(room).players.forEach((p, i) => (p.room = home[i]!));
    await say("together", START + 2000);

    vi.setSystemTime(START + DELAY + 1000);
    const s = await spectate(room);
    expect(statuses(s)).toEqual(["no_room"]);
    expect(views(s)).toEqual([]);
    await until(START + DELAY + 2000);
    expect(statuses(s)).toEqual(["no_room", "watching"]);
    expect(messages(s).at(-1)!.type).toBe("view");
  });

  it("never sends the counts that break its ties", async () => {
    const { room, here, say } = await ship();
    await say("alpha", START + 1000);
    for (let i = 0; i < 4; i++) await say(`later ${i}`, START + (i + 1) * HOUR);
    vi.setSystemTime(START + DELAY + 1000);
    const s = await spectate(room);
    expect(gameOf(room).chatSeq[roomChannel(here)]).toBe(5);
    expect(seen(s)!.chatCounts[roomChannel(here)]).toBe(1);
    expect(s.sent.join()).not.toMatch(/chatAhead|chatSeq|later/);
  });
});

describe("who can watch", () => {
  it("needs a signed-in account when the setting is missing", async () => {
    const db = migratedDatabase();
    const { room, say } = await ship({ DB: db as never });
    await say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 1000);
    const signedOut = await spectate(room);
    expect(signedOut.closed).toEqual({ code: SPECTATE_CLOSE, reason: "sign_in_required" });
    expect(signedOut.sent).toEqual([]);
    expect((await spectate(room, { cookie: "__Host-mush2_session=made-up" })).closed?.reason).toBe("sign_in_required");

    const store = new AccountStore(db);
    const created = await store.createAccount("Ann", "dev", "ann", Date.now());
    if (!created.ok) throw new Error(created.reason);
    const session = await store.createSession(created.account.id, Date.now() + HOUR);
    const signedIn = await spectate(room, { cookie: `__Host-mush2_session=${session}` });
    expect(signedIn.closed).toBeNull();
    expect(seen(signedIn)).not.toBeNull();
  });

  it("refuses an account with a living character on the ship, and lets it watch once dead", async () => {
    const db = migratedDatabase();
    const room = asRoom(new FakeStorage(), { ...OPEN, DB: db as never });
    const store = new AccountStore(db);
    const created = await store.createAccount("Ann", "dev", "ann", Date.now());
    if (!created.ok) throw new Error(created.reason);
    const cookie = `__Host-mush2_session=${await store.createSession(created.account.id, Date.now() + HOUR)}`;
    await room.join("Ann", "chao", STANDARD_SETUP, { accountId: created.account.id, sessionKey: "k" });
    expect((await spectate(room, { cookie })).closed).toEqual({ code: SPECTATE_CLOSE, reason: "aboard" });
    gameOf(room).players[0]!.alive = false;
    expect((await spectate(room, { cookie })).closed).toBeNull();
  });

  it("cuts an account off when it joins the ship it is watching, and nobody else", async () => {
    const db = migratedDatabase();
    const room = asRoom(new FakeStorage(), { ...OPEN, DB: db as never });
    const store = new AccountStore(db);
    const account = async (name: string) => {
      const created = await store.createAccount(name, "dev", name, Date.now());
      if (!created.ok) throw new Error(created.reason);
      return { id: created.account.id, cookie: `__Host-mush2_session=${await store.createSession(created.account.id, Date.now() + HOUR)}` };
    };
    const [ann, bob, cyd] = [await account("Ann"), await account("Bob"), await account("Cyd")];
    await room.join("Ann", "chao", STANDARD_SETUP, { accountId: ann.id, sessionKey: "a" });
    const [first, second] = [await spectate(room, { cookie: bob.cookie }), await spectate(room, { cookie: bob.cookie })];
    const others = [await spectate(room, { cookie: cyd.cookie }), await spectate(room)];
    expect(first.closed).toBeNull();
    // A refused join changes nothing.
    expect((await room.join("Bob", "chao", STANDARD_SETUP, { accountId: bob.id, sessionKey: "b" })).ok).toBe(false);
    expect(first.closed).toBeNull();
    expect((await room.join("Bob", "random", STANDARD_SETUP, { accountId: bob.id, sessionKey: "b" })).ok).toBe(true);
    for (const s of [first, second]) expect(s.closed).toEqual({ code: SPECTATE_CLOSE, reason: "aboard" });
    for (const s of others) expect(s.closed).toBeNull();
  });

  it("refuses a site-banned account, not a game-banned one", async () => {
    const db = migratedDatabase();
    const { room } = await ship({ DB: db as never });
    const store = new AccountStore(db);
    const [ann, mod] = [await store.createAccount("Ann", "dev", "ann", Date.now()), await store.createAccount("Mod", "dev", "mod", Date.now())];
    if (!ann.ok || !mod.ok) throw new Error("No account");
    const cookie = `__Host-mush2_session=${await store.createSession(ann.account.id, Date.now() + HOUR)}`;
    const ban = async (kind: "game_ban" | "site_ban") => {
      const res = await new SanctionStore(db as never).issueSanction(issueTicket(mod.account.id, "sanction", Date.now()), { accountId: ann.account.id, kind, ruleCode: "people", durationMs: null });
      expect(res.ok).toBe(true);
    };
    await ban("game_ban");
    expect((await spectate(room, { cookie })).closed).toBeNull();
    await ban("site_ban");
    const banned = await spectate(room, { cookie });
    expect(banned.closed).toEqual({ code: SPECTATE_CLOSE, reason: "site_banned" });
    expect(banned.sent).toEqual([]);
  });

  it("refuses single player and a room with no ship", async () => {
    const solo = asRoom(new FakeStorage(), OPEN);
    await solo.setupSinglePlayer("Ann", "chao");
    expect((await spectate(solo)).closed).toEqual({ code: SPECTATE_CLOSE, reason: "stopped" });
    expect((await spectate(asRoom(new FakeStorage(), OPEN))).closed).toEqual({ code: SPECTATE_CLOSE, reason: "stopped" });
  });
});

describe("read-only", () => {
  async function watching() {
    const s = await ship();
    await s.say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 1000);
    return { ...s, conn: await spectate(s.room) };
  }

  it("refuses everything but a ping, a resync and a page", async () => {
    const { room, storage, here, conn } = await watching();
    const inputs = record(storage).length;
    const game = gameOf(room);
    for (const msg of [
      { type: "chat", channel: roomChannel(here), text: "hi" },
      { type: "walk", x: 1, y: 1, sitting: false },
      { type: "watch", target: "p1" },
      { type: "chatSearch", query: "alpha" },
      { type: "chatExport", channel: roomChannel(here) },
      { type: "leaveShip" },
    ]) {
      await send(room, conn, msg);
      await until(Date.now() + 200);
    }
    expect(errors(conn)).toEqual(Array(6).fill("spectator_read_only"));
    await send(room, conn, { type: "leaveShip", reqId: "r1" });
    expect(messages(conn).at(-1)).toEqual({ type: "ack", id: "r1", error: "spectator_read_only" });
    await send(room, conn, "junk");
    expect(errors(conn).at(-1)).toBe("malformed_message");
    expect(record(storage)).toHaveLength(inputs);
    expect(gameOf(room)).toBe(game);

    await send(room, conn, PING_FRAME);
    expect(conn.sent.at(-1)).toBe(PONG_FRAME);
    await send(room, conn, { type: "resync" });
    expect(messages(conn).at(-1)!.type).toBe("view");
  });

  it("gets nothing the live game sends, and players get nothing about it", async () => {
    const { room, conn, say } = await watching();
    const player = await connected(room, "tok1");
    const before = conn.sent.length;
    const heard = player.sent.length;
    const other = await spectate(room);
    expect(player.sent).toHaveLength(heard);
    await say("live now", START + DELAY + 1500);
    expect(player.sent.length).toBeGreaterThan(heard);
    expect(conn.sent).toHaveLength(before);
    // Its own count: nothing tells it another was here first.
    expect(views(other)[0]).toMatchObject({ seq: 1 });
  });

  it("isn't marked seen when a cycle ends", async () => {
    const { room, storage } = await watching();
    for (const c of (room as unknown as FakeServer).getConnections()) if (c.id.startsWith("c-")) c.close();
    await room.onAlarm();
    const cycles = record(storage).filter((r) => r.input.type === "cycle");
    expect(cycles.length).toBeGreaterThan(0);
    for (const { input } of cycles) expect(input).not.toHaveProperty("seen");
  });

  it("answers older pages from the delayed state only", async () => {
    const { room, storage, here, say } = await ship();
    const channel = roomChannel(here);
    for (let i = 0; i < 2 * CHAT_PAGE + 10; i++) await say(`old ${i}`, START + (i + 1) * 3000);
    const seenAt = Date.now();
    // Sealed since: the delayed state still holds page 1, and hasn't begun page 3.
    for (let i = 0; i < 2 * CHAT_PAGE; i++) await say(`new ${i}`, seenAt + (i + 1) * 3000);
    expect(storage.data.has(chatPageKey(channel, 2))).toBe(true);
    vi.setSystemTime(seenAt + DELAY);
    const s = await spectate(room);
    const page = async (n: number, of: string = channel) => {
      await send(room, s, { type: "chatPage", channel: of, page: n });
      const last = messages(s).at(-1)!;
      return last.type === "chatPage" ? last.messages.map((m) => m.text) : last;
    };
    expect(await page(0)).toEqual(Array.from({ length: CHAT_PAGE }, (_, i) => `old ${i}`));
    expect(await page(2)).toEqual(Array.from({ length: 10 }, (_, i) => `old ${2 * CHAT_PAGE + i}`));
    const refused = { type: "error", message: "chat_page_unavailable" };
    expect(await page(3)).toEqual(refused);
    expect(await page(0, "mush")).toEqual(refused);
    expect(s.sent.join()).not.toContain("new ");
    await page(0);
    expect(await page(0)).toEqual({ type: "error", message: "too_many_messages" });
  });
});

describe("limits and ending", () => {
  it("caps spectators per address and per ship, apart from the players", async () => {
    const { room } = await ship();
    for (let i = 0; i < MAX_SOCKETS_PER_IP; i++) expect((await spectate(room, { ip: "ip-c-tok0" })).closed).toBeNull();
    expect((await spectate(room, { ip: "ip-c-tok0" })).closed?.code).toBe(TOO_MANY_SOCKETS_CLOSE);
    for (let i = MAX_SOCKETS_PER_IP; i < MAX_SPECTATORS; i++) await spectate(room);
    const over = await spectate(room);
    expect(over.closed).toEqual({ code: SPECTATE_CLOSE, reason: "full" });
    expect((await spectate(room, { id: "s-shared" })).closed?.reason).toBe("full");
    // The same address, a full spectator list: the player still gets in.
    expect((await connected(room, "tok0")).closed).toBeNull();
    const first = [...(room as unknown as FakeServer).getConnections()][0]!;
    first.close();
    await room.onClose(first as never);
    expect((await spectate(room)).closed).toBeNull();
  });

  it("counts sockets that share a connection id apart", async () => {
    const { room } = await ship();
    // The Worker gives each socket its own id (connectionId.ts); the caps don't rely on it.
    for (let i = 0; i < MAX_SOCKETS_PER_IP; i++) expect((await spectate(room, { id: "same", ip: "one" })).closed).toBeNull();
    expect((await spectate(room, { id: "same", ip: "one" })).closed?.code).toBe(TOO_MANY_SOCKETS_CLOSE);
  });

  it("stops when the game ends, pointing to the replay, or just stops for a retired ship", async () => {
    const ended = await ship();
    const s = await spectate(ended.room);
    const game = gameOf(ended.room);
    // Fires take the last of the hull at the next cycle.
    game.ship.hull = 1;
    game.fires.push(...Object.keys(game.config.rooms));
    vi.setSystemTime(START + 2 * HOUR);
    await ended.room.onAlarm();
    expect(gameOf(ended.room).phase).toBe("ended");
    expect(s.closed).toEqual({ code: SPECTATE_CLOSE, reason: "ended" });
    expect((await spectate(ended.room)).closed?.reason).toBe("ended");

    const retired = await ship();
    const r = await spectate(retired.room);
    expect(await retired.room.staffRetire()).toBe("retired");
    expect(r.closed).toEqual({ code: SPECTATE_CLOSE, reason: "stopped" });
    expect((await spectate(retired.room)).closed?.reason).toBe("stopped");
  });

  it("closes only the spectators when the feed fails, and the game goes on", async () => {
    const { room, storage, say } = await ship();
    await say("alpha", START + 1000);
    for (const [key, value] of storage.data) if (key.startsWith("input:")) delete (value as RecordedInput).history;
    vi.setSystemTime(START + DELAY + 1000);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const s = await spectate(room);
    expect(s.closed).toEqual({ code: SPECTATE_CLOSE, reason: "unavailable" });
    expect(warn.mock.calls.join()).toContain("spectator_feed_failed");
    warn.mockRestore();
    const inputs = record(storage).length;
    await say("bravo", START + DELAY + 5000);
    expect(record(storage).length).toBeGreaterThan(inputs);
  });

  it("keeps no timer and no state once nobody watches", async () => {
    const { room, say } = await ship();
    await say("alpha", START + 1000);
    vi.setSystemTime(START + DELAY + 1000);
    const s = await spectate(room);
    const timers = vi.getTimerCount();
    s.close();
    await room.onClose(s as never);
    expect(vi.getTimerCount()).toBe(timers - 1);
    expect((room as unknown as { spectators: { frame: unknown } }).spectators.frame).toBeNull();
  });

  it("launches for a real joiner while someone waits", async () => {
    const room = asRoom(new FakeStorage(), OPEN);
    await room.join("Ann", "chao", STANDARD_SETUP);
    vi.setSystemTime(START + DELAY + 1000);
    // One person aboard: no room to show.
    expect(statuses(await spectate(room))).toEqual(["no_room"]);
  });
});
