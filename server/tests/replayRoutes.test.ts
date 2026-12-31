// The replay routes (#337): what is served, to whom, and that a running game, an unconfirmed copy and another
// account's single-player game return nothing.

import {
  CHARACTERS,
  type ChatMessage,
  createGame,
  DEFAULT_CONFIG,
  endGame,
  type ChunkEntry,
  fullViewFor,
  type GameState,
  HISTORY_VERSION,
  type ReplayIndex,
  replayKeys,
  retireGame,
  type Seat,
  seatStarts,
  STATE_VERSION,
  swapMinds,
} from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore } from "../src/accountStore.ts";
import {
  FinishedGameEndSchema,
  FinishedGameSchema,
  FinishedGameStatsSchema,
  NotFoundSchema,
  NotReadySchema,
  ReplayChatSchema,
  ReplayChunkSchema,
  ReplayIndexSchema,
  UnreadableSchema,
} from "../src/apiSchemas.ts";
import { handleAuth } from "../src/auth.ts";
import { finishedEntry, GameStore } from "../src/gameStore.ts";
import { asOperator, grantRole } from "../src/staff.ts";
import { StaffStore } from "../src/staffStore.ts";
import { FakeR2Bucket } from "../src/testing/fakes.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let games: GameStore;
let accounts: AccountStore;
let staff: StaffStore;
let bucket: FakeR2Bucket;

beforeEach(() => {
  const db = migratedDatabase();
  games = new GameStore(db);
  accounts = new AccountStore(db);
  staff = new StaffStore(db);
  bucket = new FakeR2Bucket();
});

const seat = (i: number): Seat => ({ id: `p${i}`, name: `Player ${i}`, isBot: false, character: CHARACTERS[i]!.id });

/** Lists an ended game under `roomId`, as its room does when the game ends. */
async function list(roomId: string, singlePlayer = false, accountsBySeat: Record<string, string> = {}): Promise<GameState> {
  const g = createGame([seat(0), seat(1), seat(2)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" });
  g.players[0]!.stats = { rooms_moved: 3 };
  endGame(g, "humans", "sol");
  const starts = Object.fromEntries(g.players.map((p) => [p.mind, { role: p.role, character: p.character }]));
  const entry = finishedEntry(g, { roomId, language: "en", singlePlayer, startedAt: 1, endedAt: 2, rulesVersion: "test", starts, accounts: accountsBySeat });
  if (!entry) throw new Error("not listed");
  await games.recordFinished(entry);
  return g;
}

const CHUNKS: ChunkEntry[][] = [
  [{ at: 10, history: { v: HISTORY_VERSION, base: { cycle: 0 } as never } }, { at: 11, history: {} }],
  [{ at: 20, history: { v: HISTORY_VERSION, full: { cycle: 1 } as never } }],
];

const CHAT: ChatMessage[] = [
  { id: 1, seq: 0, cycle: 1, at: 10, channel: "global", from: "p0", isBot: false, text: "hello" },
  { id: 2, seq: 1, cycle: 1, at: 20, channel: "global", from: "p1", isBot: false, text: "world" },
];

async function gzip(text: string): Promise<ArrayBuffer> {
  return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
}

/** Writes the chunks, chat.json.gz, and the index unless `confirmed` is false (a copy that stopped before its index). */
async function copy(roomId: string, confirmed = true, withChat = true, chunks: ChunkEntry[][] = CHUNKS): Promise<ReplayIndex> {
  for (const [n, entries] of chunks.entries()) {
    await bucket.put(replayKeys.chunk(roomId, n), await gzip(JSON.stringify(entries)), { httpMetadata: { contentType: "application/json", contentEncoding: "gzip" } });
  }
  if (withChat) {
    await bucket.put(replayKeys.chat(roomId), await gzip(JSON.stringify(CHAT)), { httpMetadata: { contentType: "application/json", contentEncoding: "gzip" } });
  }
  const index: ReplayIndex = {
    v: HISTORY_VERSION,
    roomId,
    rulesVersion: "test",
    endedAt: 2,
    seats: [{ seat: "p0", role: "mush", character: CHARACTERS[0]!.id }],
    chunks: chunks.map((entries, n) => ({ cycle: n, firstInput: n * 2, inputs: entries.length, from: entries[0]!.at, to: entries.at(-1)!.at })),
  };
  if (confirmed) {
    await bucket.put(
      replayKeys.moderation(roomId),
      JSON.stringify({ v: HISTORY_VERSION, roomId, raw: { 1: "secret raw" }, rawByInput: {}, blocked: [], rateLimited: {} }),
    );
    await bucket.put(replayKeys.index(roomId), JSON.stringify(index));
  }
  return index;
}

async function get(path: string, init: { session?: string; gzip?: boolean; method?: string } = {}): Promise<Response> {
  const headers = new Headers();
  if (init.session) headers.set("Cookie", `__Host-mush2_session=${init.session}`);
  if (init.gzip !== false) headers.set("Accept-Encoding", "gzip, br");
  const request = new Request(`https://mush.test${path}`, { headers, ...(init.method && { method: init.method }) });
  const response = await handleAuth(request, {} as Env, { store: accounts, games, replays: bucket, staff, now: 1 } as never);
  if (!response) throw new Error("not a route");
  return response;
}

async function gunzip(response: Response): Promise<unknown> {
  return JSON.parse(await new Response(response.body!.pipeThrough(new DecompressionStream("gzip"))).text());
}

async function signedIn(name: string): Promise<{ id: string; session: string }> {
  const created = await accounts.createAccount(name, "dev", name, 1);
  if (!created.ok) throw new Error(created.reason);
  return { id: created.account.id, session: await accounts.createSession(created.account.id, 1_000_000) };
}

describe("GET /api/games/<id>/replay (#337)", () => {
  it("serves a listed multiplayer game's index and chunks to anyone, cacheable", async () => {
    const index = await copy("room-1");
    await list("room-1");
    const response = await get("/api/games/room-1/replay");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    const body = await response.json();
    expect(body).toEqual(index);
    expect(ReplayIndexSchema.safeParse(body).success).toBe(true);

    const chunk = await get("/api/games/room-1/replay/1");
    expect(chunk.status).toBe(200);
    expect(chunk.headers.get("Content-Encoding")).toBe("gzip");
    expect(chunk.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    const entries = await gunzip(chunk);
    expect(entries).toEqual(CHUNKS[1]);
    expect(ReplayChunkSchema.safeParse(entries).success).toBe(true);

    const chat = await get("/api/games/room-1/replay/chat");
    expect(chat.status).toBe(200);
    expect(chat.headers.get("Content-Encoding")).toBe("gzip");
    expect(chat.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    const messages = await gunzip(chat);
    expect(messages).toEqual(CHAT);
    expect(ReplayChatSchema.safeParse(messages).success).toBe(true);
  });

  it("unzips a chunk and chat file for a client that doesn't accept gzip", async () => {
    await copy("room-1");
    await list("room-1");
    const chunk = await get("/api/games/room-1/replay/0", { gzip: false });
    expect(chunk.headers.get("Content-Encoding")).toBeNull();
    expect(await chunk.json()).toEqual(CHUNKS[0]);
    const chat = await get("/api/games/room-1/replay/chat", { gzip: false });
    expect(chat.headers.get("Content-Encoding")).toBeNull();
    expect(await chat.json()).toEqual(CHAT);
  });

  it("answers 404 for replay chat on an older replay that has no chat.json.gz", async () => {
    await copy("room-old", true, false);
    await list("room-old");
    const chat = await get("/api/games/room-old/replay/chat");
    expect(chat.status).toBe(404);
    expect(NotFoundSchema.parse(await chat.json())).toEqual({ error: "not_found" });
  });

  it("answers 404 for a chunk the index doesn't list, or a malformed one, and never serves moderation.json", async () => {
    await copy("room-1");
    await list("room-1");
    for (const n of ["2", "-1", "1.0", "x", "0000001", "moderation", "moderation.json"]) {
      expect([n, (await get(`/api/games/room-1/replay/${n}`)).status]).toEqual([n, 404]);
    }
  });

  it("serves nothing of a running game, even one with objects in the bucket", async () => {
    await copy("running");
    for (const path of ["/api/games/running/replay", "/api/games/running/replay/0", "/api/games/running/replay/chat"]) {
      const response = await get(path);
      expect(response.status).toBe(404);
      expect(NotFoundSchema.parse(await response.json())).toEqual({ error: "not_found" });
    }
  });

  it("answers not_ready, and no chunk, for a listed game whose copy isn't confirmed", async () => {
    await copy("room-1", false);
    await list("room-1");
    for (const path of ["/api/games/room-1/replay", "/api/games/room-1/replay/0", "/api/games/room-1/replay/chat"]) {
      const response = await get(path);
      expect(response.status).toBe(409);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(NotReadySchema.parse(await response.json())).toEqual({ error: "not_ready" });
    }
  });

  it("serves a single-player replay only to the account that played it, never stored", async () => {
    const ann = await signedIn("Ann");
    const bob = await signedIn("Bob");
    await copy("solo");
    await list("solo", true, { p0: ann.id });
    for (const path of ["/api/games/solo/replay", "/api/games/solo/replay/0", "/api/games/solo/replay/chat"]) {
      expect([path, (await get(path)).status]).toEqual([path, 404]);
      const other = await get(path, { session: bob.session });
      expect([path, other.status]).toEqual([path, 404]);
      expect(await other.json()).toEqual({ error: "not_found" });
      const own = await get(path, { session: ann.session });
      expect([path, own.status]).toEqual([path, 200]);
      expect(own.headers.get("Cache-Control")).toBe("no-store");
    }
    const own = await get("/api/games/solo/replay", { session: ann.session });
    expect(JSON.stringify(await own.json())).not.toContain(ann.id);
  });

  it("refuses a malformed room ID and other methods", async () => {
    expect((await get("/api/games/a%20b/replay")).status).toBe(404);
    expect((await get(`/api/games/${"a".repeat(65)}/replay`)).status).toBe(404);
    expect((await get("/api/games/room-1/replay", { method: "POST" })).status).toBe(405);
    expect((await get("/api/games/room-1/replay/0", { method: "DELETE" })).status).toBe(405);
  });
});

describe("GET /api/games/<id> (#368)", () => {
  it("serves a listed multiplayer game's entry to anyone, the same as the list's, asked for again each time (#663)", async () => {
    await list("room-1");
    const response = await get("/api/games/room-1");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, no-cache");
    const body = await response.json();
    expect(FinishedGameSchema.safeParse(body).success).toBe(true);
    expect(body).toEqual((await get("/api/games").then((r) => r.json())).games[0]);
    expect(body.singlePlayer).toBe(false);
  });

  it("answers whether or not the replay's copy is confirmed", async () => {
    await copy("room-1", false);
    await list("room-1");
    expect((await get("/api/games/room-1")).status).toBe(200);
  });

  it("answers 404 for a running game, even one with objects in the bucket", async () => {
    await copy("running");
    const response = await get("/api/games/running");
    expect(response.status).toBe(404);
    expect(NotFoundSchema.parse(await response.json())).toEqual({ error: "not_found" });
  });

  it("serves a single-player game only to the account that played it, never stored, without account IDs", async () => {
    const ann = await signedIn("Ann");
    const bob = await signedIn("Bob");
    await list("solo", true, { p0: ann.id });
    expect((await get("/api/games/solo")).status).toBe(404);
    const other = await get("/api/games/solo", { session: bob.session });
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: "not_found" });
    const own = await get("/api/games/solo", { session: ann.session });
    expect(own.status).toBe(200);
    expect(own.headers.get("Cache-Control")).toBe("no-store");
    const text = await own.text();
    expect(text).not.toContain(ann.id);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ id: "solo", winner: "humans", ending: "sol", singlePlayer: true });
    expect(FinishedGameSchema.safeParse(body).success).toBe(true);
  });

  it("refuses a malformed room ID and other methods", async () => {
    expect((await get("/api/games/a%20b")).status).toBe(404);
    expect((await get(`/api/games/${"a".repeat(65)}`)).status).toBe(404);
    await list("room-1");
    expect((await get("/api/games/room-1", { method: "POST" })).status).toBe(405);
  });

  it("serves a staff-retired ship's summary and replay only to staff, never cached (#353)", async () => {
    const player = await signedIn("Player");
    const mod = await signedIn("Mod");
    const admin = await signedIn("Admin");
    const staffDeps = { accounts, staff, now: 1 };
    await grantRole(staffDeps, asOperator(staffDeps, "grant"), "moderator", "Mod", null);
    await grantRole(staffDeps, asOperator(staffDeps, "grant"), "admin", "Admin", null);

    const retired = retireGame(createGame([seat(0), seat(1), seat(2)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" }));
    if (!retired.ok) throw new Error("retire failed");
    const starts = Object.fromEntries(retired.state.players.map((p) => [p.mind, { role: p.role, character: p.character }]));
    await games.recordFinished(
      finishedEntry(retired.state, {
        roomId: "retired-room",
        language: "en",
        singlePlayer: false,
        startedAt: 1,
        endedAt: 2,
        rulesVersion: "test",
        starts,
        accounts: { p0: player.id },
      })!,
    );
    await copy("retired-room");

    // Signed out and regular players (even one who played in that ship) get 404 on summary, index, and chunk.
    for (const path of ["/api/games/retired-room", "/api/games/retired-room/replay", "/api/games/retired-room/replay/0"]) {
      expect((await get(path)).status).toBe(404);
      expect((await get(path, { session: player.session })).status).toBe(404);
    }

    // Moderators and admins can read summary, index, and chunks, always with Cache-Control: no-store.
    for (const who of [mod, admin]) {
      const summary = await get("/api/games/retired-room", { session: who.session });
      expect(summary.status).toBe(200);
      expect(summary.headers.get("Cache-Control")).toBe("no-store");
      const summaryBody = await summary.json();
      expect(summaryBody).toMatchObject({ id: "retired-room", winner: null, ending: "retired", singlePlayer: false });
      expect(FinishedGameSchema.safeParse(summaryBody).success).toBe(true);

      const index = await get("/api/games/retired-room/replay", { session: who.session });
      expect(index.status).toBe(200);
      expect(index.headers.get("Cache-Control")).toBe("no-store");

      const chunk = await get("/api/games/retired-room/replay/0", { session: who.session });
      expect(chunk.status).toBe(200);
      expect(chunk.headers.get("Cache-Control")).toBe("no-store");
    }
  });
});

describe("GET /api/games/<id>/stats (#568)", () => {
  it("serves a listed multiplayer game's stats to anyone, cacheable, and the summary and list never carry them", async () => {
    await list("room-1");
    const response = await get("/api/games/room-1/stats");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600");
    const body = FinishedGameStatsSchema.parse(await response.json());
    expect(body.crew.p0).toEqual({ rooms_moved: 3 });
    expect(body.shipStats).not.toBeNull();
    expect(await get("/api/games/room-1").then((r) => r.text())).not.toContain("rooms_moved");
    expect(await get("/api/games").then((r) => r.text())).not.toContain("rooms_moved");
  });

  it("answers 404 for a running or unknown game, a malformed ID, and 405 for other methods", async () => {
    await copy("running");
    expect((await get("/api/games/running/stats")).status).toBe(404);
    expect((await get("/api/games/a%20b/stats")).status).toBe(404);
    await list("room-1");
    expect((await get("/api/games/room-1/stats", { method: "POST" })).status).toBe(405);
  });

  it("serves a single-player game's stats only to the account that played it, never stored, without account IDs", async () => {
    const ann = await signedIn("Ann");
    const bob = await signedIn("Bob");
    await list("solo", true, { p0: ann.id });
    expect((await get("/api/games/solo/stats")).status).toBe(404);
    expect((await get("/api/games/solo/stats", { session: bob.session })).status).toBe(404);
    const own = await get("/api/games/solo/stats", { session: ann.session });
    expect(own.status).toBe(200);
    expect(own.headers.get("Cache-Control")).toBe("no-store");
    const text = await own.text();
    expect(text).not.toContain(ann.id);
    expect(FinishedGameStatsSchema.parse(JSON.parse(text)).crew.p0).toEqual({ rooms_moved: 3 });
  });

  it("serves a staff-retired ship's (null) stats only to staff, never cached", async () => {
    const player = await signedIn("Player");
    const mod = await signedIn("Mod");
    const staffDeps = { accounts, staff, now: 1 };
    await grantRole(staffDeps, asOperator(staffDeps, "grant"), "moderator", "Mod", null);
    const retired = retireGame(createGame([seat(0), seat(1), seat(2)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" }));
    if (!retired.ok) throw new Error("retire failed");
    const starts = Object.fromEntries(retired.state.players.map((p) => [p.mind, { role: p.role, character: p.character }]));
    await games.recordFinished(
      finishedEntry(retired.state, { roomId: "retired-room", language: "en", singlePlayer: false, startedAt: 1, endedAt: 2, rulesVersion: "test", starts, accounts: { p0: player.id } })!,
    );
    expect((await get("/api/games/retired-room/stats")).status).toBe(404);
    expect((await get("/api/games/retired-room/stats", { session: player.session })).status).toBe(404);
    const own = await get("/api/games/retired-room/stats", { session: mod.session });
    expect(own.status).toBe(200);
    expect(own.headers.get("Cache-Control")).toBe("no-store");
    expect(FinishedGameStatsSchema.parse(await own.json())).toEqual({ shipStats: null, crew: { p0: null, p1: null, p2: null } });
  });
});

/** Chunks whose last frame is a full copy of `state`, as a room records a `cycle` input. */
function chunksOf(state: GameState): ChunkEntry[][] {
  return [
    CHUNKS[0]!,
    [{ at: 30, history: { v: HISTORY_VERSION, full: fullViewFor(state, seatStarts(state)), build: { stateVersion: STATE_VERSION, rulesVersion: "test" } } }],
  ];
}

describe("GET /api/games/<id>/end (#792)", () => {
  it("serves a listed multiplayer game's end to anyone, asked for again each time, with D1's commentary and upvotes", async () => {
    const ann = await signedIn("Ann");
    const g = await list("room-1", false, { p0: ann.id });
    await games.recordPostGame("room-1", "p1", { commentary: "gg", upvotes: ["p0"] });
    await copy("room-1", true, true, chunksOf(g));
    const response = await get("/api/games/room-1/end");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, no-cache");
    const text = await response.text();
    expect(text).not.toContain(ann.id);
    const body = FinishedGameEndSchema.parse(JSON.parse(text));
    expect(body).toMatchObject({ winner: "humans", ending: "sol", singlePlayer: false, cyclesPerDay: g.config.cyclesPerDay });
    expect(body.crew.map((c) => c.id)).toEqual(["p0", "p1", "p2"]);
    expect(body.crew[0]).toMatchObject({ role: "mush" });
    expect(body.humansLeft).toEqual(g.humansLeft);
    expect(body.humansLeft!.moments[0]).toMatchObject({ kind: "chosen", mind: "p0" });
    expect(body.postGame).toEqual({ p0: { commentary: null, upvotes: 1 }, p1: { commentary: "gg", upvotes: 0 }, p2: { commentary: null, upvotes: 0 } });
    // Only the end screen's fields: nothing of the state itself (rooms, items, the RNG, the log).
    expect(Object.keys(body).sort()).toEqual(["crew", "cycle", "cyclesPerDay", "ending", "finalTrackers", "humansLeft", "postGame", "rebels", "shipStats", "singlePlayer", "winner"]);
  });

  it("shows each account's current name by the seat playing the body, and a deleted account as deleted (#968)", async () => {
    const ann = await signedIn("Ann");
    const bob = await signedIn("Bob");
    const g = createGame([seat(0), seat(1), seat(2)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" });
    // Ann's mind (p0) ends in body p1, and Bob's (p1) in body p0.
    swapMinds(g, g.players.find((p) => p.id === "p0")!, g.players.find((p) => p.id === "p1")!);
    endGame(g, "mush", "humans_dead");
    const accountsBySeat = { p0: ann.id, p1: bob.id };
    await games.recordFinished(finishedEntry(g, { roomId: "room-1", language: "en", singlePlayer: false, startedAt: 1, endedAt: 2, rulesVersion: "test", starts: seatStarts(g), accounts: accountsBySeat })!);
    await copy("room-1", true, true, chunksOf(g));
    expect(await accounts.rename(ann.id, "Zoe", 5)).toBe("ok");
    const text = await (await get("/api/games/room-1/end")).text();
    expect(text).not.toContain("Ann");
    expect(text).not.toContain("Player ");
    const crew = Object.fromEntries(FinishedGameEndSchema.parse(JSON.parse(text)).crew.map((c) => [c.id, c]));
    expect(crew.p1).toMatchObject({ name: "Zoe" });
    expect(crew.p0).toMatchObject({ name: "Bob" });
    expect(crew.p2).toMatchObject({ name: null, deleted: true });
  });

  it("keys commentary and upvotes by body after a Transfer, and leaves out bots", async () => {
    const g = createGame([seat(0), seat(1), seat(2), { ...seat(4), id: "p3", isBot: true }], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" });
    // Seat p1's mind ends in body p0 and seat p0's in body p1.
    swapMinds(g, g.players.find((p) => p.id === "p0")!, g.players.find((p) => p.id === "p1")!);
    endGame(g, "mush", "humans_dead");
    const entry = finishedEntry(g, { roomId: "room-t", language: "en", singlePlayer: false, startedAt: 1, endedAt: 2, rulesVersion: "test", starts: seatStarts(g), accounts: {} });
    await games.recordFinished(entry!);
    await games.recordPostGame("room-t", "p1", { commentary: "from seat p1", upvotes: ["p2"] });
    await copy("room-t", true, true, chunksOf(g));
    const body = FinishedGameEndSchema.parse(await (await get("/api/games/room-t/end")).json());
    expect(body.postGame).toEqual({ p0: { commentary: "from seat p1", upvotes: 0 }, p1: { commentary: null, upvotes: 0 }, p2: { commentary: null, upvotes: 1 } });
  });

  it("answers not_ready without a confirmed copy, and 404 for a running or unknown game", async () => {
    const g = await list("room-1");
    await copy("room-1", false, true, chunksOf(g));
    const response = await get("/api/games/room-1/end");
    expect(response.status).toBe(409);
    expect(NotReadySchema.parse(await response.json())).toEqual({ error: "not_ready" });
    await copy("running", true, true, chunksOf(g));
    expect((await get("/api/games/running/end")).status).toBe(404);
    expect((await get("/api/games/nope/end")).status).toBe(404);
    expect((await get("/api/games/a%20b/end")).status).toBe(404);
  });

  it("answers unreadable for a last frame it can't read or that hasn't ended", async () => {
    await list("garbage");
    await copy("garbage");
    const garbage = await get("/api/games/garbage/end");
    expect(garbage.status).toBe(409);
    expect(UnreadableSchema.parse(await garbage.json())).toEqual({ error: "end_unreadable" });

    await list("running-frame");
    const running = createGame([seat(0), seat(1), seat(2)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" });
    await copy("running-frame", true, true, chunksOf(running));
    const notEnded = await get("/api/games/running-frame/end");
    expect(notEnded.status).toBe(409);
    expect(await notEnded.json()).toEqual({ error: "end_unreadable" });
  });

  it("serves a single-player game's end only to the account that played it, never stored, without a post-game", async () => {
    const ann = await signedIn("Ann");
    const bob = await signedIn("Bob");
    const g = await list("solo", true, { p0: ann.id });
    await copy("solo", true, true, chunksOf(g));
    expect((await get("/api/games/solo/end")).status).toBe(404);
    expect((await get("/api/games/solo/end", { session: bob.session })).status).toBe(404);
    const own = await get("/api/games/solo/end", { session: ann.session });
    expect(own.status).toBe(200);
    expect(own.headers.get("Cache-Control")).toBe("no-store");
    const text = await own.text();
    expect(text).not.toContain(ann.id);
    expect(FinishedGameEndSchema.parse(JSON.parse(text))).toMatchObject({ singlePlayer: true, postGame: null });
  });

  it("answers unreadable to staff for a staff-retired ship, and 404 to everyone else", async () => {
    const mod = await signedIn("Mod");
    const staffDeps = { accounts, staff, now: 1 };
    await grantRole(staffDeps, asOperator(staffDeps, "grant"), "moderator", "Mod", null);
    const retired = retireGame(createGame([seat(0), seat(1), seat(2)], { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" }));
    if (!retired.ok) throw new Error("retire failed");
    await games.recordFinished(
      finishedEntry(retired.state, { roomId: "retired-room", language: "en", singlePlayer: false, startedAt: 1, endedAt: 2, rulesVersion: "test", starts: seatStarts(retired.state), accounts: {} })!,
    );
    await copy("retired-room", true, true, chunksOf(retired.state));
    expect((await get("/api/games/retired-room/end")).status).toBe(404);
    const own = await get("/api/games/retired-room/end", { session: mod.session });
    expect(own.status).toBe(409);
    expect(own.headers.get("Cache-Control")).toBe("no-store");
    expect(await own.json()).toEqual({ error: "end_unreadable" });
  });

  it("refuses other methods", async () => {
    expect((await get("/api/games/room-1/end", { method: "POST" })).status).toBe(405);
  });
});
