import { chunkHistory, fullViewFor, STANDARD_SETUP, type CharacterId, type RecordedInput, type Setup } from "@mush2/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore } from "../src/accountStore.ts";
import { FakeServer, FakeStorage } from "../src/testing/fakes.ts";
import { type Room, asRoom, CHEATS, connected, gameOf, lastView, send } from "./gameRoomHarness.ts";
import type { migratedDatabase } from "./sqliteD1.ts";

// Mocked before the harness imports GameRoom, so the room extends the fake server.
vi.mock("partyserver", () => ({ Server: FakeServer }));

// The room reads the double-ticket setting at Mush selection (#690).
describe("GameRoom double Mush odds (#690)", () => {
  const launch = Date.UTC(2026, 9, 19, 14, 10); // 14:10 GMT: cycle 15 of 24 with 1-hour cycles
  // Four seats, one Mush, closing at day 1's last cycle (23:00 GMT).
  const small: Setup = {
    ...STANDARD_SETUP,
    id: "s4",
    text: { en: { name: "Small", description: "" } },
    ownerName: "Ann",
    createdAt: 1,
    knobs: { seats: 4, preselectionDays: 1, mushCount: 1, cycleHours: 1, sharedSpots: false },
  };
  const CHARACTERS: CharacterId[] = ["chao", "chun", "frieda", "eleesha"];

  beforeEach(() => {
    vi.useFakeTimers({ now: launch });
    return () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    };
  });

  const storeOf = (room: Room) => new AccountStore((room as unknown as { env: { DB: ReturnType<typeof migratedDatabase> } }).env.DB);

  /** Accounts for `names`, with the setting on for those in `on`. */
  async function accounts(room: Room, names: string[], on: string[]): Promise<string[]> {
    const store = storeOf(room);
    const ids: string[] = [];
    for (const name of names) {
      const created = await store.createAccount(name, "google", `g-${name}`, launch);
      if (!created.ok) throw new Error(created.reason);
      if (on.includes(name)) await store.setDoubleMushOdds(created.account.id, true);
      ids.push(created.account.id);
    }
    return ids;
  }

  async function board(room: Room, ids: string[], first = 0): Promise<string[]> {
    const tokens: string[] = [];
    for (const [i, accountId] of ids.entries()) {
      const joined = await room.join(`P${first + i}`, CHARACTERS[first + i]!, small, { accountId, sessionKey: `s-${accountId}` });
      if (!joined.ok) throw new Error(joined.error);
      tokens.push(joined.token);
    }
    return tokens;
  }

  const record = (storage: FakeStorage) =>
    [...storage.data].filter(([k]) => k.startsWith("input:")).sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v as RecordedInput);
  const doubledOf = (r: RecordedInput) => ("doubled" in r.input ? r.input.doubled : undefined);

  it("reads the setting only for the join that fills the ship, and attaches the seats that have it on", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const ids = await accounts(room, ["ann", "bob", "cat", "dan"], ["bob", "dan"]);
    const read = vi.spyOn(AccountStore.prototype, "doubleMushOddsFor");
    await board(room, ids.slice(0, 3));
    expect(read).not.toHaveBeenCalled();
    // Changed before selection: the value at selection counts.
    await storeOf(room).setDoubleMushOdds(ids[0]!, true);
    await storeOf(room).setDoubleMushOdds(ids[1]!, false);
    await board(room, ids.slice(3), 3);
    expect(read).toHaveBeenCalledOnce();
    expect(gameOf(room).preselection).toBe(false);
    const inputs = record(storage);
    expect(inputs.slice(0, 3).map(doubledOf)).toEqual([undefined, undefined, undefined]);
    expect([...doubledOf(inputs[3]!)!].sort()).toEqual(["p0", "p3"]);
    // Changed after selection: nothing more is read.
    await storeOf(room).setDoubleMushOdds(ids[2]!, true);
    vi.setSystemTime(Date.UTC(2026, 9, 19, 23));
    await room.onAlarm();
    expect(read).toHaveBeenCalledOnce();
  });

  it("attaches the setting to the deadline cycle that picks the Mush", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const ids = await accounts(room, ["ann", "bob"], ["bob"]);
    await board(room, ids);
    const read = vi.spyOn(AccountStore.prototype, "doubleMushOddsFor");
    // Every cycle from 15:00 to 23:00 in one alarm; only the last one selects.
    vi.setSystemTime(Date.UTC(2026, 9, 19, 23));
    await room.onAlarm();
    expect(gameOf(room).preselection).toBe(false);
    expect(read).toHaveBeenCalledOnce();
    const cycles = record(storage).filter((r) => r.input.type === "cycle");
    expect(cycles.length).toBeGreaterThan(1);
    expect(cycles.map(doubledOf)).toEqual([...cycles.slice(1).map(() => undefined), ["p1"]]);
  });

  it("still picks the Mush, one ticket each, when the setting can't be read", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const ids = await accounts(room, ["ann", "bob", "cat", "dan"], ["bob"]);
    vi.spyOn(AccountStore.prototype, "doubleMushOddsFor").mockRejectedValue(new Error("D1 down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await board(room, ids);
    expect(gameOf(room).preselection).toBe(false);
    expect(gameOf(room).players.filter((p) => p.role === "mush")).toHaveLength(1);
    expect(record(storage).map(doubledOf)).toEqual([undefined, undefined, undefined, undefined]);
    expect(logged.mock.calls.flat().join("\n")).toContain("double_mush_odds_failed");
  });

  it("never reads the setting in single player", async () => {
    const room = asRoom(new FakeStorage(), CHEATS);
    const read = vi.spyOn(AccountStore.prototype, "doubleMushOddsFor");
    const token = await room.setupSinglePlayer("Ann", "chao", undefined, "acct-ann");
    const conn = await connected(room, token);
    await send(room, conn, { type: "ready" });
    expect(read).not.toHaveBeenCalled();
  });

  it("shows nobody the setting: not in any view, the full view, the history or a replay chunk", async () => {
    const storage = new FakeStorage();
    const room = asRoom(storage);
    const ids = await accounts(room, ["ann", "bob", "cat", "dan"], ["ann", "bob", "cat", "dan"]);
    const tokens = await board(room, ids);
    const inputs = record(storage);
    expect(doubledOf(inputs[3]!)).toHaveLength(4);
    const seen = [
      ...(await Promise.all(tokens.map(async (t) => lastView(await connected(room, t))))),
      fullViewFor(gameOf(room), {}),
      gameOf(room),
      ...inputs.map((r) => r.history),
      ...chunkHistory(inputs),
    ];
    for (const shown of seen) expect(JSON.stringify(shown)).not.toContain("doubled");
  });
});
