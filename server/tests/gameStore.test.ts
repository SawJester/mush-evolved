import { CHARACTERS, createGame, type FinishedGamesResponse, DEFAULT_CONFIG, endGame, type GameState, MAX_GAMES_PAGE, moderateName, retireGame, type Seat, swapMinds } from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import { decodeCursor, encodeCursor, type FinishedContext, finishedEntry, GameStore } from "../src/gameStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let db: SqlDatabase;
let store: GameStore;
let accounts: AccountStore;

beforeEach(() => {
  db = migratedDatabase();
  store = new GameStore(db);
  accounts = new AccountStore(db);
});

const seat = (i: number, isBot = false): Seat => ({ id: `p${i}`, name: `Player ${i}`, isBot, character: CHARACTERS[i]!.id });

/** Three seats, p0 an alpha Mush; the Mush are chosen at launch (no pre-selection). */
function game(): GameState {
  return createGame([seat(0), seat(1), seat(2, true)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" });
}

/** The starts GameRoom notes when the Mush are chosen. */
const startsOf = (g: GameState) => Object.fromEntries(g.players.map((p) => [p.mind, { role: p.role, character: p.character }]));

const context = (g: GameState, over: Partial<FinishedContext> = {}): FinishedContext => ({
  roomId: "room-1",
  language: "en",
  singlePlayer: false,
  startedAt: 100,
  endedAt: 200,
  rulesVersion: "test",
  starts: startsOf(g),
  accounts: {},
  ...over,
});

async function account(name: string): Promise<string> {
  const created = await accounts.createAccount(name, "dev", name, 1);
  if (!created.ok) throw new Error(created.reason);
  return created.account.id;
}

/** An ended game recorded under `roomId`, ending at `endedAt`. */
async function record(roomId: string, endedAt: number, singlePlayer = false, accountsBySeat: Record<string, string> = {}): Promise<void> {
  const g = game();
  endGame(g, "humans", "sol");
  const entry = finishedEntry(g, context(g, { roomId, endedAt, singlePlayer, accounts: accountsBySeat }));
  if (!entry) throw new Error("not recorded");
  await store.recordFinished(entry);
}

describe("finishedEntry", () => {
  it("refuses a game that hasn't ended, so a running game can't be listed", () => {
    const g = game();
    expect(g.phase).toBe("playing");
    expect(finishedEntry(g, context(g))).toBeNull();
  });

  it("records each seat's start and end role and character across a conversion and a Transfer", () => {
    const g = game();
    const starts = startsOf(g);
    // p1 is converted (a beta Mush), and the alpha Mush p0 transfers into p2's body.
    const p1 = g.players.find((p) => p.id === "p1")!;
    p1.role = "mush";
    p1.alpha = false;
    swapMinds(g, g.players.find((p) => p.id === "p0")!, g.players.find((p) => p.id === "p2")!);
    g.players.find((p) => p.id === "p0")!.alive = false;
    endGame(g, "mush", "humans_dead");
    const entry = finishedEntry(g, context(g, { starts, accounts: { p0: "acc-0", p1: "acc-1" } }));
    const bySeat = Object.fromEntries(entry!.crew.map((c) => [c.seat, c]));
    // Seat p0 (alpha) now plays p2's character; seat p2 (a bot) plays p0's body, which died.
    expect(bySeat.p0).toMatchObject({
      accountId: "acc-0",
      startCharacter: CHARACTERS[0]!.id,
      endCharacter: CHARACTERS[2]!.id,
      startRole: "mush",
      endRole: "mush",
      alive: true,
    });
    expect(bySeat.p2).toMatchObject({ accountId: null, isBot: true, startCharacter: CHARACTERS[2]!.id, endCharacter: CHARACTERS[0]!.id, alive: false });
    expect(bySeat.p1).toMatchObject({ startRole: "human", endRole: "mush", startCharacter: CHARACTERS[1]!.id, endCharacter: CHARACTERS[1]!.id });
    expect(entry).toMatchObject({ id: "room-1", language: "en", winner: "mush", ending: "humans_dead", cycles: g.cycle, startedAt: 100, endedAt: 200 });
  });

  it("counts every seat human at the start when the game ended before the Mush were chosen", () => {
    const g = game();
    endGame(g, "mush", "ship_destroyed");
    const entry = finishedEntry(g, context(g, { starts: {} }));
    expect(entry!.crew.map((c) => c.startRole)).toEqual(["human", "human", "human"]);
    expect(entry!.crew.map((c) => c.startCharacter)).toEqual(entry!.crew.map((c) => c.endCharacter));
  });

  it("skips a single-player game whose player had no account", () => {
    const g = game();
    endGame(g, "humans", "sol");
    expect(finishedEntry(g, context(g, { singlePlayer: true }))).toBeNull();
    expect(finishedEntry(g, context(g, { singlePlayer: true, accounts: { p0: "acc" } }))).toMatchObject({ singlePlayer: true });
  });
});

describe("GameStore", () => {
  it("writes a game once: writing it again changes nothing", async () => {
    const ann = await account("Ann");
    await record("room-1", 200, false, { p0: ann });
    await record("room-1", 999, false, { p0: ann });
    const { games } = await store.listFinished();
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ id: "room-1", endedAt: 200, language: "en", winner: "humans", ending: "sol" });
    expect(games[0]!.crew.map((c) => c.seat)).toEqual(["p0", "p1", "p2"]);
    // The account is stored, never listed.
    expect(JSON.stringify(games)).not.toContain(ann);
    const row = await db.prepare("SELECT account_id AS accountId FROM game_players WHERE room_id = ? AND seat = ?").bind("room-1", "p0").first<{ accountId: string }>();
    expect(row?.accountId).toBe(ann);
  });

  it("lists newest first, leaving out single-player games", async () => {
    const ann = await account("Ann");
    await record("a", 100);
    await record("solo", 300, true, { p0: ann });
    await record("b", 200);
    expect((await store.listFinished()).games.map((g) => g.id)).toEqual(["b", "a"]);
  });

  it("pages by cursor, and a game that ends between pages doesn't shift the next page", async () => {
    for (let i = 0; i < 5; i++) await record(`g${i}`, 100 + i);
    // Two games ending at the same time are ordered by room ID.
    await record("g5", 104);
    const first = await store.listFinished({ limit: 2 });
    expect(first.games.map((g) => g.id)).toEqual(["g5", "g4"]);
    await record("new", 1000);
    const second = await store.listFinished({ limit: 2, before: first.next! });
    expect(second.games.map((g) => g.id)).toEqual(["g3", "g2"]);
    const third = await store.listFinished({ limit: 2, before: second.next! });
    expect(third.games.map((g) => g.id)).toEqual(["g1", "g0"]);
    expect(third.next).toBeNull();
  });

  it("shows each account's current name, moderated, and never stores the name at the time (#968)", async () => {
    const raw = "visit http://spam.example";
    const ann = await account("Ann");
    await record("g1", 1, false, { p0: ann, p1: await account(raw) });
    const crew = async () => (await store.listFinished()).games[0]!.crew.map(({ name, deleted, isBot }) => ({ name, deleted, isBot }));
    expect(moderateName(raw)).not.toBe(raw);
    // p2 is a bot: no name, and not a deleted account.
    const others = [
      { name: moderateName(raw), deleted: undefined, isBot: false },
      { name: null, deleted: undefined, isBot: true },
    ];
    expect(await crew()).toEqual([{ name: "Ann", deleted: undefined, isBot: false }, ...others]);
    expect(await accounts.rename(ann, "Zoe", 5)).toBe("ok");
    expect(await crew()).toEqual([{ name: "Zoe", deleted: undefined, isBot: false }, ...others]);
    const { results } = await db.prepare("SELECT DISTINCT name FROM game_players").bind().all<{ name: string }>();
    expect(results).toEqual([{ name: "" }]);
  });

  it("marks a seat whose account no longer exists as deleted, and gives it no name (#968)", async () => {
    const ann = await account("Ann");
    await record("g1", 1, false, { p0: ann });
    await db.prepare("UPDATE game_players SET account_id = NULL WHERE account_id = ?").bind(ann).run();
    expect((await store.finished("g1"))!.crew[0]).toMatchObject({ seat: "p0", name: null, deleted: true });
  });

  it("caps the page size", async () => {
    for (let i = 0; i <= MAX_GAMES_PAGE; i++) await record(`g${String(i).padStart(2, "0")}`, i);
    const page = await store.listFinished({ limit: 1000 });
    expect(page.games).toHaveLength(MAX_GAMES_PAGE);
    expect(page.next).not.toBeNull();
  });

  it("stores commentary and upvotes from listing and later submissions, joinable to accounts, without leaking them publicly (#634)", async () => {
    const ann = await account("Ann");
    const bob = await account("Bob");
    const g = game();
    endGame(g, "humans", "sol");
    const preListing = new Map([["p0", { commentary: "Early gg", upvotes: ["p1"] }]]);
    const entry = finishedEntry(g, context(g, { roomId: "pg-1", accounts: { p0: ann, p1: bob }, postGame: preListing }))!;
    await store.recordFinished(entry);
    // Repeat listing write is idempotent.
    await store.recordFinished(entry);

    // Later post-end submission from p1, plus an idempotent retry and an empty submission.
    await store.recordPostGame("pg-1", "p1", { commentary: "Great teamwork!", upvotes: ["p0"] });
    await store.recordPostGame("pg-1", "p1", { commentary: "Should not overwrite", upvotes: ["p0"] });
    await store.recordPostGame("pg-1", "p2", { commentary: null, upvotes: [] });

    const listed = (await store.listFinished()).games[0]!;
    const single = (await store.finished("pg-1"))!;
    for (const view of [listed, single]) {
      const bySeat = Object.fromEntries(view.crew.map((c) => [c.seat, c]));
      expect(bySeat.p0).toMatchObject({ commentary: "Early gg", upvotes: 1 });
      expect(bySeat.p1).toMatchObject({ commentary: "Great teamwork!", upvotes: 1 });
      expect(bySeat.p2).toMatchObject({ commentary: null, upvotes: 0 });
      // Public responses never expose account IDs or who upvoted whom.
      const serialized = JSON.stringify(view);
      expect(serialized).not.toContain(ann);
      expect(serialized).not.toContain(bob);
      expect(serialized).not.toContain("fromSeat");
    }

    // Who upvoted whom is stored in D1 and joinable to accounts for future profiles.
    const { results: receivedByAccount } = await db
      .prepare(
        `SELECT gp.account_id AS accountId, COUNT(*) AS received
         FROM game_upvotes gu
         JOIN game_players gp ON gp.room_id = gu.room_id AND gp.seat = gu.to_seat
         WHERE gp.account_id IS NOT NULL
         GROUP BY gp.account_id`,
      )
      .all<{ accountId: string; received: number }>();
    expect(receivedByAccount.sort((a, b) => a.accountId.localeCompare(b.accountId))).toEqual(
      [
        { accountId: ann, received: 1 },
        { accountId: bob, received: 1 },
      ].sort((a, b) => a.accountId.localeCompare(b.accountId)),
    );
  });

  it("credits commentary and upvotes to the player, in the body they ended in, after a Transfer (#634)", async () => {
    const g = game();
    const [body0, body1] = [g.players.find((p) => p.id === "p0")!, g.players.find((p) => p.id === "p1")!];
    // Submissions are keyed by seat (the mind): p0 upvotes the player p1, wherever they end up.
    const postGame = new Map([
      ["p0", { commentary: "From p0", upvotes: ["p1"] }],
      ["p1", { commentary: "From p1", upvotes: [] }],
    ]);
    swapMinds(g, body0, body1);
    endGame(g, "humans", "sol");
    await store.recordFinished(finishedEntry(g, context(g, { roomId: "pg-transfer", postGame }))!);

    const bySeat = Object.fromEntries((await store.finished("pg-transfer"))!.crew.map((c) => [c.seat, c]));
    // Seat p1 ended in body p0, and the upvote and its commentary went with it.
    expect(bySeat.p1).toMatchObject({ endCharacter: body0.character, commentary: "From p1", upvotes: 1 });
    expect(bySeat.p0).toMatchObject({ endCharacter: body1.character, commentary: "From p0", upvotes: 0 });
  });

  it("never stores commentary or upvotes for single-player games (#634)", async () => {
    const ann = await account("Ann");
    const g = game();
    endGame(g, "humans", "sol");
    const entry = finishedEntry(
      g,
      context(g, {
        roomId: "solo-pg",
        singlePlayer: true,
        accounts: { p0: ann },
        postGame: new Map([["p0", { commentary: "Should not be kept", upvotes: ["p1"] }]]),
      }),
    )!;
    expect(entry.upvotes).toEqual([]);
    expect(entry.crew.every((c) => c.commentary === null)).toBe(true);
    await store.recordFinished(entry);
    const saved = (await store.finished("solo-pg"))!;
    expect(saved.crew.every((c) => c.commentary === null && c.upvotes === 0)).toBe(true);
    const { results } = await db.prepare("SELECT * FROM game_upvotes WHERE room_id = ?").bind("solo-pg").all();
    expect(results).toEqual([]);
  });
});

describe("stats in the record (#568)", () => {
  /** Gives each body a stat or two, and the ship one, then ends the game. */
  function playedGame(): GameState {
    const g = game();
    const [p0, p1] = [g.players.find((p) => p.id === "p0")!, g.players.find((p) => p.id === "p1")!];
    p0.stats = { rooms_moved: 4, ap_spent: 9 };
    p1.stats = { rooms_moved: 2 };
    g.shipStats = { rooms_moved: 6, lowest_hull_reached: 0 };
    return g;
  }

  it("keeps the ship's and every seat's whole maps, and never lists them", async () => {
    const g = playedGame();
    endGame(g, "humans", "sol");
    await store.recordFinished(finishedEntry(g, context(g))!);
    const stats = await store.finishedStats("room-1");
    expect(stats?.shipStats).toMatchObject({ rooms_moved: 6, lowest_hull_reached: 0 });
    expect(stats?.crew.p0).toEqual({ rooms_moved: 4, ap_spent: 9 });
    expect(stats?.crew.p1).toEqual({ rooms_moved: 2 });
    // Recorded with nothing in it is an empty map, not null.
    expect(stats?.crew.p2).toEqual({});
    expect(Object.keys(stats!.crew)).toEqual(["p0", "p1", "p2"]);
    const listed = JSON.stringify(await store.listFinished());
    expect(listed).not.toContain("rooms_moved");
    expect(listed).not.toContain("shipStats");
  });

  it("keeps a player's stats on their seat after a Transfer", async () => {
    const g = playedGame();
    swapMinds(g, g.players.find((p) => p.id === "p0")!, g.players.find((p) => p.id === "p2")!);
    endGame(g, "mush", "humans_dead");
    await store.recordFinished(finishedEntry(g, context(g))!);
    const stats = await store.finishedStats("room-1");
    expect(stats?.crew.p0).toEqual({ rooms_moved: 4, ap_spent: 9 });
    expect(stats?.crew.p2).toEqual({});
  });

  it("keeps a signed-in single-player game's stats", async () => {
    const ann = await account("Ann");
    const g = playedGame();
    endGame(g, "humans", "sol");
    await store.recordFinished(finishedEntry(g, context(g, { roomId: "solo", singlePlayer: true, accounts: { p0: ann } }))!);
    const stats = await store.finishedStats("solo");
    expect(stats?.crew.p0).toEqual({ rooms_moved: 4, ap_spent: 9 });
    expect(stats?.shipStats).toMatchObject({ rooms_moved: 6 });
  });

  it("stores null, not zeros, for a staff-retired ship", async () => {
    const retired = retireGame(playedGame());
    if (!retired.ok) throw new Error("retire failed");
    await store.recordFinished(finishedEntry(retired.state, context(retired.state))!);
    expect(await store.finishedStats("room-1")).toEqual({ shipStats: null, crew: { p0: null, p1: null, p2: null } });
  });

  it("lists each seat's final glory and the ship's cycles per day; null where not recorded", async () => {
    const g = game();
    endGame(g, "humans", "sol");
    g.players[0]!.glory.score = 17;
    await store.recordFinished(finishedEntry(g, context(g, { roomId: "glory" }))!);
    await record("old", 100);
    await db.prepare("UPDATE games SET cycles_per_day = NULL WHERE room_id = ?").bind("old").run();
    await db.prepare("UPDATE game_players SET glory = NULL WHERE room_id = ?").bind("old").run();
    const byId = Object.fromEntries((await store.listFinished()).games.map((game) => [game.id, game]));
    expect(byId.glory!.cyclesPerDay).toBe(g.config.cyclesPerDay);
    expect(byId.glory!.crew[0]!.glory).toBe(17);
    expect(byId.old!.cyclesPerDay).toBeNull();
    expect(byId.old!.crew.every((c) => c.glory === null)).toBe(true);
  });

  it("stores no glory for a staff-retired ship", async () => {
    const retired = retireGame(playedGame());
    if (!retired.ok) throw new Error("retire failed");
    await store.recordFinished(finishedEntry(retired.state, context(retired.state))!);
    const { results } = await db.prepare("SELECT glory FROM game_players WHERE room_id = ?").bind("room-1").all<{ glory: number | null }>();
    expect(results.map((r) => r.glory)).toEqual([null, null, null]);
  });

  it("reads null for a game recorded before stats were kept, and null for an unknown game", async () => {
    await record("old", 200);
    await db.prepare("UPDATE games SET ship_stats = NULL WHERE room_id = ?").bind("old").run();
    await db.prepare("UPDATE game_players SET stats = NULL WHERE room_id = ?").bind("old").run();
    expect(await store.finishedStats("old")).toEqual({ shipStats: null, crew: { p0: null, p1: null, p2: null } });
    expect(await store.finishedStats("nope")).toBeNull();
  });
});

describe("cursors", () => {
  it("round-trip, and anything else is refused", () => {
    const cursor = { endedAt: 1_700_000_000_000, roomId: "0b4c2a9e-1f3d-4c5e-9a7b-2d6e8f0a1b3c" };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
    for (const bad of ["", "12", ":abc", "12:", "x:abc", "12:a b", "12:a'--", `12:${"a".repeat(65)}`]) expect(decodeCursor(bad)).toBeNull();
  });
});

describe("GET /api/games", () => {
  async function get(query = ""): Promise<Response> {
    const response = await handleAuth(new Request(`https://mush.test/api/games${query}`), {} as Env, { store: accounts, games: store, now: 1 } as never);
    if (!response) throw new Error("not a route");
    return response;
  }

  it("pages through finished multiplayer games, newest first, without account IDs", async () => {
    const ann = await account("Ann");
    await record("a", 100, false, { p0: ann });
    await record("b", 200);
    await record("solo", 300, true, { p0: ann });
    const first = (await (await get("?limit=1")).json()) as FinishedGamesResponse;
    expect(first.games.map((g) => g.id)).toEqual(["b"]);
    const second = (await (await get(`?limit=1&before=${encodeURIComponent(first.next!)}`)).json()) as FinishedGamesResponse;
    expect(second.games.map((g) => g.id)).toEqual(["a"]);
    expect(second.next).toBeNull();
    expect(JSON.stringify(second)).not.toContain(ann);
  });

  it("refuses a cursor it didn't make, and other methods", async () => {
    const bad = await get("?before=1%3B%20DROP");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "invalid_cursor" });
    const post = await handleAuth(new Request("https://mush.test/api/games", { method: "POST" }), {} as Env, { store: accounts, games: store, now: 1 } as never);
    expect(post?.status).toBe(405);
  });
});
