// The public profile (#806): what anyone can read about an account, and what it must never say.

import { CHARACTERS, createGame, DEFAULT_CONFIG, endGame, type FinishedGamesResponse, moderateName, type PublicProfile, retireGame, type Seat } from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import { finishedEntry, GameStore } from "../src/gameStore.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { StaffStore } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let db: SqlDatabase;
let games: GameStore;
let accounts: AccountStore;

beforeEach(() => {
  db = migratedDatabase();
  games = new GameStore(db);
  accounts = new AccountStore(db);
});

async function get(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await handleAuth(new Request(`https://mush.test/api/profiles/${path}`, init), {} as Env, { store: accounts, games, now: 10 } as never);
  if (!response) throw new Error("not a route");
  return response;
}
const listed = async (path: string) => (await (await get(path)).json()) as FinishedGamesResponse;

async function account(name: string, createdAt = 1): Promise<{ id: string; publicId: string }> {
  const created = await accounts.createAccount(name, "discord", `discord-${name}`, createdAt);
  if (!created.ok) throw new Error(created.reason);
  const { id, publicId } = (await accounts.getAccount(created.account.id))!;
  return { id, publicId };
}

/** Records an ended game whose seat p0 was `accountId`'s and p1 `other`'s. */
async function record(roomId: string, endedAt: number, accountId: string, { singlePlayer = false, retired = false, other }: { singlePlayer?: boolean; retired?: boolean; other?: string } = {}) {
  const seats = [0, 1, 2].map((i): Seat => ({ id: `p${i}`, name: `Player ${i}`, isBot: false, character: CHARACTERS[i]!.id }));
  let g = createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, 7, { p0: "mush" });
  if (retired) {
    const result = retireGame(g);
    if (!result.ok) throw new Error("retire failed");
    g = result.state;
  } else endGame(g, "humans", "sol");
  const entry = finishedEntry(g, {
    roomId,
    language: "en",
    singlePlayer,
    startedAt: 1,
    endedAt,
    rulesVersion: "test",
    starts: {},
    accounts: { p0: accountId, ...(other !== undefined && { p1: other }) },
  });
  await games.recordFinished(entry!);
}

describe("GET /api/profiles/<publicId> (#806)", () => {
  it("sends the current name and creation date, and nothing else", async () => {
    const ann = await account("Ann", 5);
    await accounts.rename(ann.id, "Anna", 6);
    const response = await get(ann.publicId);
    expect(response.status).toBe(200);
    expect((await response.json()) as PublicProfile).toEqual({ publicId: ann.publicId, name: "Anna", createdAt: 5 });
  });

  it("moderates the name", async () => {
    const raw = "visit http://spam.example";
    const spam = await account(raw);
    expect(moderateName(raw)).not.toBe(raw);
    expect(((await (await get(spam.publicId)).json()) as PublicProfile).name).toBe(moderateName(raw));
  });

  it("answers the same while the player is on a ship, even to the player", async () => {
    const ann = await account("Ann");
    await record("done", 5, ann.id);
    const read = async (init?: RequestInit) => [await (await get(ann.publicId, init)).text(), await (await get(`${ann.publicId}/games`, init)).text()];
    const before = await read();
    await accounts.boardShip(ann.id, "running-ship", 9);
    const cookie = `__Host-mush2_session=${await accounts.createSession(ann.id, 1000)}`;
    // The cookie does sign Ann in, and her account is aboard.
    const me = await handleAuth(new Request("https://mush.test/api/me", { headers: { Cookie: cookie } }), {} as Env, {
      store: accounts,
      games,
      now: 10,
      staff: new StaffStore(db),
      notifications: new NotificationStore(db),
      sanctions: new SanctionStore(db),
    } as never);
    expect(await me!.json()).toMatchObject({ status: "signed_in", account: { publicId: ann.publicId, aboard: true } });
    expect(await read()).toEqual(before);
    expect(await read({ headers: { Cookie: cookie } })).toEqual(before);
    expect(before.join()).not.toContain(ann.id);
  });

  it("answers the same 404 for an unknown, deleted, internal or malformed ID", async () => {
    const ann = await account("Ann");
    const gone = await account("Gone");
    await db.prepare("DELETE FROM identities WHERE account_id = ?").bind(gone.id).run();
    await db.prepare("DELETE FROM accounts WHERE id = ?").bind(gone.id).run();
    for (const id of ["0".repeat(24), gone.publicId, ann.id, "x", "Ann"]) {
      for (const path of [id, `${id}/games`]) {
        const response = await get(path);
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({ error: "not_found" });
      }
    }
  });

  it("refuses other methods", async () => {
    const ann = await account("Ann");
    expect((await get(ann.publicId, { method: "POST" })).status).toBe(405);
    expect((await get(`${ann.publicId}/games`, { method: "POST" })).status).toBe(405);
  });
});

describe("GET /api/profiles/<publicId>/games (#806)", () => {
  it("lists only that player's finished multiplayer games, never single-player or staff-retired ones", async () => {
    const [ann, bob] = [await account("Ann"), await account("Bob")];
    await record("both", 100, ann.id, { other: bob.id });
    await record("bobs", 200, bob.id);
    await record("solo", 300, ann.id, { singlePlayer: true });
    await record("retired", 400, ann.id, { retired: true });
    await record("anns", 500, ann.id);
    const page = await listed(`${ann.publicId}/games`);
    expect(page.games.map((g) => g.id)).toEqual(["anns", "both"]);
    expect(page.next).toBeNull();
    expect((await listed(`${bob.publicId}/games`)).games.map((g) => g.id)).toEqual(["bobs", "both"]);
    // The same entries as the public list, with no internal account ID.
    expect(page.games).toEqual((await games.listFinished()).games.filter((g) => g.id !== "bobs"));
    for (const { id } of [ann, bob]) expect(JSON.stringify(page)).not.toContain(id);
  });

  it("pages newest first, and refuses a cursor it didn't make", async () => {
    const [ann, bob] = [await account("Ann"), await account("Bob")];
    for (const [i, id] of ["a", "b", "c"].entries()) await record(id, 100 + i, ann.id);
    await record("bobs", 101, bob.id);
    const first = await listed(`${ann.publicId}/games?limit=2`);
    expect(first.games.map((g) => g.id)).toEqual(["c", "b"]);
    const second = await listed(`${ann.publicId}/games?limit=2&before=${encodeURIComponent(first.next!)}`);
    expect(second.games.map((g) => g.id)).toEqual(["a"]);
    expect(second.next).toBeNull();
    expect((await get(`${ann.publicId}/games?before=nope`)).status).toBe(400);
  });

  it("reads the account's games by index, not the whole public list", async () => {
    const { results } = await db
      .prepare(
        `EXPLAIN QUERY PLAN SELECT room_id FROM games WHERE ending != 'retired' AND +single_player = 0
         AND room_id IN (SELECT room_id FROM game_players WHERE account_id = ?) ORDER BY ended_at DESC, room_id DESC LIMIT ?`,
      )
      .bind("x", 21)
      .all<{ detail: string }>();
    const plan = results.map((r) => r.detail).join("\n");
    expect(plan).toContain("game_players_account");
    expect(plan).not.toMatch(/SCAN games|games_public/);
  });
});
