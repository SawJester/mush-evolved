import { baseLineup, createGame, DEFAULT_CONFIG, endGame, MAX_REPORTS_PER_DAY, MUSH_CHANNEL, POST_IT_BLOCK_ITEM, POST_IT_ITEM, viewFor, type Action, type Input, type ReportedText, type Seat } from "@mush2/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SanctionStore } from "../src/sanctionStore.ts";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import { finishedEntry, GameStore } from "../src/gameStore.ts";
import { ReportStore } from "../src/reportStore.ts";
import { ShipStore } from "../src/shipStore.ts";
import { FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { asRoom, connect, gameOf, send } from "./gameRoomHarness.ts";
import { migratedDatabase } from "./sqliteD1.ts";

vi.mock("partyserver", () => ({ Server: FakeServer }));

const ORIGIN = "https://mush.test";
const ENV = {} as Env;

let db: SqlDatabase;
let accounts: AccountStore;
let sanctions: SanctionStore;
let games: GameStore;
let ships: ShipStore;
let reports: ReportStore;

async function createUser(name: string, now = 1000): Promise<{ id: string; cookie: string }> {
  const res = await accounts.createAccount(name, "google", `sub-${name}`, now);
  if (!res.ok) throw new Error(`Failed to create ${name}`);
  const sessionId = await accounts.createSession(res.account.id, now + 86_400_000);
  return { id: res.account.id, cookie: `__Host-mush2_session=${sessionId}` };
}

function jsonReq(path: string, body: unknown, cookie?: string): Request {
  const raw = JSON.stringify(body);
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(new TextEncoder().encode(raw).length),
      ...(cookie && { Cookie: cookie }),
    },
    body: raw,
  });
}

beforeEach(() => {
  db = migratedDatabase();
  accounts = new AccountStore(db);
  sanctions = new SanctionStore(db);
  games = new GameStore(db);
  ships = new ShipStore(db);
  reports = new ReportStore(db);
});

describe("POST /api/reports & GET /api/reports/seats", () => {
  it("refuses signed-out requests", async () => {
    const res = await handleAuth(
      jsonReq("/api/reports", { roomId: "room-1", targetKind: "player", target: "p1", reason: "spam" }),
      ENV,
      { store: accounts, sanctions, games, reports, now: 5000 } as never,
    );
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({ ok: false, reason: "signed_out" });

    const seatsRes = await handleAuth(
      new Request(`${ORIGIN}/api/reports/seats?rooms=room-1`),
      ENV,
      { store: accounts, sanctions, games, reports, now: 5000 } as never,
    );
    expect(seatsRes?.status).toBe(401);
  });

  it("resolves live room player and message reports, keeps notes unfiltered, and hides unreadable channels", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    const cara = await createUser("Cara");
    const outsider = await createUser("Outsider");

    const storage = new FakeStorage();
    const room = asRoom(storage);
    const lineup = baseLineup(DEFAULT_CONFIG);
    await room.setup(
      [
        { id: "p0", name: "Alice", isBot: false, character: lineup[0]! },
        { id: "p1", name: "Bob", isBot: false, character: lineup[1]! },
        { id: "p2", name: "Cara", isBot: false, character: lineup[2]! },
        { id: "p3", name: "Botty", isBot: true, character: lineup[3]! },
      ],
      { t0: "p0", t1: "p1", t2: "p2" },
      { p0: "human", p1: "mush", p2: "human", p3: "mush" },
    );
    // Stamp seat accounts in storage & memory as join() would
    (room as unknown as { accounts: Record<string, string> }).accounts = { p0: alice.id, p1: bob.id, p2: cara.id };
    await storage.put("account:p0", alice.id);
    await storage.put("account:p1", bob.id);
    await storage.put("account:p2", cara.id);
    await ships.launched({ roomId: "room-1", language: "en", singlePlayer: false, seats: 4, launchedAt: 1000 });

    // Bob (Mush) posts in Mush channel (unreadable by Alice) and in global chat (readable by Alice)
    const bobConn = connect(room, "t1");
    await send(room, bobConn, { type: "chat", channel: MUSH_CHANNEL, text: "secret mush chat" });
    await send(room, bobConn, { type: "chat", channel: "global", text: "public insult here" });

    const call = (cookie: string, body: unknown, now = 10_000) =>
      handleAuth(jsonReq("/api/reports", body, cookie), ENV, {
        store: accounts, sanctions,
        games,
        reports,
        now,
        resolveInRoom: (_roomId, reporterAccountId, input) => room.resolveReport(reporterAccountId, input),
      } as never);

    // Outsider cannot report
    const rOut = await call(outsider.cookie, { roomId: "room-1", targetKind: "player", target: "p1", reason: "harassment" });
    expect(rOut?.status).toBe(403);
    expect(await rOut?.json()).toEqual({ ok: false, reason: "not_participant" });

    // Self-report refused
    const rSelf = await call(alice.cookie, { roomId: "room-1", targetKind: "player", target: "p0", reason: "other" });
    expect(rSelf?.status).toBe(400);
    expect(await rSelf?.json()).toEqual({ ok: false, reason: "self_report" });

    // Bot target refused
    const rBot = await call(alice.cookie, { roomId: "room-1", targetKind: "player", target: "p3", reason: "spam" });
    expect(rBot?.status).toBe(400);
    expect(await rBot?.json()).toEqual({ ok: false, reason: "bot_target" });

    // Live game rejects targetBy: "seat"
    const rSeat = await call(alice.cookie, { roomId: "room-1", targetKind: "player", target: "p1", targetBy: "seat", reason: "spam" });
    expect(rSeat?.status).toBe(400);
    expect(await rSeat?.json()).toEqual({ ok: false, reason: "invalid" });

    // Human cannot report a Mush-channel message
    const rSecret = await call(alice.cookie, { roomId: "room-1", targetKind: "message", channel: MUSH_CHANNEL, seq: 0, reason: "cheating" });
    expect(rSecret?.status).toBe(404);

    // Alice reports Bob's global message with an unfiltered note (note must be stored verbatim)
    const globalSeq = gameOf(room).chat.find((m) => m.channel === "global" && m.text === "public insult here")!.seq;
    const rawQuoteNote = "He said shit and fuck in chat";
    const rMsg = await call(alice.cookie, {
      roomId: "room-1",
      targetKind: "message",
      channel: "global",
      seq: globalSeq,
      reason: "harassment",
      note: rawQuoteNote,
    });
    expect(rMsg?.status).toBe(200);
    expect(await rMsg?.json()).toEqual({ ok: true });

    // Repeat report on same message silently returns 200 { ok: true }
    const rDup = await call(alice.cookie, {
      roomId: "room-1",
      targetKind: "message",
      channel: "global",
      seq: globalSeq,
      reason: "spam",
    });
    expect(rDup?.status).toBe(200);
    expect(await rDup?.json()).toEqual({ ok: true });

    // Stored report has verbatim note, context with global message, and NO secret mush chat
    const { results } = await db
      .prepare("SELECT note, context_json FROM reports WHERE room_id = ? AND target_account_id = ?")
      .bind("room-1", bob.id)
      .all<{ note: string | null; context_json: string | null }>();
    expect(results).toHaveLength(1);
    const stored = results[0]!;
    const context = JSON.parse(stored.context_json!) as { text: string; cited?: boolean }[];
    expect(stored.note).toBe(rawQuoteNote);
    expect(context.some((m) => m.text === "public insult here" && m.cited)).toBe(true);
    expect(context.some((m) => m.text === "secret mush chat")).toBe(false);
  });

  it("credits a message to the seat that sent it, even after a Transfer moved the body", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    const cara = await createUser("Cara");
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const lineup = baseLineup(DEFAULT_CONFIG);
    await room.setup(
      [
        { id: "p0", name: "Alice", isBot: false, character: lineup[0]! },
        { id: "p1", name: "Bob", isBot: false, character: lineup[1]! },
        { id: "p2", name: "Cara", isBot: false, character: lineup[2]! },
        { id: "p3", name: "Botty", isBot: true, character: lineup[3]! },
      ],
      { t0: "p0", t1: "p1", t2: "p2" },
      { p0: "human", p1: "mush", p2: "human", p3: "mush" },
    );
    (room as unknown as { accounts: Record<string, string> }).accounts = { p0: alice.id, p1: bob.id, p2: cara.id };
    await storage.put("account:p0", alice.id);
    await storage.put("account:p1", bob.id);
    await storage.put("account:p2", cara.id);
    await ships.launched({ roomId: "room-1", language: "en", singlePlayer: false, seats: 4, launchedAt: 1000 });

    await send(room, connect(room, "t1"), { type: "chat", channel: "global", text: "sent by Bob" });
    // A Transfer after the message: Cara's seat now plays the body that sent it.
    const game = gameOf(room);
    game.players.find((p) => p.id === "p1")!.mind = "p2";
    game.players.find((p) => p.id === "p2")!.mind = "p1";

    const seq = game.chat.find((m) => m.text === "sent by Bob")!.seq;
    const res = await handleAuth(
      jsonReq("/api/reports", { roomId: "room-1", targetKind: "message", channel: "global", seq, reason: "spam" }, alice.cookie),
      ENV,
      { store: accounts, sanctions, games, reports, now: 10_000, resolveInRoom: (_roomId: string, id: string, input: never) => room.resolveReport(id, input) } as never,
    );
    expect(res?.status).toBe(200);
    const rows = await db.prepare("SELECT target_account_id FROM reports WHERE room_id = ?").bind("room-1").all<{ target_account_id: string }>();
    expect(rows.results.map((r) => r.target_account_id)).toEqual([bob.id]);
  });

  describe("a joke or a post-it (#978)", () => {
    const JOKE = "a nasty joke";
    const NOTE = "a nasty note";

    /** Alice, Bob, Cara, Dan and a bot in one room. Bob, an Optimist, has told Alice a joke and left a post-it on the floor. */
    async function texts() {
      const people = [await createUser("Alice"), await createUser("Bob"), await createUser("Cara"), await createUser("Dan")] as const;
      const [alice, bob, cara, dan] = people;
      const storage = new FakeStorage();
      const room = asRoom(storage);
      const lineup = baseLineup(DEFAULT_CONFIG);
      const seat = (i: number, isBot: boolean) => ({ id: `p${i}`, name: `Seat ${i}`, isBot, character: lineup[i]! });
      const seats = [seat(0, false), seat(1, false), seat(2, false), seat(3, false), seat(4, true)];
      await room.setup(seats, { t0: "p0", t1: "p1", t2: "p2", t3: "p3" }, { p0: "human", p1: "human", p2: "human", p3: "human", p4: "mush" });
      (room as unknown as { accounts: Record<string, string> }).accounts = Object.fromEntries(people.map((p, i) => [`p${i}`, p.id]));
      for (const [i, p] of people.entries()) await storage.put(`account:p${i}`, p.id);
      await ships.launched({ roomId: "room-1", language: "en", singlePlayer: false, seats: 5, launchedAt: 1000 });

      const game = gameOf(room);
      for (const p of game.players) {
        p.room = p.id === "p3" ? "LABORATORY" : "REFECTORY";
        p.ap = 8;
      }
      game.items.push({ id: "block", type: POST_IT_BLOCK_ITEM, at: { kind: "room", id: "REFECTORY" } });
      const act = async (by: string, action: Action) => {
        const run = room as unknown as { act(input: Input): Promise<string | null> };
        expect(await run.act({ type: "action", by, action, at: Date.now() })).toBeNull();
        // An action takes a moment: run the bar out.
        if (gameOf(room).players.some((p) => p.current)) expect(await run.act({ type: "tick", at: Date.now() + 3_600_000 } as Input)).toBeNull();
      };
      gameOf(room).players.find((p) => p.id === "p1")!.skills = ["optimistic"];
      await act("p1", { type: "tell_joke", target: "p0", text: JOKE });
      await act("p1", { type: "write_post_it", item: "block", text: NOTE });
      const note = gameOf(room).items.find((i) => i.type === POST_IT_ITEM)!;
      note.at = { kind: "room", id: "REFECTORY" };

      const report = async (by: { cookie: string }, target: ReportedText, now = 10_000) => {
        const res = await handleAuth(jsonReq("/api/reports", { roomId: "room-1", reason: "harassment", ...target }, by.cookie), ENV, {
          store: accounts,
          sanctions,
          games,
          reports,
          now,
          resolveInRoom: (_roomId: string, id: string, input: never) => room.resolveReport(id, input),
        } as never);
        return res?.json();
      };
      const heard = (body: string): ReportedText => {
        const line = viewFor(gameOf(room), body).log.find((l) => l.key === "heardJoke")!;
        return { targetKind: "joke", body, seq: line.seq };
      };
      const rows = async () => (await db.prepare("SELECT * FROM reports ORDER BY id").all<Record<string, unknown>>()).results;
      return { room, storage, alice, bob, cara, dan, act, report, heard, rows, postIt: { targetKind: "post_it", item: note.id } as const };
    }

    const OK = { ok: true };
    const NOT_FOUND = { ok: false, reason: "not_found" };

    it("credits the first teller of a retold joke, and stores its text and when it was told", async () => {
      const { room, alice, bob, cara, act, report, heard, rows } = await texts();
      await act("p0", { type: "retell_joke", target: "p2", joke: gameOf(room).jokes[0]!.id });
      expect(await report(cara, heard("p2"))).toEqual(OK);
      const [row, ...rest] = await rows();
      expect(rest).toEqual([]);
      expect(row).toMatchObject({ target_kind: "joke", target_account_id: bob.id, target_seat: "p1", text: JOKE, reporter_account_id: cara.id });
      expect(typeof row!.text_at).toBe("number");
      expect(row!.target_account_id).not.toBe(alice.id);
    });

    it("credits a post-it's writer after a Transfer, whoever holds it, and drops a repeat", async () => {
      const { room, alice, bob, report, rows, postIt } = await texts();
      const game = gameOf(room);
      game.players.find((p) => p.id === "p1")!.mind = "p2";
      game.players.find((p) => p.id === "p2")!.mind = "p1";
      game.items.find((i) => i.id === postIt.item)!.at = { kind: "player", id: "p0" };
      expect(await report(alice, postIt)).toEqual(OK);
      expect(await report(alice, postIt, 11_000)).toEqual(OK);
      expect((await rows()).map((r) => [r.target_kind, r.target_account_id, r.text])).toEqual([["post_it", bob.id, NOTE]]);
    });

    it("credits who held the seat when it was written", async () => {
      const { room, storage, alice, bob, dan, report, rows, postIt } = await texts();
      await storage.put("holder:000000099", { seat: "p1", accountId: dan.id, at: Date.now() + 60_000 });
      (room as unknown as { accounts: Record<string, string> }).accounts.p1 = dan.id;
      expect(await report(alice, postIt)).toEqual(OK);
      expect((await rows())[0]!.target_account_id).toBe(bob.id);
    });

    it("answers what the reporter can't read like something that doesn't exist", async () => {
      const { alice, dan, report, heard, rows, postIt } = await texts();
      expect(await report(dan, postIt)).toEqual(NOT_FOUND);
      expect(await report(dan, { targetKind: "post_it", item: "nope" })).toEqual(NOT_FOUND);
      expect(await report(dan, heard("p0"))).toEqual(NOT_FOUND);
      expect(await report(alice, { targetKind: "joke", body: "p0", seq: 999 })).toEqual(NOT_FOUND);
      expect(await rows()).toEqual([]);
    });

    it("doesn't say that a bot wrote it, below or at the daily limit", async () => {
      const { alice, act, report, rows, room } = await texts();
      await act("p4", { type: "write_post_it", item: "block", text: "from a bot" });
      const note = gameOf(room).items.find((i) => i.type === POST_IT_ITEM && i.document?.kind === "post_it" && i.document.text === "from a bot")!;
      note.at = { kind: "room", id: "REFECTORY" };
      const target: ReportedText = { targetKind: "post_it", item: note.id };
      expect(await report(alice, target)).toEqual(OK);
      expect(await rows()).toEqual([]);
      vi.spyOn(reports, "isAtDailyLimit").mockResolvedValue(true);
      expect(await report(alice, target)).toEqual({ ok: false, reason: "daily_limit" });
    });

    it("refuses only your own, which you know you wrote", async () => {
      const { bob, report, postIt } = await texts();
      expect(await report(bob, postIt)).toEqual({ ok: false, reason: "self_report" });
    });
  });

  it("blocks a departed player from probing channels of their old seat via message reports, while allowing player reports", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const lineup = baseLineup(DEFAULT_CONFIG);
    await room.setup(
      [
        { id: "p0", name: "Alice", isBot: false, character: lineup[0]! },
        { id: "p1", name: "Bob", isBot: false, character: lineup[1]! },
        { id: "p2", name: "Bot1", isBot: true, character: lineup[2]! },
        { id: "p3", name: "Bot2", isBot: true, character: lineup[3]! },
      ],
      { t0: "p0", t1: "p1" },
      { p0: "human", p1: "mush", p2: "human", p3: "mush" },
    );
    // Alice previously held p0 (stored in account:p0) and has since left the ship (removed from room.accounts).
    (room as unknown as { accounts: Record<string, string> }).accounts = { p1: bob.id };
    await storage.put("account:p0", alice.id);
    await storage.put("account:p1", bob.id);
    await ships.launched({ roomId: "room-left", language: "en", singlePlayer: false, seats: 4, launchedAt: 1000 });

    // Bob posts in Mush chat, and Alice's old body p0 is later infected.
    await send(room, connect(room, "t1"), { type: "chat", channel: MUSH_CHANNEL, text: "secret mush chat" });
    gameOf(room).players.find((p) => p.id === "p0")!.role = "mush";

    const call = (body: unknown) =>
      handleAuth(jsonReq("/api/reports", body, alice.cookie), ENV, {
        store: accounts, sanctions,
        games,
        reports,
        now: 10_000,
        resolveInRoom: (_roomId: string, id: string, input: never) => room.resolveReport(id, input),
      } as never);

    // Alice cannot probe Mush chat via her old seat's current visibility.
    const rMsg = await call({ roomId: "room-left", targetKind: "message", channel: MUSH_CHANNEL, seq: 0, reason: "cheating" });
    expect(rMsg?.status).toBe(404);
    expect(await rMsg?.json()).toEqual({ ok: false, reason: "not_found" });

    // Alice can still report Bob as a player.
    const rPlayer = await call({ roomId: "room-left", targetKind: "player", target: "p1", reason: "harassment" });
    expect(rPlayer?.status).toBe(200);
    expect(await rPlayer?.json()).toEqual({ ok: true });
  });

  it("rejects unknown or single-player rooms from D1 without waking the Durable Object", async () => {
    const alice = await createUser("Alice");
    await ships.launched({ roomId: "room-sp", language: "en", singlePlayer: true, seats: 8, launchedAt: 1000 });
    let roomCalled = false;
    const call = (roomId: string) =>
      handleAuth(jsonReq("/api/reports", { roomId, targetKind: "player", target: "p1", reason: "spam" }, alice.cookie), ENV, {
        store: accounts, sanctions,
        games,
        reports,
        now: 10_000,
        resolveInRoom: async () => {
          roomCalled = true;
          return { ok: false, reason: "not_found" };
        },
      } as never);

    const unknown = await call("room-does-not-exist");
    expect(unknown?.status).toBe(404);
    expect(await unknown?.json()).toEqual({ ok: false, reason: "not_found" });

    const sp = await call("room-sp");
    expect(sp?.status).toBe(400);
    expect(await sp?.json()).toEqual({ ok: false, reason: "single_player" });

    expect(roomCalled).toBe(false);
  });

  it("resolves finished-game player reports from D1 without waking the room and returns participant seats", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    const outsider = await createUser("Outsider");

    const lineup = baseLineup(DEFAULT_CONFIG);
    const seats: Seat[] = [
      { id: "p0", name: "Alice", isBot: false, character: lineup[0]! },
      { id: "p1", name: "Bob", isBot: false, character: lineup[1]! },
    ];
    const g = createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, 1, { p0: "human", p1: "mush" });
    endGame(g, "humans", "sol");
    const entry = finishedEntry(g, {
      roomId: "room-done",
      language: "en",
      singlePlayer: false,
      startedAt: 1000,
      endedAt: 5000,
      rulesVersion: "test",
      starts: { p0: { role: "human", character: lineup[0]! }, p1: { role: "mush", character: lineup[1]! } },
      accounts: { p0: alice.id, p1: bob.id },
    })!;
    await games.recordFinished(entry);

    // GET /api/reports/seats returns Alice's seat, empty for Outsider
    const aliceSeats = await handleAuth(
      new Request(`${ORIGIN}/api/reports/seats?rooms=room-done,room-unknown`),
      ENV,
      { store: accounts, sanctions, games, reports, now: 6000 } as never,
    );
    expect(aliceSeats?.status).toBe(401);

    const aliceSeatsAuthed = await handleAuth(
      new Request(`${ORIGIN}/api/reports/seats?rooms=room-done,room-unknown`, { headers: { Cookie: alice.cookie } }),
      ENV,
      { store: accounts, sanctions, games, reports, now: 6000 } as never,
    );
    expect(aliceSeatsAuthed?.status).toBe(200);
    expect(await aliceSeatsAuthed?.json()).toEqual({ ok: true, seats: { "room-done": "p0" } });

    const outSeats = await handleAuth(
      new Request(`${ORIGIN}/api/reports/seats?rooms=room-done`, { headers: { Cookie: outsider.cookie } }),
      ENV,
      { store: accounts, sanctions, games, reports, now: 6000 } as never,
    );
    expect(await outSeats?.json()).toEqual({ ok: true, seats: {} });

    // POST /api/reports by seat on finished game works without resolveInRoom
    let roomCalled = false;
    const res = await handleAuth(
      jsonReq(
        "/api/reports",
        {
          roomId: "room-done",
          targetKind: "player",
          target: "p1",
          targetBy: "seat",
          reason: "cheating",
          note: "Multi-seating",
          cycle: 1,
        },
        alice.cookie,
      ),
      ENV,
      {
        store: accounts, sanctions,
        games,
        reports,
        now: 7000,
        resolveInRoom: async () => {
          roomCalled = true;
          return { ok: false, reason: "not_found" };
        },
      } as never,
    );
    expect(roomCalled).toBe(false);
    expect(res?.status).toBe(200);
    expect(await res?.json()).toEqual({ ok: true });
    expect(await reports.hasOpenReports("room-done")).toBe(true);
  });

  it("enforces the 10-per-day cap with 429 daily_limit", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");

    const post = (roomId: string, now: number) =>
      handleAuth(jsonReq("/api/reports", { roomId, targetKind: "player", target: "p1", reason: "spam" }, alice.cookie), ENV, {
        store: accounts, sanctions,
        games,
        reports,
        now,
        resolveInRoom: async () => ({ ok: true, targetKind: "player", targetAccountId: bob.id, targetSeat: "p1", cycle: null }),
      } as never);

    for (let i = 0; i < MAX_REPORTS_PER_DAY; i++) {
      await ships.launched({ roomId: `room-${i}`, language: "en", singlePlayer: false, seats: 4, launchedAt: 1000 });
      const r = await post(`room-${i}`, 10_000 + i * 1000);
      expect(r?.status).toBe(200);
    }
    await ships.launched({ roomId: "room-over", language: "en", singlePlayer: false, seats: 4, launchedAt: 1000 });
    const over = await post("room-over", 25_000);
    expect(over?.status).toBe(429);
    expect(await over?.json()).toEqual({ ok: false, reason: "daily_limit" });
  });
});
