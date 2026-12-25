// The public list of ships to watch (#846): what it holds, and what it must never say.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import { ShipStore } from "../src/shipStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let db: SqlDatabase;
let ships: ShipStore;

beforeEach(async () => {
  db = migratedDatabase();
  ships = new ShipStore(db);
  await ships.launched({ roomId: "old", language: "fr", singlePlayer: false, seats: 16, launchedAt: 1000 });
  await ships.launched({ roomId: "new", language: "en", singlePlayer: false, seats: 8, launchedAt: 2000 });
  await ships.launched({ roomId: "solo", language: "en", singlePlayer: true, seats: 16, launchedAt: 3000 });
});

async function list(spectatorDay: (roomId: string) => Promise<number | null>, init?: RequestInit): Promise<Response> {
  const store = new AccountStore(db);
  const response = await handleAuth(new Request("https://mush.test/api/watch", init), {} as Env, { store, ships, spectatorDay, now: 10 } as never);
  if (!response) throw new Error("not a route");
  return response;
}

describe("GET /api/watch", () => {
  it("lists multiplayer ships newest first, with only the room, the language and the delayed day", async () => {
    const created = await new AccountStore(db).createAccount("Ann", "dev", "ann", 1);
    if (!created.ok) throw new Error(created.reason);
    await db.prepare("INSERT INTO account_ships (account_id, room_id, joined_at) VALUES (?, ?, ?)").bind(created.account.id, "old", 1).run();
    const asked: string[] = [];
    const response = await list(async (id) => {
      asked.push(id);
      return id === "old" ? 5 : 2;
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ships: [
        { id: "new", language: "en", day: 2 },
        { id: "old", language: "fr", day: 5 },
      ],
    });
    expect(asked).not.toContain("solo");
  });

  it("leaves out a ship nobody can watch, and one whose room fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await (await list(async (id) => (id === "old" ? null : 1))).json()).toEqual({ ships: [{ id: "new", language: "en", day: 1 }] });
    const failing = await list(async (id) => {
      if (id === "new") throw new Error("down");
      return 3;
    });
    expect(await failing.json()).toEqual({ ships: [{ id: "old", language: "fr", day: 3 }] });
    expect(warn.mock.calls.join()).toContain("spectator_day_failed");
    warn.mockRestore();
  });

  it("only reads", async () => {
    expect((await list(async () => 1, { method: "POST" })).status).toBe(405);
  });
});
