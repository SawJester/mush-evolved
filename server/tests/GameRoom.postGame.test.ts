import {
  swapMinds,
  type BlockedText,
  type GameServerMessage,
} from "@mush2/shared";
import { describe, expect, it, vi } from "vitest";
import type { SqlDatabase } from "../src/accountStore.ts";
import { GameStore } from "../src/gameStore.ts";
import { FakeR2Bucket, FakeServer, FakeStorage, seats, tokensFor } from "../src/testing/fakes.ts";
import {
  asRoom,
  CHEATS,
  connect,
  gameOf,
  HOUR,
  lastMsg,
  newRoom,
  RECLAIM_DELAY_MS,
  send,
  type Conn,
} from "./gameRoomHarness.ts";
import { migratedDatabase } from "./sqliteD1.ts";

vi.mock("partyserver", () => ({ Server: FakeServer }));

const postGames = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "postGame");
const acks = (c: Conn) => c.messages<GameServerMessage>().filter((m) => m.type === "ack");

describe("GameRoom post-game commentary and upvotes (#630)", () => {
  it("refuses postGame in single player and never sends postGame messages there", async () => {
    const room = asRoom(new FakeStorage());
    const token = await room.setupSinglePlayer("Ann", "chao");
    const game = gameOf(room);
    game.players[0]!.alive = false;
    const c = connect(room, token);
    expect(postGames(c)).toEqual([]);
    await send(room, c, { type: "postGame", commentary: "solo", upvotes: [] });
    expect(lastMsg(c)).toEqual({ type: "error", message: "not_multiplayer" });

    game.phase = "ended";
    game.winner = "humans";
    game.ending = "sol";
    const c2 = connect(room, token, "c2");
    expect(postGames(c2)).toEqual([]);
    await send(room, c2, { type: "postGame", commentary: "solo end", upvotes: [] });
    expect(lastMsg(c2)).toEqual({ type: "error", message: "not_multiplayer" });
  });

  it("refuses living players, pre-selection, bots, unclaimed bodies, duplicate submits, and invalid upvotes", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const s = seats(6);
    s[4]!.isBot = true;
    await room.setup(s, tokensFor(6));
    const game = gameOf(room);
    game.players[5]!.unclaimed = true;

    // Living player while playing -> refused, and never sent postGame.
    const living = connect(room, "tok0");
    expect(postGames(living)).toEqual([]);
    await send(room, living, { type: "postGame", commentary: "too early", upvotes: [] });
    expect(lastMsg(living)).toEqual({ type: "error", message: "cant_submit_post_game" });

    // Pre-selection (even if dead) -> refused.
    game.preselection = true;
    game.players[1]!.alive = false;
    const preDead = connect(room, "tok1");
    expect(postGames(preDead)).toEqual([]);
    await send(room, preDead, { type: "postGame", commentary: "pre", upvotes: [] });
    expect(lastMsg(preDead)).toEqual({ type: "error", message: "cant_submit_post_game" });
    game.preselection = false;

    // Bot and unclaimed body -> refused.
    game.players[4]!.alive = false;
    game.players[5]!.alive = false;
    const bot = connect(room, "tok4");
    const unclaimed = connect(room, "tok5");
    expect(postGames(bot)).toEqual([]);
    expect(postGames(unclaimed)).toEqual([]);
    await send(room, bot, { type: "postGame", commentary: "beep", upvotes: [] });
    expect(lastMsg(bot)).toEqual({ type: "error", message: "cant_submit_post_game" });
    await send(room, unclaimed, { type: "postGame", commentary: "ghost", upvotes: [] });
    expect(lastMsg(unclaimed)).toEqual({ type: "error", message: "cant_submit_post_game" });

    // Dead player p1: invalid upvote targets (self, unknown, bot, unclaimed), >500 chars, >4 upvotes, duplicate upvotes.
    const dead = connect(room, "tok1", "c-dead");
    expect(postGames(dead)).toHaveLength(1);
    for (const badUpvotes of [["p1"], ["p99"], ["p4"], ["p5"]]) {
      await send(room, dead, { type: "postGame", commentary: "ok", upvotes: badUpvotes });
      expect(lastMsg(dead)).toEqual({ type: "error", message: "invalid_upvote" });
    }
    await send(room, dead, { type: "postGame", commentary: "x".repeat(501), upvotes: [] });
    expect(lastMsg(dead)).toEqual({ type: "error", message: "malformed_message" });
    await send(room, dead, { type: "postGame", commentary: "ok", upvotes: ["p0", "p0"] });
    expect(lastMsg(dead)).toEqual({ type: "error", message: "malformed_message" });
    await send(room, dead, { type: "postGame", commentary: "ok", upvotes: ["p0", "p2", "p3", "p4", "p5"] });
    expect(lastMsg(dead)).toEqual({ type: "error", message: "malformed_message" });

    // After game end: a second submit while the first is saving is refused as `already_submitted`, and once freed the socket is dropped (#611).
    game.phase = "ended";
    game.winner = "humans";
    game.ending = "sol";
    let unblockPut = () => {};
    const putBlocked = new Promise<void>((resolve) => (unblockPut = resolve));
    const origPut = storage.put.bind(storage);
    const putSpy = vi.spyOn(storage, "put").mockImplementationOnce(async (keyOrEntries, value) => {
      await putBlocked;
      return origPut(keyOrEntries as never, value);
    });
    const first = room.onMessage(living as never, JSON.stringify({ type: "postGame", commentary: "first", upvotes: ["p1", "p2", "p3"] }));
    await room.onMessage(living as never, JSON.stringify({ type: "postGame", commentary: "second", upvotes: [] }));
    expect(lastMsg(living)).toEqual({ type: "error", message: "already_submitted" });
    unblockPut();
    await first;
    putSpy.mockRestore();
    expect(living.closed?.code).toBe(4001);
    const sentAfter = living.sent.length;
    await send(room, living, { type: "postGame", commentary: "third", upvotes: [] });
    expect(living.sent.length).toBe(sentAfter);
  });

  it("moderates commentary like chat, blocks too many lines, and records blocked text", async () => {
    const { room, storage } = await newRoom(3);
    const game = gameOf(room);
    game.phase = "ended";
    game.winner = "humans";
    game.ending = "sol";

    const a = connect(room, "tok0");
    const b = connect(room, "tok1");
    const c = connect(room, "tok2");

    // >12 lines is refused and recorded in blocked:*
    await send(room, a, { type: "postGame", commentary: Array.from({ length: 13 }, (_, i) => `line ${i}`).join("\n"), upvotes: [] });
    expect(lastMsg(a)).toEqual({ type: "error", message: "too_many_lines" });
    const blocked = [...storage.data.entries()].filter(([k]) => k.startsWith("blocked:")).map(([, v]) => v as BlockedText);
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ by: "p0", type: "postGame", reason: "too_many_lines" });

    // Slur masked, unsafe link removed; allowlisted link kept; whitespace-only becomes null.
    const safeLink = "https://en.emushpedia.com/wiki/Daedalus";
    await send(room, a, { type: "postGame", commentary: `GG zorblaxt ${safeLink} https://evil.example.com`, upvotes: ["p1"] });
    await send(room, b, { type: "postGame", commentary: "   \n  ", upvotes: ["p0"] });

    // Both submitters leave (4001); c stays connected and sees both moderated commentaries and counts.
    expect(a.closed?.code).toBe(4001);
    expect(b.closed?.code).toBe(4001);
    const latestC = postGames(c).at(-1)!;
    expect(latestC.entries.find((e) => e.id === "p0")?.commentary).toBe(`GG ******** ${safeLink} [link removed]`);
    expect(latestC.entries.find((e) => e.id === "p0")?.upvotesReceived).toBe(1);
    expect(latestC.entries.find((e) => e.id === "p1")?.commentary).toBeNull();
    expect(latestC.entries.find((e) => e.id === "p1")?.upvotesReceived).toBe(1);
    expect(latestC.mine).toBeNull();
  });

  it("hides all post-game data from living players while playing, reveals to dead and on game end, and never leaks who upvoted whom", async () => {
    const { room, storage } = await newRoom(4);
    const game = gameOf(room);
    const inputsBefore = (storage.data.get("game") as { inputs: number }).inputs;

    // p0 and p1 are dead; p2 and p3 are alive.
    game.players[0]!.alive = false;
    game.players[1]!.alive = false;
    const p0 = connect(room, "tok0");
    const p1 = connect(room, "tok1");
    const p2 = connect(room, "tok2");
    const p3 = connect(room, "tok3");

    expect(postGames(p0)).toHaveLength(1);
    expect(postGames(p1)).toHaveLength(1);
    expect(postGames(p2)).toEqual([]);
    expect(postGames(p3)).toEqual([]);

    const sentinel = "SENTINEL_POSTGAME_COMMENT_99182";
    // Dead p0 submits (upvoting living p2 and dead p1) -> p0 leaves (4001), dead p1 sees it, living p2/p3 get nothing!
    await send(room, p0, { type: "postGame", commentary: sentinel, upvotes: ["p2", "p1"], reqId: "r-dead-leave" });
    expect(acks(p0)).toEqual([{ type: "ack", id: "r-dead-leave" }]);
    expect(p0.closed?.code).toBe(4001);

    // Living players received zero postGame messages and zero trace of sentinel.
    expect(postGames(p2)).toEqual([]);
    expect(postGames(p3)).toEqual([]);
    expect(p2.sent.join()).not.toContain(sentinel);
    expect(p3.sent.join()).not.toContain(sentinel);

    // Dead p1 received the update: sees commentary but no counts until the end, and no account names.
    const p1Latest = postGames(p1).at(-1)!;
    expect(p1Latest.entries).toEqual([
      { id: "p0", character: game.players[0]!.character, commentary: sentinel, upvotesReceived: null },
      { id: "p1", character: game.players[1]!.character, commentary: null, upvotesReceived: null },
      { id: "p2", character: game.players[2]!.character, commentary: null, upvotesReceived: null },
      { id: "p3", character: game.players[3]!.character, commentary: null, upvotesReceived: null },
    ]);
    expect(p1Latest.mine).toBeNull();
    expect(JSON.stringify(p1Latest)).not.toContain("Player ");

    // Dead p1 can upvote p0 who already left early!
    await send(room, p1, { type: "postGame", commentary: "Thanks p0", upvotes: ["p0", "p2"] });
    expect(p1.closed?.code).toBe(4001);
    expect(postGames(p2)).toEqual([]);
    expect(postGames(p3)).toEqual([]);

    // Submitting changed nothing in the game or the input record.
    expect((storage.data.get("game") as { inputs: number }).inputs).toBe(inputsBefore);
    expect([...storage.data.keys()].filter((k) => k.startsWith("input:"))).toHaveLength(inputsBefore);

    // Once the game ends, living players receive postGame with all submissions, and can submit without disconnecting.
    game.phase = "ended";
    game.winner = "humans";
    game.ending = "sol";
    const p2End = connect(room, "tok2", "c-p2-end");
    const p3End = connect(room, "tok3", "c-p3-end");
    expect(postGames(p2End).at(-1)!.entries.find((e) => e.id === "p2")?.upvotesReceived).toBe(2);
    expect(postGames(p2End).at(-1)!.entries.find((e) => e.id === "p0")?.upvotesReceived).toBe(1);
    expect(postGames(p2End).at(-1)!.mine).toBeNull();

    // p2 submits after end with a reqId: acked, then freed (4001) to return to the lobby (#631).
    await send(room, p2End, { type: "postGame", commentary: "Well played", upvotes: ["p3"], reqId: "r-end" });
    expect(acks(p2End)).toEqual([{ type: "ack", id: "r-end" }]);
    expect(p2End.closed?.code).toBe(4001);
    // p3 stays connected, sees p2's commentary and the upvote count rise, but not that p2 was the one who upvoted them.
    expect(p3End.closed).toBeNull();
    expect(postGames(p3End).at(-1)!.entries.find((e) => e.id === "p2")?.commentary).toBe("Well played");
    expect(postGames(p3End).at(-1)!.entries.find((e) => e.id === "p3")?.upvotesReceived).toBe(1);
    expect(postGames(p3End).at(-1)!.mine).toBeNull();
  });

  it("pushes postGame automatically when a player dies and when the game ends via an input", async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ["Date"] });
    try {
      const { room } = await newRoom(4, new FakeStorage(), CHEATS, { p0: "human", p1: "human", p2: "human", p3: "mush" });
      const game = gameOf(room);
      // p0 is dead and submits; p1, p2 (humans) and p3 (mush) are alive.
      game.players[0]!.alive = false;
      const p0 = connect(room, "tok0");
      const p1 = connect(room, "tok1");
      const p2 = connect(room, "tok2");
      const p3 = connect(room, "tok3");
      await send(room, p0, { type: "postGame", commentary: "gl crew", upvotes: ["p3"] });
      expect(postGames(p1)).toEqual([]);
      expect(postGames(p2)).toEqual([]);
      expect(postGames(p3)).toEqual([]);

      // Fire in p1's room kills p1 on the next cycle -> p1 is newly dead and immediately receives postGame; living p2 and p3 still get nothing.
      const p1State = game.players[1]!;
      const p2State = game.players[2]!;
      const p3State = game.players[3]!;
      p1State.room = "laboratory";
      p2State.room = "bridge";
      p3State.room = "bridge";
      p1State.hp = 1;
      p2State.hp = 1;
      game.fires.push("laboratory");
      vi.advanceTimersByTime(3 * HOUR);
      await room.onAlarm();
      expect(gameOf(room).players[1]!.alive).toBe(false);
      expect(gameOf(room).phase).toBe("playing");
      expect(postGames(p1)).toHaveLength(1);
      expect(postGames(p1)[0]!.entries.find((e) => e.id === "p0")?.commentary).toBe("gl crew");
      expect(postGames(p2)).toEqual([]);
      expect(postGames(p3)).toEqual([]);

      // Fire destroys the ship (hull 1 -> 0) on the next cycle -> game ends, so living p2 and p3 receive postGame immediately.
      gameOf(room).ship.hull = 1;
      gameOf(room).fires.push("bridge");
      vi.advanceTimersByTime(3 * HOUR);
      await room.onAlarm();
      expect(gameOf(room).phase).toBe("ended");
      expect(postGames(p2)).toHaveLength(1);
      expect(postGames(p3)).toHaveLength(1);
      expect(postGames(p3)[0]!.entries.find((e) => e.id === "p0")?.commentary).toBe("gl crew");
      expect(postGames(p3)[0]!.entries.find((e) => e.id === "p3")?.upvotesReceived).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never shows a Transfer to the dead while playing: no counts, and no message when minds move", async () => {
    const { room } = await newRoom(4, new FakeStorage(), {}, { p0: "mush", p1: "human", p2: "human", p3: "human" });
    const game = gameOf(room);
    const [mush, victim] = [game.players[0]!, game.players[1]!];
    mush.mushSkills.push("transfert");
    mush.room = victim.room = "LABORATORY";
    victim.modifiers = []; // Chun's Immunity stops a Transfer
    game.contamination[victim.id] = 1;
    game.players[2]!.alive = false;
    game.players[3]!.alive = false;
    // Dead p2 upvotes the Mush's body and leaves; dead p3 stays to read the graveyard.
    await send(room, connect(room, "tok2"), { type: "postGame", commentary: "", upvotes: ["p0"] });
    const watcher = connect(room, "tok3");
    const before = postGames(watcher).length;
    expect(postGames(watcher).at(-1)!.entries.every((e) => e.upvotesReceived === null)).toBe(true);

    await send(room, connect(room, "tok0"), { type: "action", action: { type: "body_transfer", target: victim.id } });
    expect(gameOf(room).players[1]!.mind).toBe("p0");
    expect(postGames(watcher)).toHaveLength(before);
  });

  it("follows the player's mind across a Transfer and survives room eviction", async () => {
    const storage = new FakeStorage();
    const { room } = await newRoom(3, storage);
    const game = gameOf(room);
    const char0 = game.players[0]!.character;
    const char1 = game.players[1]!.character;

    // p0 and p1 swap minds: body p0 (char0) now holds mind p1; body p1 (char1) now holds mind p0.
    swapMinds(game, game.players[0]!, game.players[1]!);
    // Dead p2 upvotes body p1 (char1, which is mind p0) and leaves.
    game.players[2]!.alive = false;
    const p2 = connect(room, "tok2");
    await send(room, p2, { type: "postGame", commentary: "Nice play", upvotes: ["p1"] });
    expect(p2.closed?.code).toBe(4001);

    // End the game and evict/reload the room from storage.
    game.phase = "ended";
    game.winner = "humans";
    game.ending = "sol";
    await (room as unknown as { persist(): Promise<void> }).persist();

    const reloaded = asRoom(storage);
    await reloaded.onStart();
    // tok0 belongs to mind p0 (now in body p1, char1); tok1 belongs to mind p1 (now in body p0, char0).
    const mind0Conn = connect(reloaded, "tok0", "reloaded-0");
    const mind1Conn = connect(reloaded, "tok1", "reloaded-1");
    await send(reloaded, mind0Conn, { type: "postGame", commentary: "I ended as char1", upvotes: ["p0"] });
    expect(mind0Conn.closed?.code).toBe(4001);

    const latest = postGames(mind1Conn).at(-1)!;
    // Mind p0 is shown on body p1 with char1, holding both its commentary and the upvote from p2.
    expect(latest.entries.find((e) => e.id === "p1")).toEqual({
      id: "p1",
      character: char1,
      commentary: "I ended as char1",
      upvotesReceived: 1,
    });
    // Mind p1 is shown on body p0 with char0, holding the upvote from mind p0.
    expect(latest.entries.find((e) => e.id === "p0")).toEqual({
      id: "p0",
      character: char0,
      commentary: null,
      upvotesReceived: 1,
    });
    expect(latest.mine).toBeNull();
  });
});

describe("GameRoom post-game permanence in D1 (#634)", () => {
  type Archiving = {
    archiver: { recordFinished(): Promise<void>; copyReplay(): Promise<void> };
    persist(): Promise<void>;
  };

  async function endAndArchive(room: ReturnType<typeof asRoom>) {
    const game = gameOf(room);
    game.phase = "ended";
    game.winner = "humans";
    game.ending = "sol";
    const inner = room as unknown as Archiving;
    await inner.persist();
    await inner.archiver.recordFinished();
    await inner.archiver.copyReplay();
  }

  it("saves early and post-end commentary and upvotes to D1 and keeps them after the room is reclaimed 48 hours later", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 6, 12));
      const db = migratedDatabase();
      const bucket = new FakeR2Bucket();
      const storage = new FakeStorage();
      const room = asRoom(storage, { DB: db, REPLAYS: bucket });
      await room.setup(seats(3), tokensFor(3), { p0: "mush" });

      // p2 dies during the game and submits early commentary + upvote.
      gameOf(room).players[2]!.alive = false;
      const p2 = connect(room, "tok2");
      await send(room, p2, { type: "postGame", commentary: "Died early, good luck!", upvotes: ["p0"] });
      expect(p2.closed?.code).toBe(4001);

      // Game ends and is listed + copied to R2: p2's early submission lands with the listing batch.
      await endAndArchive(room);
      const store = new GameStore(db);
      const atListing = (await store.finished(room.name))!;
      expect(atListing.crew.find((c) => c.seat === "p2")?.commentary).toBe("Died early, good luck!");
      expect(atListing.crew.find((c) => c.seat === "p0")?.upvotes).toBe(1);

      // p0 submits after the game ended: written immediately to D1.
      const p0 = connect(room, "tok0");
      await send(room, p0, { type: "postGame", commentary: "Close one!", upvotes: ["p1", "p2"] });
      expect(p0.closed?.code).toBe(4001);

      // 48 hours later, storage is reclaimed.
      vi.advanceTimersByTime(RECLAIM_DELAY_MS + 1000);
      await room.onAlarm();
      expect(storage.data.get("reclaimed")).toBe(true);
      expect(storage.data.get("game")).toBeUndefined();

      // Commentary and upvotes survive permanently in D1.
      const afterReclaim = (await store.finished(room.name))!;
      const bySeat = Object.fromEntries(afterReclaim.crew.map((c) => [c.seat, c]));
      expect(bySeat.p0).toMatchObject({ commentary: "Close one!", upvotes: 1 });
      expect(bySeat.p1).toMatchObject({ commentary: null, upvotes: 1 });
      expect(bySeat.p2).toMatchObject({ commentary: "Died early, good luck!", upvotes: 1 });
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't hold storage for submissions when the game has no finished-games row to attach them to", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 6, 12));
      const db = migratedDatabase();
      const storage = new FakeStorage();
      const room = asRoom(storage, { DB: db, REPLAYS: new FakeR2Bucket() });
      await room.setup(seats(3), tokensFor(3), { p0: "mush" });
      const game = gameOf(room);
      game.phase = "ended"; // no winner or ending: `finishedEntry` writes no row
      const inner = room as unknown as Archiving;
      await inner.persist();
      await inner.archiver.recordFinished();
      await inner.archiver.copyReplay();

      const p0 = connect(room, "tok0");
      await send(room, p0, { type: "postGame", commentary: "No row", upvotes: ["p1"] });
      expect(p0.closed?.code).toBe(4001);

      vi.advanceTimersByTime(RECLAIM_DELAY_MS + 1000);
      await room.onAlarm();
      expect(storage.data.get("reclaimed")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("retries a failed D1 post-game save across eviction and holds off storage reclaim until it succeeds", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.setSystemTime(Date.UTC(2026, 11, 6, 12));
      const realDb = migratedDatabase();
      let failD1 = false;
      const flakyDb: SqlDatabase = {
        prepare: (q) => realDb.prepare(q),
        batch: async (stmts) => {
          if (failD1) throw new Error("D1 unavailable");
          return realDb.batch(stmts);
        },
      };
      const bucket = new FakeR2Bucket();
      const storage = new FakeStorage();
      const room = asRoom(storage, { DB: flakyDb, REPLAYS: bucket });
      await room.setup(seats(3), tokensFor(3), { p0: "mush" });
      await endAndArchive(room);

      // D1 goes down just before p0 submits.
      failD1 = true;
      const p0 = connect(room, "tok0");
      await send(room, p0, { type: "postGame", commentary: "Saved on retry", upvotes: ["p1"] });
      // Player still leaves cleanly despite D1 outage.
      expect(p0.closed?.code).toBe(4001);

      // Room is evicted and restarted; onStart sees the pending submission.
      const reloaded = asRoom(storage, { DB: flakyDb, REPLAYS: bucket });
      await reloaded.onStart();

      // Reclaim time arrives while D1 is still down: room refuses to delete storage.
      vi.advanceTimersByTime(RECLAIM_DELAY_MS + 1000);
      await reloaded.onAlarm();
      expect(storage.data.get("reclaimed")).toBeUndefined();
      expect(storage.data.get("game")).toBeDefined();

      // D1 recovers: the next retry saves the submission, and reclaim can then proceed.
      failD1 = false;
      vi.advanceTimersByTime(HOUR);
      await reloaded.onAlarm();
      const store = new GameStore(realDb);
      const saved = (await store.finished(reloaded.name))!;
      expect(saved.crew.find((c) => c.seat === "p0")?.commentary).toBe("Saved on retry");
      expect(saved.crew.find((c) => c.seat === "p1")?.upvotes).toBe(1);
      expect(storage.data.get("reclaimed")).toBe(true);
    } finally {
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});
