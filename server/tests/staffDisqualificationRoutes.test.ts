// Disqualifications (#663) through handleAuth like a request: who may, the notices, the reversal, and that a player's
// disqualification never shows to anyone but staff and that player.

import { DEFAULT_CONFIG, createGame, endGame, retireGame, type StaffRole } from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import { finishedEntry, GameStore } from "../src/gameStore.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { asOperator, grantRole, type StaffDeps } from "../src/staff.ts";
import { StaffStore } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

const ORIGIN = "https://mush.test";
const ROOM = "game-1";
const SOLO = "solo-1";
const RETIRED = "retired-1";

let db: SqlDatabase;
let deps: StaffDeps;
let ids: Record<string, string>;

const as = async (name: string) => ({ Cookie: `__Host-mush2_session=${await deps.accounts.createSession(ids[name]!, 10_000_000_000)}` });

async function call(path: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; json: any; cache: string | null }> {
  const text = JSON.stringify(body);
  const init: RequestInit =
    body === undefined
      ? { headers }
      : { method: "POST", headers: { ...headers, "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(text).length) }, body: text };
  const response = await handleAuth(new Request(`${ORIGIN}${path}`, init), {} as Env, {
    store: deps.accounts,
    staff: deps.staff,
    games: new GameStore(db),
    notifications: new NotificationStore(db),
    sanctions: new SanctionStore(db),
    now: deps.now,
  } as never);
  return { status: response!.status, json: await response!.json(), cache: response!.headers.get("Cache-Control") };
}

const disqualify = async (by: string, body: Record<string, unknown>) => call("/api/staff/disqualifications", await as(by), { roomId: ROOM, ...body });
const reverse = async (by: string, id: number, reason?: string) => call(`/api/staff/disqualifications/${id}/reverse`, await as(by), reason ? { reason } : {});
const notices = async (name: string) => (await new NotificationStore(db).list(ids[name]!)).map(({ kind, params }) => ({ kind, params }));
const lastOutcome = async () => (await db.prepare("SELECT outcome FROM staff_audit ORDER BY id DESC LIMIT 1").first<{ outcome: string }>())!.outcome;

/** A finished game: Alice, Bea and Mod2 in p0 to p2, and a bot in p3. */
async function finishGame(roomId: string, how: "sol" | "single player" | "retired"): Promise<void> {
  const seats = [
    { id: "p0", name: "Alice", isBot: false, character: "jin_su" as const },
    { id: "p1", name: "Bea", isBot: false, character: "frieda" as const },
    { id: "p2", name: "Mod2", isBot: false, character: "kuanti" as const },
    { id: "p3", name: "Bot", isBot: true, character: "janice" as const },
  ];
  let game = createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, 1, { p0: "mush" });
  if (how === "retired") {
    const retired = retireGame(game);
    if (!retired.ok) throw new Error("retire failed");
    game = retired.state;
  } else endGame(game, "humans", "sol");
  const singlePlayer = how === "single player";
  const accounts = { p0: ids.Alice!, p1: ids.Bea!, p2: ids.Mod2! };
  const entry = finishedEntry(game, { roomId, language: "en", singlePlayer, startedAt: 1, endedAt: 2, rulesVersion: "test", starts: {}, accounts });
  await new GameStore(db).recordFinished(entry!);
}

beforeEach(async () => {
  db = migratedDatabase();
  deps = { accounts: new AccountStore(db), staff: new StaffStore(db), now: 1000 };
  ids = {};
  for (const name of ["Admin", "Mod", "Mod2", "Alice", "Bea"]) {
    const result = await deps.accounts.createAccount(name, "google", name, 1);
    if (!result.ok) throw new Error(result.reason);
    ids[name] = result.account.id;
  }
  const roles: [string, StaffRole][] = [["Admin", "admin"], ["Mod", "moderator"], ["Mod2", "moderator"]];
  for (const [name, role] of roles) await grantRole(deps, asOperator(deps, "grant"), role, name, null);
  await finishGame(ROOM, "sol");
  await finishGame(SOLO, "single player");
});

afterEach(() => vi.restoreAllMocks());

describe("who may", () => {
  it("is for signed-in staff only", async () => {
    const path = `/api/staff/games/${ROOM}/disqualifications`;
    expect((await call(path)).status).toBe(401);
    expect((await call(path, await as("Alice"))).status).toBe(403);
    expect((await call("/api/staff/disqualifications", {}, { roomId: ROOM })).status).toBe(401);
    expect((await disqualify("Alice", {})).json).toEqual({ ok: false, reason: "forbidden" });
    expect((await reverse("Alice", 1)).json).toEqual({ ok: false, reason: "forbidden" });
  });

  it("acts on players of a lower rank only, never oneself, but on a whole game even as one of its players", async () => {
    expect(await disqualify("Mod", { seats: ["p0", "p2"] })).toMatchObject({ status: 403, json: { reason: "outranked" } });
    expect(await lastOutcome()).toBe("refused:outranked");
    expect(await notices("Alice")).toEqual([]);
    expect((await disqualify("Mod2", { seats: ["p2"] })).json.reason).toBe("outranked");
    const byAdmin = await disqualify("Admin", { seats: ["p2"] });
    expect(byAdmin.status).toBe(200);
    expect((await reverse("Mod2", byAdmin.json.ids[0])).json.reason).toBe("outranked");
    expect((await disqualify("Mod2", {})).status).toBe(200);
  });
});

describe("what can be disqualified", () => {
  it("is a finished multiplayer game and its players", async () => {
    expect((await disqualify("Mod", { roomId: "running" })).status).toBe(404);
    expect((await disqualify("Mod", { roomId: SOLO })).status).toBe(404);
    expect((await call(`/api/staff/games/${SOLO}/disqualifications`, await as("Mod"))).status).toBe(404);
    for (const seats of [["p3"], ["p9"], ["p0", "p9"], []]) expect((await disqualify("Mod", { seats })).json).toEqual({ ok: false, reason: "invalid" });
    expect((await disqualify("Mod", { ruleCode: "99.9" })).json).toEqual({ ok: false, reason: "invalid" });
  });

  it("disqualifies every player named or none", async () => {
    expect((await disqualify("Mod", { seats: ["p1"] })).json.ids).toHaveLength(1);
    expect(await disqualify("Mod", { seats: ["p0", "p1"] })).toMatchObject({ status: 409, json: { reason: "already_disqualified" } });
    expect(await notices("Alice")).toEqual([]);
    expect(await new SanctionStore(db).disqualificationsForPlayer(ids.Alice!)).toEqual([]);
  });

  it("links to a sanction of the one player named, or of any player for a whole game", async () => {
    const sanctions = new SanctionStore(db);
    const issued = await sanctions.issueSanction({ ...asOperator(deps, "sanction").ticket }, { accountId: ids.Alice!, kind: "warning", ruleCode: "2.1" });
    if (!issued.ok) throw new Error(issued.reason);
    const sanctionId = issued.sanction.id;
    expect((await disqualify("Mod", { seats: ["p1"], sanctionId })).json.reason).toBe("invalid_sanction");
    expect((await disqualify("Mod", { seats: ["p0", "p1"], sanctionId })).json.reason).toBe("invalid_sanction");
    expect((await disqualify("Mod", { seats: ["p0"], sanctionId })).status).toBe(200);
    expect((await disqualify("Mod", { sanctionId })).status).toBe(200);
    const { game } = (await call(`/api/staff/games/${ROOM}/disqualifications`, await as("Mod"))).json;
    expect(game.sanctions).toEqual([{ sanctionId, accountId: ids.Alice, kind: "warning", issuedAt: 1000 }]);

    // An accepted appeal reverses both, telling the player of theirs.
    const appeal = await sanctions.createAppeal(ids.Alice!, sanctionId, "please", 1000);
    if (!appeal.ok) throw new Error(appeal.reason);
    const recompute = vi.spyOn(GameStore.prototype, "recomputeRankings");
    expect(await sanctions.resolveAppeal(asOperator(deps, "resolve_appeal").ticket, appeal.appealId, true, null)).toBe("accepted");
    expect(await sanctions.activeDisqualifications(ROOM)).toEqual([]);
    expect(recompute.mock.calls).toEqual([[ROOM]]);
    expect((await notices("Alice")).map((n) => n.kind).sort()).toEqual(["disqualification_issued", "disqualification_reversed", "sanction", "sanction_revoked"]);
  });
});

describe("a whole game", () => {
  it("is marked on the public routes until it is reversed, with no notice to its players", async () => {
    const before = await call(`/api/games/${ROOM}`);
    expect(before.json.disqualified).toBe(false);
    // A cached copy would keep the old mark.
    expect(before.cache).toBe("public, no-cache");
    const { json } = await disqualify("Mod", { ruleCode: "2.1", reason: "staff only text" });
    const listed = (await call("/api/games")).json.games;
    expect(listed.map((g: any) => [g.id, g.disqualified])).toEqual([[ROOM, true]]);
    const summary = (await call(`/api/games/${ROOM}`)).json;
    expect(summary.disqualified).toBe(true);
    expect(JSON.stringify(summary)).not.toContain("staff only text");
    expect(await notices("Alice")).toEqual([]);
    expect((await call("/api/sanctions/mine", await as("Alice"))).json.disqualifications).toEqual([]);
    expect((await reverse("Mod", json.ids[0], "mistake")).status).toBe(200);
    expect((await call(`/api/games/${ROOM}`)).json.disqualified).toBe(false);
    expect(await reverse("Mod", json.ids[0])).toMatchObject({ status: 409, json: { reason: "already_reversed" } });
    expect((await reverse("Mod", 99)).status).toBe(404);
  });

  it("recomputes the rankings on applying and on reversing, and audits both", async () => {
    const recompute = vi.spyOn(GameStore.prototype, "recomputeRankings");
    const { json } = await disqualify("Mod", {});
    await disqualify("Mod", {});
    expect(recompute).toHaveBeenCalledTimes(1);
    await reverse("Mod", json.ids[0]);
    expect(recompute.mock.calls).toEqual([[ROOM], [ROOM]]);
    const { results } = await db.prepare("SELECT outcome FROM staff_audit WHERE action = 'disqualify' AND target_room = ? ORDER BY id").bind(ROOM).all<{ outcome: string }>();
    expect(results.map((r) => r.outcome)).toEqual(["disqualified", "refused:already_disqualified", "disqualification_reversed"]);
  });
});

describe("a ship staff retired", () => {
  const operator = () => asOperator(deps, "retire_ship").ticket;

  it("stays disqualified, whoever asks", async () => {
    await finishGame(RETIRED, "retired");
    const done = await new SanctionStore(db).disqualify(operator(), { roomId: RETIRED, players: null });
    if (!done.ok) throw new Error(done.reason);
    for (const name of ["Mod", "Admin"]) {
      expect(await reverse(name, done.ids[0]!)).toMatchObject({ status: 409, json: { reason: "retired_ship" } });
      expect(await lastOutcome()).toBe("refused:retired_ship");
    }
    expect(await new SanctionStore(db).activeDisqualifications(RETIRED)).toHaveLength(1);
    expect((await call(`/api/staff/games/${RETIRED}/disqualifications`, await as("Mod"))).json.game.retired).toBe(true);
    expect((await call(`/api/staff/games/${ROOM}/disqualifications`, await as("Mod"))).json.game.retired).toBe(false);
  });

  it("stays disqualified when retired unread, which leaves no finished game", async () => {
    const done = await new SanctionStore(db).disqualify(operator(), { roomId: "unread", players: null });
    if (!done.ok) throw new Error(done.reason);
    expect((await reverse("Admin", done.ids[0]!)).json.reason).toBe("retired_ship");
  });

  it("stays disqualified when an appeal is accepted, which still reverses the player's own", async () => {
    await finishGame(RETIRED, "retired");
    const sanctions = new SanctionStore(db);
    const issued = await sanctions.issueSanction(asOperator(deps, "sanction").ticket, { accountId: ids.Alice!, kind: "warning", ruleCode: "2.1" });
    if (!issued.ok) throw new Error(issued.reason);
    const sanctionId = issued.sanction.id;
    expect((await disqualify("Mod", { roomId: RETIRED, sanctionId })).status).toBe(200);
    expect((await disqualify("Mod", { roomId: RETIRED, seats: ["p0"], sanctionId })).status).toBe(200);
    const appeal = await sanctions.createAppeal(ids.Alice!, sanctionId, "please", 1000);
    if (!appeal.ok) throw new Error(appeal.reason);
    const { appeals } = await sanctions.listAppeals(asOperator(deps, "appeals").ticket, "open", null);
    expect(appeals[0]!.activeDisqualifications).toBe(1);
    expect(await sanctions.resolveAppeal(asOperator(deps, "resolve_appeal").ticket, appeal.appealId, true, null)).toBe("accepted");
    expect((await sanctions.activeDisqualifications(RETIRED)).map((d) => d.seat)).toEqual([null]);
  });

  it("tells a disqualified player that its page isn't open to them", async () => {
    await finishGame(RETIRED, "retired");
    await disqualify("Mod", { roomId: RETIRED, seats: ["p0"] });
    const alice = await as("Alice");
    const [mine] = (await call("/api/sanctions/mine", alice)).json.disqualifications;
    expect(mine).toMatchObject({ roomId: RETIRED, gamePublic: false });
    expect((await call(`/api/games/${RETIRED}`, alice)).status).toBe(404);
  });
});

describe("a player (leak check)", () => {
  it("changes nothing any public route says, and tells no other account", async () => {
    const publicId = (await deps.accounts.getAccount(ids.Alice!))!.publicId;
    const paths = ["/api/games", `/api/games/${ROOM}`, `/api/games/${ROOM}/stats`, `/api/profiles/${publicId}`, `/api/profiles/${publicId}/games`];
    const read = async () => {
      const answers: string[] = [];
      for (const path of paths) {
        for (const headers of [{}, await as("Bea"), await as("Alice")]) {
          const { status, json } = await call(path, headers);
          expect(status).toBe(200);
          answers.push(JSON.stringify(json));
        }
      }
      return answers;
    };
    const before = await read();
    const { json } = await disqualify("Mod", { seats: ["p0"], ruleCode: "2.1", reason: "Shared the crew's roles" });
    expect(await read()).toEqual(before);
    expect(await notices("Bea")).toEqual([]);
    expect((await call("/api/sanctions/mine", await as("Bea"))).json.disqualifications).toEqual([]);
    await reverse("Mod", json.ids[0]);
    expect(await read()).toEqual(before);
    expect(await notices("Bea")).toEqual([]);
  });

  it("tells that player, never who did it or why it was reversed", async () => {
    const { json } = await disqualify("Mod", { seats: ["p0"], ruleCode: "2.1", reason: "Shared roles" });
    const id = json.ids[0];
    await reverse("Mod", id, "staff reason");
    const issued = { roomId: ROOM, ruleCode: "2.1", reason: "Shared roles" };
    expect(await notices("Alice")).toEqual([
      { kind: "disqualification_reversed", params: { roomId: ROOM } },
      { kind: "disqualification_issued", params: issued },
    ]);
    const mine = (await call("/api/sanctions/mine", await as("Alice"))).json;
    expect(mine.disqualifications).toEqual([{ roomId: ROOM, gamePublic: true, ruleCode: "2.1", reason: "Shared roles", issuedAt: 1000, reversedAt: 1000 }]);
    expect(JSON.stringify(mine)).not.toContain(ids.Mod);
    expect(JSON.stringify(mine)).not.toContain("staff reason");
  });

  it("gives two players named together their own notice each, with no id that counts other players' disqualifications", async () => {
    await disqualify("Mod", { seats: ["p1", "p0"], ruleCode: "2.1" });
    for (const name of ["Alice", "Bea"]) {
      expect(await notices(name)).toEqual([{ kind: "disqualification_issued", params: { roomId: ROOM, ruleCode: "2.1", reason: null } }]);
      const [mine] = (await call("/api/sanctions/mine", await as(name))).json.disqualifications;
      expect(mine).not.toHaveProperty("id");
    }
  });

  it("reads a game's disqualifications through an index", async () => {
    const plan = await db.prepare("EXPLAIN QUERY PLAN SELECT * FROM disqualifications WHERE room_id = ? ORDER BY id DESC").bind(ROOM).all<{ detail: string }>();
    expect(plan.results.map((r) => r.detail).join()).toContain("disqualifications_room");
  });

  it("shows staff the game's players, who they may act on, and every disqualification", async () => {
    const { json } = await disqualify("Mod", { seats: ["p0"] });
    await reverse("Mod", json.ids[0]);
    const { game } = (await call(`/api/staff/games/${ROOM}/disqualifications`, await as("Mod"))).json;
    expect(game.players).toEqual([
      { seat: "p0", accountId: ids.Alice, character: "jin_su", outranked: false },
      { seat: "p1", accountId: ids.Bea, character: "frieda", outranked: false },
      { seat: "p2", accountId: ids.Mod2, character: "kuanti", outranked: true },
    ]);
    expect(game.disqualifications).toMatchObject([{ seat: "p0", issuedBy: ids.Mod, reversedBy: ids.Mod }]);
    expect(game.names[ids.Mod!]).toBe("Mod");
    expect(await lastOutcome()).toBe("listed");
  });
});
