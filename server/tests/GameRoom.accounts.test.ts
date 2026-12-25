import {
  CHAT_CHANNELS,
  STATE_VERSION,
  legalIn,
  rebuildGame,
  resolveConfig,
  STANDARD_SETUP,
  type ConfigOverrides,
  type GameState,
  type GameSetup,
  type RecordedInput,
  type CharacterId,
  type ReplayModeration,
  replayKeys,
} from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import { STANDING_CLOSE } from "@mush2/shared";
import { AccountStore, type SqlDatabase, type SqlStatement } from "../src/accountStore.ts";
import { GameStore } from "../src/gameStore.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { ShipStore } from "../src/shipStore.ts";
import { issueTicket } from "../src/staffStore.ts";
import { holderAt } from "../src/seatHolders.ts";
import { SWEEP_GRACE_MS, sweepRunning, sweepShips } from "../src/shipSweep.ts";
import { FakeR2Bucket, FakeServer, FakeStorage, seats, tokensFor } from "../src/testing/fakes.ts";
import { migratedDatabase } from "./sqliteD1.ts";
import {
  GameRoom,
  JOIN_COOLDOWN_MS,
  asRoom,
  newRoom,
  connect,
  connected,
  gameOf,
  send,
  lastMsg,
  lastView,
} from "./gameRoomHarness.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

describe("GameRoom accounts (#285)", () => {
  /** A ship with Ann and Bob aboard, each from a signed-in account, and their rows in D1 as the matchmaker writes them. */
  async function shipWithAccounts() {
    const db = migratedDatabase();
    const store = new AccountStore(db);
    const storage = new FakeStorage();
    const room = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: db } as never);
    const ids: string[] = [];
    const tokens: string[] = [];
    for (const [name, character] of [["Ann", "chao"], ["Bob", "chun"]] as const) {
      const created = await store.createAccount(name, "dev", name, Date.now());
      if (!created.ok) throw new Error(created.reason);
      ids.push(created.account.id);
      await store.boardShip(created.account.id, "test-room", Date.now() - 1000);
      const joined = await room.join(name, character, STANDARD_SETUP, { accountId: created.account.id, sessionKey: `session-${name}` });
      if (!joined.ok) throw new Error(joined.error);
      tokens.push(joined.token);
    }
    const game = () => (room as unknown as { game: GameState }).game;
    return { room, db, store, storage, ids, tokens, game };
  }

  it("stores each seat's account beside the game, never in it or a view", async () => {
    const { room, storage, ids, tokens } = await shipWithAccounts();
    const stored = storage.data.get("game") as { game: unknown; accounts: Record<string, string> };
    expect(stored.accounts).toEqual({ p0: ids[0], p1: ids[1] });
    expect(JSON.stringify(stored.game)).not.toContain(ids[0]);
    expect(JSON.stringify([...storage.data.entries()].filter(([k]) => k.startsWith("input:")))).not.toContain(ids[0]);
    const c = connect(room, tokens[0]!);
    expect(c.sent.join()).not.toContain(ids[0]);
    expect(c.sent.join()).not.toContain(ids[1]);
    // The name at the time is the seat's name, hidden from the crew until the end screen (viewFor).
    expect(c.sent.join()).not.toContain("Bob");
  });

  it("resumes an aboard account with a new token, and lists who is aboard", async () => {
    const { room, ids } = await shipWithAccounts();
    const resumed = await room.resume(ids[0]!, "session-phone");
    if (!resumed.ok) throw new Error("not resumed");
    expect(lastView(await connected(room, resumed.token))).toMatchObject({ you: { id: "p0" } });
    expect(await room.resume("someone-else", "s")).toEqual({ ok: false });
    expect(room.seatAccounts().sort()).toEqual([...ids].sort());
  });

  it("keeps a dead player aboard to resume and read the graveyard, until they submit post-game (#630)", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    game().preselection = false;
    game().players.find((p) => p.id === "p0")!.alive = false;
    const bob = connect(room, tokens[1]!);
    await send(room, bob, { type: "chat", channel: "global", text: "hello" });
    expect(await store.currentShip(ids[0]!)).toBe("test-room");
    expect(room.seatAccounts().sort()).toEqual([...ids].sort());
    const resumed = await room.resume(ids[0]!, "session-phone");
    if (!resumed.ok) throw new Error("not resumed");
    const phone = await connected(room, resumed.token);
    expect(lastView(phone)).toMatchObject({ you: { id: "p0", alive: false } });
    expect(lastView(phone).readChannels).toContain("graveyard");
    // Leave ship is refused for the dead after selection; submitting post-game frees them (#630).
    await send(room, phone, { type: "leaveShip" });
    expect(lastMsg(phone)).toEqual({ type: "error", message: "cant_leave_ship" });
    expect(phone.closed).toBeNull();
    await send(room, phone, { type: "postGame", commentary: "Good game!", upvotes: ["p1"] });
    expect(phone.closed?.code).toBe(4001);
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await room.resume(ids[0]!, "s")).toEqual({ ok: false });
    expect(room.seatAccounts()).toEqual([ids[1]]);
    // Leaving after dying starts no join cooldown (#627).
    expect(await store.joinCooldownUntil(ids[0]!, Date.now())).toBeNull();
  });

  it("lets a dead player leave a single-player ship with Leave ship, which has no post-game (#630)", async () => {
    const room = asRoom(new FakeStorage());
    const token = await room.setupSinglePlayer("Ann", "chao");
    gameOf(room).preselection = false;
    gameOf(room).players[0]!.alive = false;
    const c = connect(room, token);
    await send(room, c, { type: "leaveShip" });
    expect(c.closed?.code).toBe(4001);
  });

  it("holds multiplayer players aboard an ended ship until they submit post-game, and frees each on submit (#631)", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    game().preselection = false;
    game().phase = "ended";
    game().winner = "humans";
    game().ending = "sol";
    await (room as unknown as { releaseAccounts(): Promise<void> }).releaseAccounts();

    // Both players stay held after the end, can resume to the post-game page, and the daily sweep keeps their rows.
    expect(await store.currentShip(ids[0]!)).toBe("test-room");
    expect(await store.currentShip(ids[1]!)).toBe("test-room");
    expect(room.seatAccounts().sort()).toEqual([...ids].sort());
    expect(await sweepShips(store, async () => room.seatAccounts(), Date.now() + SWEEP_GRACE_MS + 1)).toBe(0);

    const resumedAnn = await room.resume(ids[0]!, "session-phone");
    if (!resumedAnn.ok) throw new Error("Ann not resumed on ended ship");
    const ann = await connected(room, resumedAnn.token);
    expect(lastView(ann).phase).toBe("ended");
    expect(ann.messages().some((m) => (m as { type: string }).type === "postGame")).toBe(true);
    const bob = connect(room, tokens[1]!);

    // An empty submission frees Ann at once (4001 close, D1 row closed, no cooldown), while Bob stays held.
    await send(room, ann, { type: "postGame", commentary: "", upvotes: [] });
    expect(ann.closed?.code).toBe(4001);
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await room.resume(ids[0]!, "session-other")).toEqual({ ok: false });
    expect(await store.joinCooldownUntil(ids[0]!, Date.now())).toBeNull();
    expect(await store.boardShip(ids[0]!, "other-ship", Date.now())).not.toBe("already_aboard");

    expect(await store.currentShip(ids[1]!)).toBe("test-room");
    expect(room.seatAccounts()).toEqual([ids[1]]);
    expect(bob.closed).toBeNull();

    // Submitting frees Bob too.
    await send(room, bob, { type: "postGame", commentary: "gg", upvotes: ["p0"] });
    expect(bob.closed?.code).toBe(4001);
    expect(await store.currentShip(ids[1]!)).toBeNull();
    expect(room.seatAccounts()).toEqual([]);
  });

  it("48-hour reclaim frees anyone still held on an ended multiplayer ship (#631)", async () => {
    const { room, store, storage, ids, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as {
      env: Record<string, unknown>;
      archiver: {
        listed: boolean;
        replayReady: boolean;
        reclaim: { dueAt: number | null };
        recordFinished(): Promise<void>;
        copyReplay(): Promise<void>;
        reclaimStorage(): Promise<void>;
      };
    };
    inner.env.REPLAYS = new FakeR2Bucket();
    game().preselection = false;
    game().phase = "ended";
    game().winner = "humans";
    game().ending = "sol";
    await inner.archiver.recordFinished();
    await inner.archiver.copyReplay();
    expect(inner.archiver.listed).toBe(true);
    expect(inner.archiver.replayReady).toBe(true);

    // Ann submits, Bob never comes back.
    await send(room, connect(room, tokens[0]!), { type: "postGame", commentary: "", upvotes: [] });
    const bob = connect(room, tokens[1]!);
    expect(await store.currentShip(ids[1]!)).toBe("test-room");

    // If D1 fails during reclaim, storage is kept and reclaim retries.
    const spy = vi.spyOn(AccountStore.prototype, "endShip").mockRejectedValueOnce(new Error("D1 down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await inner.archiver.reclaimStorage();
      expect(storage.data.has("game")).toBe(true);
      expect(await store.currentShip(ids[1]!)).toBe("test-room");
      expect(bob.closed).toBeNull();
    } finally {
      spy.mockRestore();
      warn.mockRestore();
    }

    // Once D1 recovers, reclaim frees Bob, closes his socket, and wipes storage.
    await inner.archiver.reclaimStorage();
    expect(await store.currentShip(ids[1]!)).toBeNull();
    expect(bob.closed?.code).toBe(4001);
    expect([...storage.data.keys()]).toEqual(["reclaimed"]);
  });

  it("frees single-player accounts at once when the game ends (#631)", async () => {
    const db = migratedDatabase();
    const store = new AccountStore(db);
    const created = await store.createAccount("Solo", "dev", "Solo", Date.now());
    if (!created.ok) throw new Error(created.reason);
    const room = new GameRoom({ storage: new FakeStorage() } as never, { RULES_VERSION: "test", DB: db } as never);
    await room.setupSinglePlayer("Solo", "chao", "en", created.account.id);
    // Even if a row/aboard entry existed, ending single player releases it at once (no post-game hold).
    await store.boardShip(created.account.id, "test-room", Date.now());
    (room as unknown as { aboard: Record<string, string> }).aboard.p0 = created.account.id;
    gameOf(room).phase = "ended";
    await (room as unknown as { releaseAccounts(): Promise<void> }).releaseAccounts();
    expect(await store.currentShip(created.account.id)).toBeNull();
    expect(room.seatAccounts()).toEqual([]);
  });

  it("revokes only the signed-out session's tokens and closes its sockets", async () => {
    const { room, ids, tokens } = await shipWithAccounts();
    const resumed = await room.resume(ids[0]!, "session-phone");
    if (!resumed.ok) throw new Error("not resumed");
    const desk = await connected(room, tokens[0]!);
    const phone = await connected(room, resumed.token);
    const bob = await connected(room, tokens[1]!);
    await room.revokeSession("session-Ann");
    expect(desk.closed?.code).toBe(4001);
    expect(phone.closed).toBeNull();
    expect(bob.closed).toBeNull();
    expect(connect(room, tokens[0]!, "again").closed?.code).toBe(4001);
    expect(connect(room, resumed.token, "phone-again").closed).toBeNull();
  });

  /** A signed-in account boarding as the matchmaker does: its D1 row, then the join. */
  async function board(room: GameRoom, store: AccountStore, name: string, character: CharacterId) {
    const created = await store.createAccount(name, "dev", name, Date.now());
    if (!created.ok) throw new Error(created.reason);
    await store.boardShip(created.account.id, "test-room", Date.now());
    const joined = await room.join(name, character, STANDARD_SETUP, { accountId: created.account.id, sessionKey: `session-${name}` });
    if (!joined.ok) throw new Error(joined.error);
    return { id: created.account.id, token: joined.token, joined };
  }
  type Inner = { accounts: Record<string, string>; aboard: Record<string, string>; tokens: Record<string, string>; game: GameState };

  it("Leave ship in pre-selection (#529): the body stays unclaimed, the account is freed, its tokens go and its sockets close", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as Inner;
    const resumed = await room.resume(ids[0]!, "session-phone");
    if (!resumed.ok) throw new Error("not resumed");
    const ann = connect(room, tokens[0]!);
    const phone = connect(room, resumed.token);
    const bob = connect(room, tokens[1]!);
    const before = Date.now();
    await send(room, ann, { type: "leaveShip" });
    // Leaving in pre-selection starts the 5-minute join cooldown for that account only (#627).
    const until = await store.joinCooldownUntil(ids[0]!, before);
    expect(until).toBeGreaterThanOrEqual(before + JOIN_COOLDOWN_MS);
    expect(until).toBeLessThanOrEqual(Date.now() + JOIN_COOLDOWN_MS);
    expect(JOIN_COOLDOWN_MS).toBe(5 * 60_000);
    expect(await store.joinCooldownUntil(ids[1]!, before)).toBeNull();
    expect(await store.joinCooldownUntil(ids[0]!, until!)).toBeNull();
    expect(game().players.find((p) => p.id === "p0")).toMatchObject({ unclaimed: true, inactivity: "inactive", alive: true });
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await store.currentShip(ids[1]!)).toBe("test-room");
    expect([ann.closed?.code, phone.closed?.code, bob.closed]).toEqual([4001, 4001, null]);
    expect(connect(room, tokens[0]!, "again").closed?.code).toBe(4001);
    expect(await room.resume(ids[0]!, "s")).toEqual({ ok: false });
    expect(room.seatAccounts()).toEqual([ids[1]]);
    expect([inner.accounts.p0, inner.aboard.p0, Object.values(inner.tokens).includes("p0")]).toEqual([undefined, undefined, false]);
    // Bob sees the body unclaimed; the lobby offers its character again.
    expect(lastView(bob).players.find((p) => p.id === "p0")?.unclaimed).toBe(true);
    expect(room.status()).toMatchObject({ aboard: 1, taken: ["chun"], unclaimed: ["chao"] });
    // The account can board again.
    expect(await store.boardShip(ids[0]!, "other-room", Date.now())).not.toBe("already_aboard");
  });

  it("Leave ship in pre-selection on the local dev server (DEV_SERVER) starts no join cooldown", async () => {
    const { room, store, ids, tokens } = await shipWithAccounts();
    (room as unknown as { env: Record<string, string> }).env.DEV_SERVER = "true";
    const ann = connect(room, tokens[0]!);
    await send(room, ann, { type: "leaveShip" });
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await store.joinCooldownUntil(ids[0]!, Date.now())).toBeNull();
  });

  it("Leave ship closes the leaver out before waiting on D1, so a takeover meanwhile is left alone (#529)", async () => {
    const { room, store, tokens } = await shipWithAccounts();
    const inner = room as unknown as Inner;
    const cat = await store.createAccount("Cat", "dev", "Cat", Date.now());
    if (!cat.ok) throw new Error(cat.reason);
    let release = () => {};
    const waiting = new Promise<void>((resolve) => (release = resolve));
    const original = AccountStore.prototype.leaveShip;
    const spy = vi.spyOn(AccountStore.prototype, "leaveShip").mockImplementation(async function (this: AccountStore, ...args) {
      await waiting;
      return original.apply(this, args);
    });
    try {
      const ann = connect(room, tokens[0]!);
      const leaving = send(room, ann, { type: "leaveShip" });
      // D1 is held: the body is unclaimed and Ann is already out.
      await vi.waitFor(() => expect(spy).toHaveBeenCalled());
      expect(ann.closed?.code).toBe(4001);
      const seen = ann.sent.length;
      await store.boardShip(cat.account.id, "test-room", Date.now());
      const joined = await room.join("Cat", "chao", STANDARD_SETUP, { accountId: cat.account.id, sessionKey: "session-Cat" });
      if (!joined.ok) throw new Error(joined.error);
      release();
      await leaving;
      expect(ann.sent.length).toBe(seen);
      expect([inner.accounts.p0, inner.aboard.p0, inner.tokens[joined.token]]).toEqual([cat.account.id, cat.account.id, "p0"]);
      expect(connect(room, joined.token, "cat").closed).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("Leave ship after selection is refused, or with cheats frees the account without the rules seeing it", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    game().preselection = false;
    const ann = connect(room, tokens[0]!);
    await send(room, ann, { type: "leaveShip" });
    expect(lastMsg(ann)).toEqual({ type: "error", message: "cant_leave_ship" });
    expect(await store.currentShip(ids[0]!)).toBe("test-room");

    (room as unknown as { env: Record<string, string> }).env.ALLOW_CHEATS = "true";
    await send(room, ann, { type: "leaveShip" });
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(ann.closed?.code).toBe(4001);
    expect(game().players.find((p) => p.id === "p0")?.unclaimed).toBeUndefined();
  });

  it("takes over an unclaimed body (#529): the same seat, a new token, the new account aboard", async () => {
    const { room, store, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as Inner;
    await send(room, connect(room, tokens[0]!), { type: "leaveShip" });
    const players = game().players.length;
    const cat = await board(room, store, "Cat", "chao");
    expect(game().players).toHaveLength(players);
    expect(inner.tokens[cat.token]).toBe("p0");
    expect([inner.accounts.p0, inner.aboard.p0]).toEqual([cat.id, cat.id]);
    expect(await store.currentShip(cat.id)).toBe("test-room");
    expect(cat.joined).toMatchObject({ aboard: 2, taken: ["chao", "chun"], unclaimed: [] });
    const body = game().players.find((p) => p.id === "p0")!;
    expect([body.name, body.unclaimed, body.inactivity]).toEqual(["Cat", undefined, undefined]);
    // A claimed character still refuses.
    expect(await room.join("Dan", "chao", STANDARD_SETUP, { accountId: "dan", sessionKey: "s-dan" })).toEqual({ ok: false, error: "character_taken" });
    expect(inner.accounts.p0).toBe(cat.id);
    // Cat's first view is the seat's.
    const conn = await connected(room, cat.token);
    expect(lastView(conn).you.id).toBe("p0");
    expect(JSON.stringify(lastView(conn))).not.toMatch(/\bAnn\b/);
  });

  it("records who held the seat across a leave and a takeover, for moderation (#531, #529)", async () => {
    // Only Date is faked, to step past the chat rate limit's window.
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    try {
      const { room, store, storage, ids, tokens } = await shipWithAccounts();
      const inner = room as unknown as Inner & { env: Record<string, unknown>; persist(): Promise<void>; archiver: { copyReplay(): Promise<void>; recordFinished(): Promise<void> } };
      const bucket = new FakeR2Bucket();
      inner.env.REPLAYS = bucket;
      const nextSeq = () => (storage.data.get("game") as { inputs: number }).inputs;
      const say = async (conn: ReturnType<typeof connect>) => {
        const seq = nextSeq();
        await send(room, conn, { type: "chat", channel: CHAT_CHANNELS[0], text: "hello" });
        // Refused by moderation: kept as blocked text.
        await send(room, conn, { type: "chat", channel: CHAT_CHANNELS[0], text: "   " });
        for (let i = 0; i < 7; i++) await send(room, conn, { type: "chat", channel: CHAT_CHANNELS[0], text: `flood ${i}` });
        vi.setSystemTime(Date.now() + 5_000);
        return seq;
      };
      const ann = connect(room, tokens[0]!);
      const annChat = await say(ann);
      await send(room, ann, { type: "leaveShip" });
      vi.setSystemTime(Date.now() + 5_000);
      const takeoverSeq = nextSeq();
      const cat = await board(room, store, "Cat", "chao");
      const catChat = await say(connect(room, cat.token));

      expect(storage.data.get("account:p0")).toBe(ids[0]);
      expect(storage.data.get(`holder:${String(takeoverSeq).padStart(9, "0")}`)).toEqual({ seat: "p0", accountId: cat.id, at: expect.any(Number) });

      // The game ends with Cat in the seat.
      inner.game.preselection = false;
      inner.game.phase = "ended";
      inner.game.winner = "humans";
      inner.game.ending = "sol";
      await inner.persist();
      await inner.archiver.recordFinished();
      await inner.archiver.copyReplay();
      const mod = await bucket.json<ReplayModeration>(replayKeys.moderation("test-room"));
      expect(mod.holders.filter((h) => h.seat === "p0").map((h) => h.accountId)).toEqual([ids[0], cat.id]);
      expect([holderAt(mod.holders, "p0", { seq: annChat }), holderAt(mod.holders, "p0", { seq: catChat })]).toEqual([ids[0], cat.id]);
      expect(mod.blocked.filter((b) => b.by === "p0").map((b) => holderAt(mod.holders, b.by, { at: b.at }))).toEqual([ids[0], cat.id]);
      const limited = mod.rateLimited.filter((r) => r.seat === "p0");
      expect(limited.map((r) => r.accountId)).toEqual([ids[0], cat.id]);
      expect(limited.every((r) => r.count > 0)).toBe(true);

      const db = inner.env.DB as ReturnType<typeof migratedDatabase>;
      const rows = await db.prepare("SELECT seat, account_id AS accountId FROM game_players ORDER BY seat").all<{ seat: string; accountId: string | null }>();
      expect(rows.results).toEqual([
        { seat: "p0", accountId: cat.id },
        { seat: "p1", accountId: ids[1] },
      ]);
      // Ann's games (by account) don't include it.
      expect(rows.results.some((r) => r.accountId === ids[0])).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lists no account for a body still unclaimed when the game ends", async () => {
    const { room, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as Inner & { env: Record<string, unknown>; archiver: { recordFinished(): Promise<void> } };
    await send(room, connect(room, tokens[0]!), { type: "leaveShip" });
    game().preselection = false;
    game().phase = "ended";
    game().winner = "humans";
    game().ending = "sol";
    await inner.archiver.recordFinished();
    const db = (inner.env as { DB: ReturnType<typeof migratedDatabase> }).DB;
    const rows = await db.prepare("SELECT seat, account_id AS accountId FROM game_players ORDER BY seat").all<{ seat: string; accountId: string | null }>();
    expect(rows.results[0]).toEqual({ seat: "p0", accountId: null });
  });

  it("writes a second holder: entry when an account takes its own body back", async () => {
    const { room, store, storage, ids, tokens } = await shipWithAccounts();
    await send(room, connect(room, tokens[0]!), { type: "leaveShip" });
    await store.boardShip(ids[0]!, "test-room", Date.now());
    expect(await room.join("Ann", "chao", STANDARD_SETUP, { accountId: ids[0]!, sessionKey: "session-Ann" })).toMatchObject({ ok: true });
    const holders = [...storage.data].filter(([k]) => k.startsWith("holder:")).map(([, h]) => h);
    expect(holders).toEqual([{ seat: "p0", accountId: ids[0], at: expect.any(Number) }]);
    expect(storage.data.get("account:p0")).toBe(ids[0]);
  });

  it("records each seat's account for good: it outlives a rename and a dropped snapshot (#292)", async () => {
    const { storage, store, ids } = await shipWithAccounts();
    expect(await store.rename(ids[0]!, "Annie", Date.now())).toBe("ok");
    // A state version bump drops the snapshot (and its `accounts`); the record stays.
    (storage.data.get("game") as { version: number }).version = -1;
    const revived = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: migratedDatabase() } as never);
    await revived.onStart();
    expect(storage.data.has("game")).toBe(false);
    expect(storage.data.get("account:p0")).toBe(ids[0]);
    expect(storage.data.get("account:p1")).toBe(ids[1]);
    // The seat keeps the name at the time; the account leads to the current name and every rename.
    const joins = ([...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[]).filter((r) => r.input.type === "join");
    expect(joins[0]).toMatchObject({ input: { seat: { id: "p0", name: "Ann" } } });
    expect((await store.getAccount(storage.data.get("account:p0") as string))?.displayName).toBe("Annie");
    expect(await store.nameHistory(ids[0]!)).toMatchObject([{ oldName: "Ann", newName: "Annie" }]);
  });

  it("writes a holder: entry, not a new account:, when a seat that already has an account is joined (a takeover, #531)", async () => {
    const { room, storage, ids } = await shipWithAccounts();
    // No takeover yet (#529): the next seat (p2) is given a made-up first account, as if Ann had held it and left.
    storage.data.set("account:p2", ids[0]);
    const seq = (storage.data.get("game") as { inputs: number }).inputs;
    expect(await room.join("Cat", "frieda", STANDARD_SETUP, { accountId: "cat-account", sessionKey: "session-Cat" })).toMatchObject({ ok: true });
    expect(storage.data.get("account:p2")).toBe(ids[0]);
    expect(storage.data.get(`holder:${String(seq).padStart(9, "0")}`)).toEqual({ seat: "p2", accountId: "cat-account", at: expect.any(Number) });
    expect((storage.data.get(`input:${String(seq).padStart(9, "0")}`) as RecordedInput).input).toMatchObject({ type: "join", seat: { id: "p2" } });
  });

  it("copies who held each seat, and rate-limit hits per holder, to moderation.json (#531)", async () => {
    const { room, storage, ids, tokens } = await shipWithAccounts();
    const inner = room as unknown as { accounts: Record<string, string>; game: GameState; env: Record<string, unknown>; persist(): Promise<void>; archiver: { copyReplay(): Promise<void> } };
    const bucket = new FakeR2Bucket();
    inner.env.REPLAYS = bucket;
    const key = (seq: number) => String(seq).padStart(9, "0");
    const joins = [...(await storage.list({ prefix: "input:" })).entries()]
      .filter(([, r]) => (r as RecordedInput).input.type === "join")
      .map(([k, r]) => ({ seq: Number(k.slice("input:".length)), at: (r as RecordedInput).at }));
    const bob = connect(room, tokens[1]!);
    const flood = async () => {
      for (let i = 0; i < 7; i++) await send(room, bob, { type: "chat", channel: CHAT_CHANNELS[0], text: `hi ${i}` });
    };
    await flood();
    // No takeover yet (#529): Cat takes p1 over by hand, with the record entry the join would write.
    const takeoverSeq = (storage.data.get("game") as { inputs: number }).inputs - 1;
    storage.data.set(`holder:${key(takeoverSeq)}`, { seat: "p1", accountId: "cat", at: 12345 });
    inner.accounts.p1 = "cat";
    await flood();
    inner.game.phase = "ended";
    await inner.persist();
    await inner.archiver.copyReplay();
    const mod = await bucket.json<ReplayModeration>(replayKeys.moderation("test-room"));
    expect(mod.holders).toEqual([
      { seat: "p0", accountId: ids[0], fromSeq: joins[0]!.seq, at: joins[0]!.at },
      { seat: "p1", accountId: ids[1], fromSeq: joins[1]!.seq, at: joins[1]!.at },
      { seat: "p1", accountId: "cat", fromSeq: takeoverSeq, at: 12345 },
    ]);
    expect(mod.rateLimited).toEqual([
      { seat: "p1", accountId: ids[1], count: 2 },
      { seat: "p1", accountId: "cat", count: 7 },
    ]);
    // Moderator data only: nothing in the public chunks names an account.
    const chunks = [...bucket.objects.keys()].filter((k) => k !== replayKeys.moderation("test-room"));
    for (const k of chunks) expect(JSON.stringify(await bucket.json(k))).not.toContain(ids[1]);
  });

  it("writes no holder: entry in a normal game", async () => {
    const { storage } = await shipWithAccounts();
    expect([...storage.data.keys()].filter((k) => k.startsWith("holder:"))).toEqual([]);
  });

  it("records no account for a seat joined without one", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    expect(await room.join("Ann", "chao")).toMatchObject({ ok: true });
    expect([...storage.data.keys()].filter((k) => k.startsWith("account:"))).toEqual([]);
  });

  it("keeps a snapshot it can't read: refuses connections as unavailable and keeps its accounts aboard (#384)", async () => {
    for (const spoil of [
      (stored: { version: number }) => void (stored.version = STATE_VERSION + 1),
      (stored: { game: { players?: unknown } }) => void delete stored.game.players,
    ]) {
      const { storage, ids, tokens } = await shipWithAccounts();
      spoil(storage.data.get("game") as never);
      const before = structuredClone(storage.data);
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      for (const restart of [1, 2]) {
        const revived = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: migratedDatabase() } as never);
        await revived.onStart();
        expect(error).toHaveBeenCalledTimes(restart);
        expect(error.mock.lastCall?.[0]).toContain("UNAVAILABLE");
        // Nothing is deleted or rewritten.
        expect(storage.data, `restart ${restart}`).toEqual(before);
        expect(connect(revived, tokens[0]!).closed).toEqual({ code: 4002, reason: "Ship unavailable" });
        expect(await revived.resume(ids[0]!, "session-phone")).toEqual({ ok: false, unavailable: true });
        expect(() => revived.seatAccounts()).toThrow("unavailable");
        expect(await revived.join("Cy", "frieda")).toEqual({ ok: false, error: "ship_closed" });
        await expect(revived.setup(seats(3), tokensFor(3))).rejects.toThrow("already set up");
        expect(storage.data).toEqual(before);
      }
      error.mockRestore();
    }
  });

  it("staff-retires a ship it can't read only once confirmed, freeing its accounts with no record or replay (#353, #384)", async () => {
    const { db, store, storage, ids, tokens } = await shipWithAccounts();
    (storage.data.get("game") as { version: number }).version = STATE_VERSION + 1;
    const before = structuredClone(storage.data);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const unreadable = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: db } as never);
    await unreadable.onStart();
    error.mockRestore();
    const c = connect(unreadable, tokens[0]!);
    // Unconfirmed: nothing changes.
    expect(await unreadable.staffRetire()).toBe("unreadable");
    expect(storage.data).toEqual(before);
    expect(await store.currentShip(ids[0]!)).not.toBeNull();
    // Confirmed: the operator's retire, so the snapshot goes and the record stays.
    expect(await unreadable.staffRetire(true)).toBe("retired_unread");
    expect(storage.data.has("game")).toBe(false);
    expect([...storage.data.keys()].some((k) => k.startsWith("input:"))).toBe(true);
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await store.currentShip(ids[1]!)).toBeNull();
    expect(c.closed).not.toBeNull();
    expect(await unreadable.staffRetire(true)).toBe("not_found");
  });

  it("never staff-retires an unreadable single-player room (#353)", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    await room.setupSinglePlayer("Solo", "chun", "en");
    (storage.data.get("game") as { version: number }).version = STATE_VERSION + 1;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const unreadable = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: migratedDatabase() } as never);
    await unreadable.onStart();
    error.mockRestore();
    expect(await unreadable.staffRetire(true)).toBe("not_found");
    expect(storage.data.has("game")).toBe(true);
  });

  it("revokes a signed-out session's tokens in a snapshot it can't read, so they stay revoked once it can (#384)", async () => {
    const { storage, tokens } = await shipWithAccounts();
    const stored = storage.data.get("game") as { version: number };
    stored.version = STATE_VERSION + 1;
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const unreadable = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: migratedDatabase() } as never);
    await unreadable.onStart();
    await unreadable.revokeSession("session-Ann");
    error.mockRestore();
    // A later build reads it.
    (storage.data.get("game") as { version: number }).version = STATE_VERSION;
    const revived = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: migratedDatabase() } as never);
    await revived.onStart();
    expect(connect(revived, tokens[0]!).closed?.code).toBe(4001);
    expect(connect(revived, tokens[1]!, "bob").closed).toBeNull();
  });

  it("loads a readable snapshot as it was, and stamps this build on the history it records next (#384)", async () => {
    const { room, storage, ids } = await shipWithAccounts();
    const loaded = (room as unknown as { game: GameState }).game;
    const revived = new GameRoom({ storage } as never, { RULES_VERSION: "abc123", DB: migratedDatabase() } as never);
    await revived.onStart();
    expect((revived as unknown as { game: GameState }).game).toEqual(loaded);
    const resumed = await revived.resume(ids[0]!, "s");
    if (!resumed.ok) throw new Error("not resumed");
    await send(revived, connect(revived, resumed.token), { type: "chat", channel: CHAT_CHANNELS[0], text: "back" });
    const last = ([...(await storage.list({ prefix: "input:" })).values()] as RecordedInput[]).at(-1)!;
    expect(last.history).toMatchObject({ base: {}, build: { stateVersion: STATE_VERSION, rulesVersion: "abc123" } });
  });

  it("kick in pre-selection (#659): leaves the seat like Leave ship, with no join cooldown", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as Inner;
    const resumed = await room.resume(ids[0]!, "session-phone");
    if (!resumed.ok) throw new Error("not resumed");
    const ann = await connected(room, tokens[0]!);
    const phone = await connected(room, resumed.token);
    const bob = await connected(room, tokens[1]!);
    expect(await room.kick(ids[0]!)).toBe("kicked");
    expect(game().players.find((p) => p.id === "p0")).toMatchObject({ unclaimed: true, alive: true });
    expect([ann.closed?.code, phone.closed?.code, bob.closed]).toEqual([4001, 4001, null]);
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await store.joinCooldownUntil(ids[0]!, Date.now())).toBeNull();
    expect([inner.accounts.p0, inner.aboard.p0, Object.values(inner.tokens).includes("p0")]).toEqual([undefined, undefined, false]);
    expect(await room.resume(ids[0]!, "s")).toEqual({ ok: false });
    expect(room.status()).toMatchObject({ aboard: 1, unclaimed: ["chao"] });
    // Again: nothing more to do.
    expect(await room.kick(ids[0]!)).toBe("not_aboard");
  });

  it("kick for inactivity in pre-selection (#714): a cycle that leaves a body unclaimed frees its seat with no cooldown, and leaves a site notice", async () => {
    const { room, db, store, ids, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as Inner & { clockAct: (input: unknown) => Promise<string | null> };
    const bob = await connected(room, tokens[1]!);
    // The change into day 3, cycle 2, with Ann inactive since the cycle before.
    const g = game();
    g.cycle = 2 * g.config.cyclesPerDay + 1;
    Object.assign(g.players.find((p) => p.id === "p0")!, { inactivity: "inactive", inactiveFrom: g.cycle, lastSeenAt: 0 });
    expect(await inner.clockAct({ type: "cycle", at: Date.now(), seen: ["p1"] })).toBeNull();
    expect(game().players.find((p) => p.id === "p0")).toMatchObject({ unclaimed: true, alive: true });
    expect(bob.closed).toBeNull();
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await store.currentShip(ids[1]!)).toBe("test-room");
    expect(await store.joinCooldownUntil(ids[0]!, Date.now())).toBeNull();
    expect([inner.accounts.p0, inner.aboard.p0, Object.values(inner.tokens).includes("p0")]).toEqual([undefined, undefined, false]);
    expect(connect(room, tokens[0]!, "again").closed?.code).toBe(4001);
    expect(await room.resume(ids[0]!, "s")).toEqual({ ok: false });
    const notices = new NotificationStore(db);
    expect((await notices.list(ids[0]!)).map((n) => n.kind)).toEqual(["inactive_kick"]);
    expect(await notices.list(ids[1]!)).toEqual([]);
    expect(room.status()).toMatchObject({ aboard: 1, unclaimed: ["chao"] });
  });

  it("kick after selection (#659): quarantines the body the player plays (after a Transfer too) and keeps the record's account", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    const inner = room as unknown as Inner;
    game().preselection = false;
    // A Transfer: Ann's seat now plays Bob's body and Bob's seat Ann's.
    game().players.find((p) => p.id === "p0")!.mind = "p1";
    game().players.find((p) => p.id === "p1")!.mind = "p0";
    const resumed = await room.resume(ids[0]!, "session-phone");
    if (!resumed.ok) throw new Error("not resumed");
    const ann = await connected(room, tokens[0]!);
    const phone = await connected(room, resumed.token);
    const bob = await connected(room, tokens[1]!);
    expect(await room.kick(ids[0]!)).toBe("kicked");
    expect(game().players.find((p) => p.id === "p1")!.alive).toBe(false);
    expect(game().players.find((p) => p.id === "p0")!.alive).toBe(true);
    expect([ann.closed?.code, phone.closed?.code, bob.closed]).toEqual([4001, 4001, null]);
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await store.joinCooldownUntil(ids[0]!, Date.now())).toBeNull();
    // The record still names who played the seat; nothing lets them back in, not even to the graveyard.
    expect(inner.accounts.p0).toBe(ids[0]);
    expect(inner.aboard.p0).toBeUndefined();
    expect(Object.values(inner.tokens)).not.toContain("p0");
    expect(await room.resume(ids[0]!, "s")).toEqual({ ok: false });
    expect(connect(room, tokens[0]!, "again").closed?.code).toBe(4001);
    expect(room.seatAccounts()).toEqual([ids[1]]);
    expect(await room.kick(ids[0]!)).toBe("not_aboard");
  });

  it("kick frees a dead player still reading the graveyard, without a second death (#659)", async () => {
    const { room, store, ids, tokens, game } = await shipWithAccounts();
    game().preselection = false;
    game().players.find((p) => p.id === "p0")!.alive = false;
    const ann = await connected(room, tokens[0]!);
    expect(await room.kick(ids[0]!)).toBe("kicked");
    expect(ann.closed?.code).toBe(4001);
    expect(await store.currentShip(ids[0]!)).toBeNull();
    expect(await room.resume(ids[0]!, "s")).toEqual({ ok: false });
  });

  it("kick leaves single player alone, and answers not_aboard for an account with no seat (#659)", async () => {
    const solo = asRoom(new FakeStorage());
    await solo.setupSinglePlayer("Ann", "chao", undefined, "acct");
    expect(await solo.kick("acct")).toBe("single_player");
    const { room } = await shipWithAccounts();
    expect(await room.kick("someone-else")).toBe("not_aboard");
  });

  it("renameSeat (#659): renames the body the account plays now, at once, and keeps the old name in earlier inputs", async () => {
    const { room, ids, tokens, game, storage } = await shipWithAccounts();
    game().preselection = false;
    game().players.find((p) => p.id === "p0")!.mind = "p1";
    game().players.find((p) => p.id === "p1")!.mind = "p0";
    const bob = await connected(room, tokens[1]!);
    const sentBefore = bob.sent.length;
    expect(await room.renameSeat(ids[0]!, "Comet42")).toBe("renamed");
    expect(game().players.find((p) => p.id === "p1")!.name).toBe("Comet42");
    expect(game().players.find((p) => p.id === "p0")!.name).not.toBe("Comet42");
    const inputs = [...storage.data.entries()].filter(([k]) => k.startsWith("input:")).map(([, v]) => JSON.stringify(v));
    expect(inputs.at(-1)).toContain("renamePlayer");
    // Account names are hidden from views while playing, so no redundant view diff goes out.
    expect(bob.sent.length).toBe(sentBefore);
    expect(await room.renameSeat("someone-else", "Nova1")).toBe("not_aboard");
  });

  /** Issues a sanction in D1 by a new moderator, as the staff routes do; returns its id. */
  async function issuer(room: InstanceType<typeof GameRoom>, store: AccountStore) {
    const sanctions = new SanctionStore((room as unknown as { env: { DB: never } }).env.DB);
    const mod = await store.createAccount("Mod", "dev", "Mod", Date.now());
    if (!mod.ok) throw new Error(mod.reason);
    const issue = async (accountId: string, kind: "warning" | "site_ban" | "game_ban") => {
      const res = await sanctions.issueSanction(issueTicket(mod.account.id, "sanction", Date.now()), { accountId, kind, ruleCode: "people", ...(kind !== "warning" && { durationMs: null }) });
      if (!res.ok) throw new Error(res.reason);
      return res.sanction.id;
    };
    return { sanctions, issue };
  }

  it("checks a flagged account's standing on connect (#659): closes it while warned or site-banned, then clears the flag", async () => {
    const { room, store, storage, ids, tokens } = await shipWithAccounts();
    const { sanctions, issue } = await issuer(room, store);
    const warning = await issue(ids[0]!, "warning");
    // Unflagged, a connect reads nothing from D1: the flag (`enforceLive`) is what asks for the check.
    expect((await connected(room, tokens[0]!, "unflagged")).closed).toBeNull();
    expect(await room.checkStanding(ids[0]!)).toBe("flagged");
    const ann = await connected(room, tokens[0]!);
    expect(ann.closed).toEqual({ code: STANDING_CLOSE, reason: "warning_unacknowledged" });
    // Still flagged after a refusal, and across a restart.
    expect(storage.data.has(`standingCheck:${ids[0]}`)).toBe(true);
    // Acknowledged: back in, and the flag goes.
    expect(await sanctions.acknowledgeWarning(ids[0]!, warning, Date.now())).toBe(true);
    const again = await connected(room, tokens[0]!, "again");
    expect(lastView(again).you.id).toBe("p0");
    expect(again.closed).toBeNull();
    expect(storage.data.has(`standingCheck:${ids[0]}`)).toBe(false);
    // A game ban never blocks resuming; a site ban does.
    await issue(ids[1]!, "game_ban");
    await room.checkStanding(ids[1]!);
    expect((await connected(room, tokens[1]!)).closed).toBeNull();
    await issue(ids[1]!, "site_ban");
    await room.checkStanding(ids[1]!);
    expect((await connected(room, tokens[1]!, "bob-again")).closed).toEqual({ code: STANDING_CLOSE, reason: "site_banned" });
  });

  it("handles messages sent while a flagged connect waits on D1 (#659)", async () => {
    const { room, ids, tokens } = await shipWithAccounts();
    await room.checkStanding(ids[0]!);
    // Hold the standing read until the client's opening burst has been sent.
    const db = (room as unknown as { env: { DB: SqlDatabase } }).env.DB;
    const prepare = db.prepare.bind(db);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const spy = vi.spyOn(db, "prepare").mockImplementation((query) => {
      const stmt = prepare(query);
      if (!query.includes("FROM sanctions")) return stmt;
      const slow = (bound: SqlStatement): SqlStatement => ({
        bind: (...v) => slow(bound.bind(...v)),
        first: () => bound.first(),
        run: () => bound.run(),
        all: async <T,>() => (await held, bound.all<T>()),
      });
      return slow(stmt);
    });
    const ann = connect(room, tokens[0]!);
    await room.onMessage(ann as never, JSON.stringify({ type: "chatPage", channel: CHAT_CHANNELS[0], page: 0 }));
    // Answered (this empty channel has no page), not dropped for want of a seat on the socket.
    expect(ann.messages().at(-1)).toEqual({ type: "error", message: "chat_page_unavailable" });
    release();
    // `send` waits for the connect to finish.
    await send(room, ann, { type: "chatPage", channel: CHAT_CHANNELS[0], page: 0 });
    expect(ann.closed).toBeNull();
    expect(spy).toHaveBeenCalledWith(expect.stringContaining("FROM sanctions"));
  });

  it("checkStanding (#659): only for an account aboard a multiplayer ship, and a freed seat drops its flag", async () => {
    const { room, storage, ids } = await shipWithAccounts();
    expect(await room.checkStanding("someone-else")).toBe("not_aboard");
    expect(await room.checkStanding(ids[0]!)).toBe("flagged");
    expect(await room.kick(ids[0]!)).toBe("kicked");
    expect(storage.data.has(`standingCheck:${ids[0]}`)).toBe(false);
    const solo = asRoom(new FakeStorage());
    await solo.setupSinglePlayer("Ann", "chao", undefined, "acct");
    expect(await solo.checkStanding("acct")).toBe("single_player");
  });

  it("keeps accounts and session tokens across a restart", async () => {
    const { storage, ids } = await shipWithAccounts();
    const revived = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: migratedDatabase() } as never);
    await revived.onStart();
    expect(revived.seatAccounts().sort()).toEqual([...ids].sort());
  });

  it("clears standingChecks, lastFull, and per-seat in-memory state on both retire() and reclaimStorage()", async () => {
    type TeardownState = {
      retired: boolean;
      unavailable: boolean;
      game: unknown;
      lastFull: unknown;
      tokens: Record<string, string>;
      accounts: Record<string, string>;
      aboard: Record<string, string>;
      tokenSessions: Record<string, string>;
      standingChecks: Map<string, number>;
      env: Record<string, unknown>;
      archiver: {
        recordFinished(): Promise<void>;
        copyReplay(): Promise<void>;
        reclaimStorage(): Promise<void>;
      };
    };
    const assertCleared = (state: TeardownState) => {
      expect(state.retired).toBe(true);
      expect(state.unavailable).toBe(false);
      expect(state.game).toBeNull();
      expect(state.lastFull).toBeNull();
      expect(state.tokens).toEqual({});
      expect(state.accounts).toEqual({});
      expect(state.aboard).toEqual({});
      expect(state.tokenSessions).toEqual({});
      expect(state.standingChecks.size).toBe(0);
    };

    // 1. retire()
    const retired = await shipWithAccounts();
    const retiredInner = retired.room as unknown as TeardownState;
    expect(await retired.room.checkStanding(retired.ids[0]!)).toBe("flagged");
    const retiredConn = connect(retired.room, retired.tokens[0]!);
    expect(retiredInner.standingChecks.size).toBe(1);
    expect(retiredInner.lastFull).not.toBeNull();
    expect(Object.keys(retiredInner.accounts).length).toBeGreaterThan(0);

    expect([...retired.storage.data.keys()].some((k) => k.startsWith("standingCheck:"))).toBe(true);
    expect(await retired.room.retire()).toBe(true);
    assertCleared(retiredInner);
    expect([...retired.storage.data.keys()].some((k) => k.startsWith("standingCheck:"))).toBe(false);
    expect(retiredConn.closed).toEqual({ code: 4001, reason: "Ship retired" });

    // 2. archiver.reclaimStorage()
    const reclaimed = await shipWithAccounts();
    const reclaimedInner = reclaimed.room as unknown as TeardownState;
    reclaimedInner.env.REPLAYS = new FakeR2Bucket();
    expect(await reclaimed.room.checkStanding(reclaimed.ids[0]!)).toBe("flagged");
    const reclaimedConn = connect(reclaimed.room, reclaimed.tokens[1]!);
    reclaimed.game().preselection = false;
    reclaimed.game().phase = "ended";
    reclaimed.game().winner = "humans";
    reclaimed.game().ending = "sol";
    await reclaimedInner.archiver.recordFinished();
    await reclaimedInner.archiver.copyReplay();
    expect(reclaimedInner.standingChecks.size).toBe(1);
    expect(reclaimedInner.lastFull).not.toBeNull();
    expect(Object.keys(reclaimedInner.accounts).length).toBeGreaterThan(0);

    await reclaimedInner.archiver.reclaimStorage();
    assertCleared(reclaimedInner);
    expect(reclaimedConn.closed).toEqual({ code: 4001, reason: "Invalid seat token" });
  });
});

describe("GameRoom plans", () => {
  /** p0 creates a channel with p1 and p2 and posts a plan to the refectory. */
  async function planned() {
    vi.useFakeTimers({ now: 1_000_000 });
    const { room, storage } = await newRoom(3);
    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    await send(room, a, { type: "createChannel", name: "crew", members: ["p1", "p2"] });
    const channel = lastView(a).privateChannels.find((c) => c.name === "crew")!.id;
    await vi.advanceTimersByTimeAsync(10_000);
    const plan = { channel, room: "REFECTORY", purpose: "meal", slots: [{ kind: "onCall" }, { kind: "task", task: { type: "fiery_speech" } }] };
    await send(room, a, { type: "postPlan", plan: { ...plan, author: "p9", extra: 1 } });
    return { room, storage, a, b, channel, plan };
  }

  it("posts the creator's plan, records it with known keys only, and shows it to members", async () => {
    try {
      const { storage, a, b, plan } = await planned();
      expect(lastMsg(a).type).toBe("viewDiff");
      for (const c of [a, b]) expect(lastView(c).plans).toMatchObject([{ author: "p0", room: "REFECTORY", purpose: "meal", status: "open" }]);
      const record = [...(await storage.list<RecordedInput>({ prefix: "input:" })).values()];
      expect(record.at(-1)!.input).toEqual({ type: "postPlan", plan, by: "p0" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers a malformed postPlan with an error and records nothing", async () => {
    try {
      const { room, storage, b, channel } = await planned();
      const before = (await storage.list({ prefix: "input:" })).size;
      await send(room, b, { type: "postPlan", plan: { channel, room: "REFECTORY", purpose: "meal", slots: [{ kind: "task", task: { type: "execute" } }] } });
      expect(lastMsg(b)).toEqual({ type: "error", message: "malformed_message" });
      expect((await storage.list({ prefix: "input:" })).size).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a member who isn't the channel's creator", async () => {
    try {
      const { room, b, channel } = await planned();
      await vi.advanceTimersByTimeAsync(10_000);
      await send(room, b, { type: "postPlan", plan: { channel, room: "REFECTORY", purpose: "meal", slots: [{ kind: "onCall" }] } });
      expect(lastMsg(b)).toEqual({ type: "error", message: "plan_forbidden" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("comes under the per-seat chat rate limit", async () => {
    try {
      const { room, a, plan } = await planned();
      const errors: string[] = [];
      for (let i = 0; i < 7; i++) {
        await send(room, a, { type: "postPlan", plan });
        const m = lastMsg(a);
        if (m.type === "error") errors.push(m.message);
      }
      expect(errors).toContain("too_many_messages");
    } finally {
      vi.useRealTimers();
    }
  });

  it("rebuilds from the record with the plan and its claims (#314)", async () => {
    try {
      const { room, storage, a, b } = await planned();
      const claim = legalIn(lastView(b)).find((x) => x.type === "claim_slot")!;
      await send(room, b, { type: "action", action: claim });
      expect(lastView(a).plans[0]!.slots[0]).toMatchObject({ holder: "p1" });
      const json = <T>(v: unknown) => JSON.parse(JSON.stringify(v)) as T;
      const record = json<RecordedInput[]>([...(await storage.list({ prefix: "input:" })).values()]);
      expect(record.map((r) => r.input.type)).toContain("postPlan");
      const { game: stored, overrides } = json<{ game: object; overrides: ConfigOverrides }>(await storage.get("game"));
      expect(rebuildGame(json<GameSetup>(await storage.get("setup")), record)).toEqual({ ...stored, config: resolveConfig(overrides) });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GameRoom finished games list (#155)", () => {
  type Listing = { archiver: { recordFinished(): Promise<void> }; game: GameState; env: Record<string, unknown> };

  /** Three humans, p0 an alpha Mush chosen at launch, on a room that knows its D1 (or none, with `db: null`). */
  async function finishingRoom(db: ReturnType<typeof migratedDatabase> | null = migratedDatabase()) {
    const storage = new FakeStorage();
    const room = new GameRoom({ storage } as never, { RULES_VERSION: "test", REPLAYS: new FakeR2Bucket(), ...(db && { DB: db }) } as never);
    await room.setup(seats(3), tokensFor(3), { p0: "mush" });
    const inner = room as unknown as Listing;
    const end = () => {
      inner.game.phase = "ended";
      inner.game.winner = "humans";
      inner.game.ending = "sol";
    };
    const listed = async () => (db ? (await new GameStore(db).listFinished()).games : []);
    return { room, storage, inner, end, listed };
  }

  it("lists nothing while the game runs", async () => {
    const { inner, listed, storage } = await finishingRoom();
    await inner.archiver.recordFinished();
    expect(await listed()).toEqual([]);
    expect((storage.data.get("game") as { listed: boolean }).listed).toBe(false);
  });

  it("writes the finished game once, with the alpha Mush from launch", async () => {
    const { inner, end, listed, storage } = await finishingRoom();
    end();
    await inner.archiver.recordFinished();
    await inner.archiver.recordFinished();
    const games = await listed();
    expect(games).toHaveLength(1);
    expect(games[0]!.crew.find((c) => c.seat === "p0")).toMatchObject({ startRole: "mush", endRole: "mush" });
    expect((storage.data.get("game") as { listed: boolean }).listed).toBe(true);
  });

  it("retries a failed write from the alarm until it succeeds", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const { room, inner, end, storage } = await finishingRoom(null);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      end();
      // No D1: the write fails, and the alarm is set to try again.
      await inner.archiver.recordFinished();
      await room.onAlarm();
      expect((storage.data.get("game") as { listed: boolean }).listed).toBe(false);
      expect(storage.alarm).not.toBeNull();
      const db = migratedDatabase();
      inner.env.DB = db;
      vi.setSystemTime(storage.alarm!);
      await room.onAlarm();
      expect((await new GameStore(db).listFinished()).games).toHaveLength(1);
      expect((storage.data.get("game") as { listed: boolean }).listed).toBe(true);
      expect(storage.alarm).toBeNull();
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("records a single-player game only under its player's account, and never lists it publicly", async () => {
    for (const accountId of [undefined, "acc-1"]) {
      const db = migratedDatabase();
      if (accountId) await db.prepare("INSERT INTO accounts (id, display_name, name_key, created_at) VALUES (?, 'Solo', 'solo', 1)").bind(accountId).run();
      const room = new GameRoom({ storage: new FakeStorage() } as never, { RULES_VERSION: "test", DB: db } as never);
      await room.setupSinglePlayer("Solo", "chun", "fr", accountId);
      const inner = room as unknown as Listing;
      inner.game.phase = "ended";
      inner.game.winner = "mush";
      inner.game.ending = "humans_dead";
      await inner.archiver.recordFinished();
      const rows = await db.prepare("SELECT single_player AS sp, language FROM games").all<{ sp: number; language: string }>();
      expect(rows.results).toEqual(accountId ? [{ sp: 1, language: "fr" }] : []);
      expect((await new GameStore(db).listFinished()).games).toEqual([]);
    }
  });
});

describe("GameRoom running ships (#431)", () => {
  type Shipping = { archiver: { recordingShip: Promise<void> | null; recordFinished(): Promise<void> }; game: GameState; env: Record<string, unknown> };
  type ShipDbRow = { room_id: string; language: string | null; single_player: number; seats: number; launched_at: number };
  const shipRows = async (db: ReturnType<typeof migratedDatabase>) => (await db.prepare("SELECT * FROM ships").all<ShipDbRow>()).results;
  const gameRows = async (db: ReturnType<typeof migratedDatabase>) => (await db.prepare("SELECT room_id FROM games").all()).results;
  const endGame = (inner: Shipping) => {
    inner.game.phase = "ended";
    inner.game.winner = "humans";
    inner.game.ending = "sol";
  };

  /** A room on this D1, or none (`null`), so the launch write fails. */
  const shipRoom = (db: ReturnType<typeof migratedDatabase> | null, storage = new FakeStorage()) => {
    const room = new GameRoom({ storage } as never, { RULES_VERSION: "test", REPLAYS: new FakeR2Bucket(), ...(db && { DB: db }) } as never);
    return { room, storage, inner: room as unknown as Shipping };
  };

  it("writes a row when a multiplayer ship launches, with no player information", async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 10, 14, 10) });
    try {
      const db = migratedDatabase();
      const { room, inner } = shipRoom(db);
      expect(room.running()).toBe(false);
      await room.join("Ann", "chun", STANDARD_SETUP, undefined, "fr");
      await inner.archiver.recordingShip;
      expect(await shipRows(db)).toEqual([
        { room_id: (room as unknown as { name: string }).name, language: "fr", single_player: 0, seats: inner.game.config.preselection!.seats, launched_at: Date.now() },
      ]);
      expect(room.running()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a failed write from the alarm, and the end of the game removes the row with the games row", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { room, inner, storage } = shipRoom(null);
      await room.setup(seats(3), tokensFor(3));
      await inner.archiver.recordingShip;
      // No D1: the write failed and the alarm is set to try again, before the next cycle.
      const retryAt = storage.alarm!;
      expect(retryAt).toBe(1_000_000 + 60_000);
      const db = migratedDatabase();
      inner.env.DB = db;
      vi.setSystemTime(retryAt);
      await room.onAlarm();
      expect((await shipRows(db)).map((r) => r.seats)).toEqual([inner.game.players.length]);
      expect(storage.alarm).not.toBe(retryAt);
      endGame(inner);
      await inner.archiver.recordFinished();
      expect(await shipRows(db)).toEqual([]);
      expect(await gameRows(db)).toHaveLength(1);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("writes nothing on a retry once the game has ended", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const { room, inner, storage } = shipRoom(null);
      await room.setup(seats(3), tokensFor(3));
      await inner.archiver.recordingShip;
      const db = migratedDatabase();
      inner.env.DB = db;
      endGame(inner);
      await inner.archiver.recordFinished();
      vi.setSystemTime(1_000_000 + 60_000);
      await room.onAlarm();
      expect(await shipRows(db)).toEqual([]);
      expect(await gameRows(db)).toHaveLength(1);
      expect(storage.alarm).toBeNull();
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it("writes a row for a single-player game without an account, and removes it at the end with no games row", async () => {
    const db = migratedDatabase();
    const { room, inner } = shipRoom(db);
    await room.setupSinglePlayer("Solo", "chun", "es");
    await inner.archiver.recordingShip;
    expect(await shipRows(db)).toMatchObject([{ language: "es", single_player: 1, seats: inner.game.players.length }]);
    endGame(inner);
    await inner.archiver.recordFinished();
    expect(await shipRows(db)).toEqual([]);
    expect(await gameRows(db)).toEqual([]);
  });

  it("writes the row again on restart if it wasn't saved as written, which changes nothing", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    try {
      const db = migratedDatabase();
      const { room, inner, storage } = shipRoom(db);
      await room.setup(seats(3), tokensFor(3));
      await inner.archiver.recordingShip;
      // Saved with the next input only, so a restart before one writes it again.
      expect((storage.data.get("game") as { shipRecorded: boolean }).shipRecorded).toBe(false);
      const revived = shipRoom(db, storage);
      await revived.room.onStart();
      expect(storage.alarm).toBe(1_000_000);
      await revived.room.onAlarm();
      expect(await shipRows(db)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says a retired ship isn't running, so the sweep removes its row", async () => {
    const db = migratedDatabase();
    const { room, storage, inner } = shipRoom(db);
    await room.setup(seats(3), tokensFor(3));
    await inner.archiver.recordingShip;
    (storage.data.get("game") as { version: number }).version = -1;
    const retired = shipRoom(db, storage).room;
    await retired.onStart();
    expect(retired.running()).toBe(false);
    expect(await sweepRunning(new ShipStore(db), async () => retired.running())).toBe(1);
    expect(await shipRows(db)).toEqual([]);
  });
});

describe("leave / takeover concurrency and seat release (#611)", () => {
  async function shipWithAccounts() {
    const db = migratedDatabase();
    const store = new AccountStore(db);
    const storage = new FakeStorage();
    const room = new GameRoom({ storage } as never, { RULES_VERSION: "test", DB: db } as never);
    const ids: string[] = [];
    const tokens: string[] = [];
    for (const [name, character] of [["Ann", "chao"], ["Bob", "chun"]] as const) {
      const created = await store.createAccount(name, "dev", name, Date.now() - 1000);
      if (!created.ok) throw new Error(created.reason);
      ids.push(created.account.id);
      await store.boardShip(created.account.id, "test-room", Date.now() - 1000);
      const joined = await room.join(name, character, STANDARD_SETUP, { accountId: created.account.id, sessionKey: `session-${name}` });
      if (!joined.ok) throw new Error(joined.error);
      tokens.push(joined.token);
    }
    const inner = room as unknown as {
      accounts: Record<string, string>;
      aboard: Record<string, string>;
      tokens: Record<string, string>;
      tokenSessions: Record<string, string>;
      game: GameState;
      freeSeat(seat: string, cooldownUntil?: number): Promise<void>;
    };
    return { room, db, store, storage, ids, tokens, inner };
  }

  it("1 & 2a: takeover during the leave's save keeps the new holder's state, and blocks the leaver's still-open socket", async () => {
    const { room, store, storage, ids, tokens, inner } = await shipWithAccounts();
    const cat = await store.createAccount("Cat", "dev", "Cat", Date.now());
    if (!cat.ok) throw new Error(cat.reason);

    const ann = await connected(room, tokens[0]!);
    // Block the leave's own `storage.put` (the window between `leave` commit and `finishRelease`).
    let unblockLeavePut = () => {};
    const leavePutBlocked = new Promise<void>((resolve) => (unblockLeavePut = resolve));
    let onLeavePut = () => {};
    const leavePutStarted = new Promise<void>((resolve) => (onLeavePut = resolve));
    const origPut = storage.put.bind(storage);
    let intercepted = false;
    const putSpy = vi.spyOn(storage, "put").mockImplementation(async (keyOrEntries, value) => {
      if (!intercepted && typeof keyOrEntries === "object" && "game" in keyOrEntries) {
        intercepted = true;
        onLeavePut();
        await leavePutBlocked;
      }
      return origPut(keyOrEntries as never, value);
    });
    const leaveShipSpy = vi.spyOn(AccountStore.prototype, "leaveShip");

    try {
      const leaving = send(room, ann, { type: "leaveShip" });
      await leavePutStarted;
      // Leave committed: Ann's socket is not closed yet, but it is already inert.
      expect(ann.closed).toBeNull();
      const annSentBefore = ann.sent.length;

      // Takeover of p0 while leave's persist is still blocked.
      await store.boardShip(cat.account.id, "test-room", Date.now());
      const joined = await room.join("Cat", "chao", STANDARD_SETUP, { accountId: cat.account.id, sessionKey: "session-Cat" });
      if (!joined.ok) throw new Error(joined.error);
      const catDesk = await connected(room, joined.token, "cat-desk");
      const resumed = await room.resume(cat.account.id, "session-Cat-phone");
      if (!resumed.ok) throw new Error("Cat resume failed");
      const catPhone = await connected(room, resumed.token, "cat-phone");

      // Ann's still-open socket tries to chat and write a note as p0: both must be dropped.
      await send(room, ann, { type: "chat", channel: CHAT_CHANNELS[0], text: "from stale socket" });
      await send(room, ann, { type: "note", tab: 0, text: "stale note" });
      expect(inner.game.chat.some((m) => m.text === "from stale socket")).toBe(false);

      // An async reply (chatSearch) sent to Ann's stale socket is also dropped by send().
      await send(room, ann, { type: "chatSearch", query: "cat" });
      expect(ann.sent.length).toBe(annSentBefore);

      // Cat writes a note from her phone: reaches catDesk, never reaches Ann's still-open socket.
      await send(room, catPhone, { type: "note", tab: 0, text: "cat secret note" });
      expect(catDesk.messages().some((m) => m.type === "notes")).toBe(true);
      // Cat chats: triggers broadcastViews, which must never reach Ann's still-open socket.
      await send(room, catDesk, { type: "chat", channel: CHAT_CHANNELS[0], text: "cat hello" });
      expect(ann.sent.length).toBe(annSentBefore);

      // Unblock Ann's leave save and finishRelease.
      unblockLeavePut();
      await leaving;

      // Ann's socket is closed, Cat's stay open, Cat's state and notes survive, D1 leaveShip only called with Ann.
      expect(ann.closed?.code).toBe(4001);
      expect(catDesk.closed).toBeNull();
      expect(catPhone.closed).toBeNull();
      expect([inner.accounts.p0, inner.aboard.p0, inner.tokens[joined.token]]).toEqual([cat.account.id, cat.account.id, "p0"]);
      expect(storage.data.get("notes:p0")).toEqual([{ text: "cat secret note" }]);
      expect(leaveShipSpy).toHaveBeenCalledTimes(1);
      expect(leaveShipSpy.mock.calls[0]?.[0]).toBe(ids[0]);
      expect(await store.currentShip(cat.account.id)).toBe("test-room");
      expect(await store.currentShip(ids[0]!)).toBeNull();
    } finally {
      putSpy.mockRestore();
      leaveShipSpy.mockRestore();
    }
  });

  it("1 & 2b: takeover during blocked D1 leaveShip keeps the new holder's state, notes, and sockets", async () => {
    const { room, store, storage, ids, tokens, inner } = await shipWithAccounts();
    const cat = await store.createAccount("Cat", "dev", "Cat", Date.now());
    if (!cat.ok) throw new Error(cat.reason);

    let unblockD1 = () => {};
    const d1Blocked = new Promise<void>((resolve) => (unblockD1 = resolve));
    const origLeaveShip = AccountStore.prototype.leaveShip;
    const leaveShipSpy = vi.spyOn(AccountStore.prototype, "leaveShip").mockImplementation(async function (this: AccountStore, ...args) {
      await d1Blocked;
      return origLeaveShip.apply(this, args);
    });

    try {
      const ann = await connected(room, tokens[0]!);
      const leaving = send(room, ann, { type: "leaveShip" });
      await vi.waitFor(() => expect(leaveShipSpy).toHaveBeenCalledTimes(1));
      expect(ann.closed?.code).toBe(4001);
      const annSentBefore = ann.sent.length;

      await store.boardShip(cat.account.id, "test-room", Date.now());
      const joined = await room.join("Cat", "chao", STANDARD_SETUP, { accountId: cat.account.id, sessionKey: "session-Cat" });
      if (!joined.ok) throw new Error(joined.error);
      const catConn = await connected(room, joined.token, "cat");
      await send(room, catConn, { type: "note", tab: 0, text: "cat note during d1" });

      unblockD1();
      await leaving;

      expect(ann.sent.length).toBe(annSentBefore);
      expect(catConn.closed).toBeNull();
      expect([inner.accounts.p0, inner.aboard.p0, inner.tokens[joined.token]]).toEqual([cat.account.id, cat.account.id, "p0"]);
      expect(storage.data.get("notes:p0")).toEqual([{ text: "cat note during d1" }]);
      expect(leaveShipSpy).toHaveBeenCalledTimes(1);
      expect(leaveShipSpy.mock.calls[0]?.[0]).toBe(ids[0]);
      expect(await store.currentShip(cat.account.id)).toBe("test-room");
      expect(await store.currentShip(ids[0]!)).toBeNull();
    } finally {
      leaveShipSpy.mockRestore();
    }
  });

  it("3: the snapshot saved by the leave's own persist() already has no tokens, tokenSessions, accounts or aboard for the seat", async () => {
    const { room, storage, tokens } = await shipWithAccounts();
    const ann = await connected(room, tokens[0]!);
    await send(room, ann, { type: "note", tab: 0, text: "ann note" });

    let savedDuringLeave: {
      game: { players: { id: string; unclaimed?: boolean }[] };
      accounts: Record<string, string>;
      aboard: Record<string, string>;
      tokens: Record<string, string>;
      tokenSessions: Record<string, string>;
    } | null = null;
    const origPut = storage.put.bind(storage);
    const putSpy = vi.spyOn(storage, "put").mockImplementation(async (keyOrEntries, value) => {
      if (typeof keyOrEntries === "object" && "game" in keyOrEntries && !savedDuringLeave) {
        savedDuringLeave = structuredClone(keyOrEntries.game) as typeof savedDuringLeave;
      }
      return origPut(keyOrEntries as never, value);
    });

    try {
      await send(room, ann, { type: "leaveShip" });
      expect(savedDuringLeave).not.toBeNull();
      expect(savedDuringLeave!.game.players.find((p) => p.id === "p0")?.unclaimed).toBe(true);
      expect(savedDuringLeave!.accounts.p0).toBeUndefined();
      expect(savedDuringLeave!.aboard.p0).toBeUndefined();
      expect(Object.values(savedDuringLeave!.tokens)).not.toContain("p0");
      expect(savedDuringLeave!.tokenSessions[tokens[0]!]).toBeUndefined();
      expect(storage.data.has("notes:p0")).toBe(false);
    } finally {
      putSpy.mockRestore();
    }
  });

  it("3b: an inactivity kick (#714) saves the kicked seat's release in the cycle's own write", async () => {
    const { room, storage, tokens, inner } = await shipWithAccounts();
    const clockAct = (room as unknown as { clockAct: (input: unknown) => Promise<string | null> }).clockAct.bind(room);
    const ann = await connected(room, tokens[0]!);
    await send(room, ann, { type: "note", tab: 0, text: "ann note" });
    ann.close();
    const g = inner.game;
    g.cycle = 2 * g.config.cyclesPerDay + 1;
    Object.assign(g.players.find((p) => p.id === "p0")!, { inactivity: "inactive", inactiveFrom: g.cycle, lastSeenAt: 0 });

    const saved: { game: { players: { id: string; unclaimed?: boolean }[] }; accounts: Record<string, string>; aboard: Record<string, string>; tokens: Record<string, string> }[] = [];
    const notesAtSave: boolean[] = [];
    const origPut = storage.put.bind(storage);
    const putSpy = vi.spyOn(storage, "put").mockImplementation(async (keyOrEntries, value) => {
      if (typeof keyOrEntries === "object" && "game" in keyOrEntries) {
        saved.push(structuredClone(keyOrEntries.game) as (typeof saved)[number]);
        // The delete is issued before the put in the same write.
        notesAtSave.push(storage.data.has("notes:p0"));
      }
      return origPut(keyOrEntries as never, value);
    });
    try {
      expect(await clockAct({ type: "cycle", at: Date.now(), seen: ["p1"] })).toBeNull();
    } finally {
      putSpy.mockRestore();
    }
    // One save: the cycle that leaves the body unclaimed, with the seat already released.
    expect(saved).toHaveLength(1);
    expect(saved[0]!.game.players.find((p) => p.id === "p0")?.unclaimed).toBe(true);
    expect([saved[0]!.accounts.p0, saved[0]!.aboard.p0, Object.values(saved[0]!.tokens).includes("p0")]).toEqual([undefined, undefined, false]);
    expect(notesAtSave).toEqual([false]);
  });

  it("4: a refused leave leaves every room field and storage key unchanged", async () => {
    const { room, storage, ids, tokens, inner } = await shipWithAccounts();
    const ann = await connected(room, tokens[0]!);
    await send(room, ann, { type: "note", tab: 0, text: "keep me" });
    await send(room, ann, { type: "chat", channel: CHAT_CHANNELS[0], text: "hi" });
    await send(room, ann, { type: "chatRead", read: { [CHAT_CHANNELS[0]]: 1 } });

    // Pre-selection ended: leaveShip is refused with cant_leave_ship.
    inner.game.preselection = false;
    const beforeFields = {
      accounts: { ...inner.accounts },
      aboard: { ...inner.aboard },
      tokens: { ...inner.tokens },
      tokenSessions: { ...inner.tokenSessions },
      notes: storage.data.get("notes:p0"),
      chatRead: storage.data.get("chatRead:p0"),
    };
    await send(room, ann, { type: "leaveShip" });
    expect(lastMsg(ann)).toEqual({ type: "error", message: "cant_leave_ship" });
    expect(inner.accounts).toEqual(beforeFields.accounts);
    expect(inner.aboard).toEqual(beforeFields.aboard);
    expect(inner.tokens).toEqual(beforeFields.tokens);
    expect(inner.tokenSessions).toEqual(beforeFields.tokenSessions);
    expect(storage.data.get("notes:p0")).toEqual(beforeFields.notes);
    expect(storage.data.get("chatRead:p0")).toEqual(beforeFields.chatRead);

    // Refused pre-selection leave when the body is already unclaimed leaves every room field and storage key unchanged.
    inner.game.preselection = true;
    inner.game.players.find((p) => p.id === "p0")!.unclaimed = true;
    const beforeUnclaimed = {
      accounts: { ...inner.accounts },
      aboard: { ...inner.aboard },
      tokens: { ...inner.tokens },
      tokenSessions: { ...inner.tokenSessions },
      notes: storage.data.get("notes:p0"),
      chatRead: storage.data.get("chatRead:p0"),
    };
    await send(room, ann, { type: "leaveShip" });
    expect(inner.accounts).toEqual(beforeUnclaimed.accounts);
    expect(inner.aboard).toEqual(beforeUnclaimed.aboard);
    expect(inner.tokens).toEqual(beforeUnclaimed.tokens);
    expect(inner.tokenSessions).toEqual(beforeUnclaimed.tokenSessions);
    expect(storage.data.get("notes:p0")).toEqual(beforeUnclaimed.notes);
    expect(storage.data.get("chatRead:p0")).toEqual(beforeUnclaimed.chatRead);

    // Concurrent leave + kick in pre-selection: first commits, second sees the seat already released.
    delete inner.game.players.find((p) => p.id === "p0")!.unclaimed;
    const [leaveRes, kickRes] = await Promise.all([
      room.onMessage(ann as never, JSON.stringify({ type: "leaveShip" })),
      room.kick(ids[0]!),
    ]);
    expect(leaveRes).toBeUndefined();
    expect(kickRes).toBe("not_aboard");
    expect(inner.accounts.p0).toBeUndefined();
    expect(inner.aboard.p0).toBeUndefined();
  });

  it("5: freeing a seat deletes every per-seat key except account:<seat> and postGame:<seat>, plus standingCheck:<accountId>", async () => {
    const { room, storage, ids, tokens, inner } = await shipWithAccounts();
    const ann = await connected(room, tokens[0]!);
    // Populate every kind of per-seat state: chatRead, logRead, notes, standingCheck, postGame (account:p0 already set on join).
    await send(room, ann, { type: "chat", channel: CHAT_CHANNELS[0], text: "hi" });
    await send(room, ann, { type: "chatRead", read: { [CHAT_CHANNELS[0]]: 1 } });
    inner.game.logSeq = { ...inner.game.logSeq, ship: 1 };
    await send(room, ann, { type: "logRead", read: { [`r:${inner.game.players[0]!.room}`]: 1, ship: 1 } });
    await send(room, ann, { type: "note", tab: 0, text: "secret" });
    expect(await room.checkStanding(ids[0]!)).toBe("flagged");
    await storage.put("postGame:p0", { commentary: "gg", upvotes: [] });

    expect(storage.data.has("chatRead:p0")).toBe(true);
    expect(storage.data.has("logRead:p0")).toBe(true);
    expect(storage.data.has("notes:p0")).toBe(true);
    expect(storage.data.has(`standingCheck:${ids[0]}`)).toBe(true);
    expect(storage.data.has("account:p0")).toBe(true);
    expect(storage.data.has("postGame:p0")).toBe(true);

    await inner.freeSeat("p0");

    const remainingForP0 = [...storage.data.keys()].filter((k) => k.endsWith(":p0")).sort();
    expect(remainingForP0).toEqual(["account:p0", "postGame:p0"]);
    expect(storage.data.has(`standingCheck:${ids[0]}`)).toBe(false);
  });

  it("6: same-account rejoin while the leave's D1 call is blocked keeps the new account_ships row open and sets the cooldown", async () => {
    const { room, store, ids, tokens } = await shipWithAccounts();
    let unblockD1 = () => {};
    const d1Blocked = new Promise<void>((resolve) => (unblockD1 = resolve));
    const origLeaveShip = AccountStore.prototype.leaveShip;
    let blockedOnce = false;
    const leaveShipSpy = vi.spyOn(AccountStore.prototype, "leaveShip").mockImplementation(async function (this: AccountStore, ...args) {
      if (!blockedOnce) {
        blockedOnce = true;
        await d1Blocked;
      }
      return origLeaveShip.apply(this, args);
    });

    try {
      const ann = await connected(room, tokens[0]!);
      const leaving = send(room, ann, { type: "leaveShip" });
      await vi.waitFor(() => expect(leaveShipSpy).toHaveBeenCalledTimes(1));

      // Matchmaker sees Ann is not aboard, closes the old row itself, and inserts a new row BEFORE room.join() commits.
      expect(await room.resume(ids[0]!, "session-rejoin")).toEqual({ ok: false });
      await store.leaveShip(ids[0]!, "test-room", Date.now());
      expect(await store.boardShip(ids[0]!, "test-room", Date.now())).toBe("ok");

      // Unblock the leave's D1 call before room.join() runs.
      unblockD1();
      await leaving;

      // New row stays open (joined_at >= leftAt), and cooldown is set.
      expect(await store.currentShip(ids[0]!)).toBe("test-room");
      expect(await store.joinCooldownUntil(ids[0]!, Date.now())).not.toBeNull();

      // Join completes cleanly.
      const rejoined = await room.join("Ann", "chao", STANDARD_SETUP, { accountId: ids[0]!, sessionKey: "session-rejoin" });
      expect(rejoined).toMatchObject({ ok: true });
      expect(await store.currentShip(ids[0]!)).toBe("test-room");
    } finally {
      leaveShipSpy.mockRestore();
    }
  });
});
