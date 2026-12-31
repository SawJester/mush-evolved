import {
  ADMIN_REVOKE_VOTES,
  createGame,
  DEFAULT_CONFIG,
  endGame,
  hasPermission,
  mayGrant,
  MUSH_CHANNEL,
  retireGame,
  ROLE_TABLE,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  type FinishedGame,
  type StaffAuditEntry,
  type StaffRole,
  type StaffRunningShip,
} from "@mush2/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { type AdminDeps, handleAdmin } from "../src/adminRoutes.ts";
import { handleAuth } from "../src/auth.ts";
import { finishedEntry, GameStore } from "../src/gameStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { shipRow, ShipStore } from "../src/shipStore.ts";
import { asOperator, asStaff, grantRole, revokeRole, type StaffDeps } from "../src/staff.ts";
import { StaffStore } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

let db: SqlDatabase;
let deps: StaffDeps;
let ships: ShipStore;
let games: GameStore;
let boardingRooms: Set<string>;
let retireShipMock: (roomId: string, unreadable: boolean) => Promise<"retired" | "retired_unread" | "unreadable" | "not_found">;
let recheckCalls: number;
let ids: Record<string, string>;

async function account(name: string): Promise<string> {
  const result = await deps.accounts.createAccount(name, "google", name, 1);
  if (!result.ok) throw new Error(result.reason);
  ids[name] = result.account.id;
  return result.account.id;
}

/** The operator grants `role` to the account named `name`. */
async function operatorGrant(name: string, role: StaffRole): Promise<void> {
  expect(await grantRole(deps, asOperator(deps, "grant"), role, name, null)).toBe("granted");
}

async function staffAs(name: string, permission: (typeof STAFF_PERMISSIONS)[number]) {
  const actor = await asStaff(deps, ids[name]!, permission);
  if (!actor) throw new Error(`${name} lacks ${permission}`);
  return actor;
}

const grantIdOf = async (name: string, role: StaffRole) => (await deps.staff.findActive(ids[name]!, role))!.id;

const auditRows = async () =>
  (await db.prepare("SELECT actor_id AS actor, action, target_account AS target, outcome FROM staff_audit ORDER BY id").all<Record<string, unknown>>())
    .results;

afterEach(() => vi.restoreAllMocks());

beforeEach(async () => {
  db = migratedDatabase();
  deps = { accounts: new AccountStore(db), staff: new StaffStore(db), now: 1000 };
  ships = new ShipStore(db);
  games = new GameStore(db);
  boardingRooms = new Set();
  retireShipMock = async () => "not_found";
  recheckCalls = 0;
  ids = {};
  for (const name of ["Ann", "Bob", "Cat", "Dan", "Eve"]) await account(name);
});

describe("the role table", () => {
  it("gives admins every permission a moderator has, and outranks them", () => {
    for (const p of ROLE_TABLE.moderator.permissions) expect(ROLE_TABLE.admin.permissions).toContain(p);
    expect(ROLE_TABLE.admin.rank).toBeGreaterThan(ROLE_TABLE.moderator.rank);
  });

  it("lets admins grant moderators, and nobody grant admins from the site", () => {
    expect(mayGrant(["admin"], "moderator")).toBe(true);
    expect(mayGrant(["admin"], "admin")).toBe(false);
    expect(mayGrant(["moderator"], "moderator")).toBe(false);
    expect(mayGrant([], "moderator")).toBe(false);
  });

  it("gives retire_ship only to admins, never moderators", () => {
    expect(hasPermission(["admin"], "retire_ship")).toBe(true);
    expect(hasPermission(["moderator"], "retire_ship")).toBe(false);
    expect(hasPermission([], "retire_ship")).toBe(false);
  });

  it("names a real permission for every role's grant and revoke", () => {
    for (const role of STAFF_ROLES) {
      const { grantedWith, revokedWith } = ROLE_TABLE[role];
      if (grantedWith) expect(STAFF_PERMISSIONS).toContain(grantedWith);
      expect(STAFF_PERMISSIONS).toContain(revokedWith.permission);
    }
  });
});

describe("granting", () => {
  it("makes the first admin only through the operator", async () => {
    expect(await deps.staff.roles(ids.Ann!)).toEqual([]);
    expect(await asStaff(deps, ids.Ann!, "view_staff")).toBeNull();
    await operatorGrant("ann", "admin");
    expect(await deps.staff.roles(ids.Ann!)).toEqual(["admin"]);
    expect(await asStaff(deps, ids.Ann!, "grant_moderator")).not.toBeNull();
  });

  it("lets an admin grant a moderator, who can't grant anyone", async () => {
    await operatorGrant("Ann", "admin");
    expect(await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", "helps in chat")).toBe("granted");
    expect(await deps.staff.roles(ids.Bob!)).toEqual(["moderator"]);
    expect(await asStaff(deps, ids.Bob!, "grant_moderator")).toBeNull();
    expect(await asStaff(deps, ids.Bob!, "view_staff")).not.toBeNull();
  });

  it("never lets an admin grant admin", async () => {
    await operatorGrant("Ann", "admin");
    expect(await grantRole(deps, await staffAs("Ann", "grant_moderator"), "admin", "Bob", null)).toBe("forbidden");
    expect(await deps.staff.roles(ids.Bob!)).toEqual([]);
  });

  it("refuses granting yourself, an unknown name, or a role held already", async () => {
    await operatorGrant("Ann", "admin");
    const ann = await staffAs("Ann", "grant_moderator");
    expect(await grantRole(deps, ann, "moderator", "Ann", null)).toBe("self");
    expect(await grantRole(deps, ann, "moderator", "Nobody", null)).toBe("no_account");
    expect(await grantRole(deps, ann, "moderator", "Bob", null)).toBe("granted");
    expect(await grantRole(deps, ann, "moderator", "Bob", null)).toBe("already_granted");
  });
});

describe("revoking", () => {
  beforeEach(async () => {
    await operatorGrant("Ann", "admin");
    await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", null);
  });

  it("revokes a moderator at once, and the revocation holds on the next command", async () => {
    expect(await asStaff(deps, ids.Bob!, "view_staff")).not.toBeNull();
    expect(await revokeRole(deps, await staffAs("Ann", "revoke_moderator"), await grantIdOf("Bob", "moderator"), "inactive")).toEqual({ revoked: true });
    expect(await deps.staff.roles(ids.Bob!)).toEqual([]);
    expect(await asStaff(deps, ids.Bob!, "view_staff")).toBeNull();
  });

  it("keeps the revoked grant's row, and allows granting again", async () => {
    const ann = await staffAs("Ann", "revoke_moderator");
    await revokeRole(deps, ann, await grantIdOf("Bob", "moderator"), "break");
    const row = await db.prepare("SELECT revoked_by AS by, revoke_reason AS reason FROM grants WHERE account_id = ?").bind(ids.Bob!).first();
    expect(row).toEqual({ by: ids.Ann, reason: "break" });
    expect(await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", null)).toBe("granted");
  });

  it("doesn't let a moderator revoke, or anyone revoke their own grant", async () => {
    expect(await asStaff(deps, ids.Bob!, "revoke_moderator")).toBeNull();
    await operatorGrant("Cat", "admin");
    await operatorGrant("Dan", "admin");
    const ann = await staffAs("Ann", "vote_revoke_admin");
    expect(await revokeRole(deps, ann, await grantIdOf("Ann", "admin"), "me")).toEqual({ refused: "self" });
  });

  it("refuses a revoke under the wrong permission", async () => {
    await operatorGrant("Cat", "admin");
    const ann = await staffAs("Ann", "revoke_moderator");
    expect(await revokeRole(deps, ann, await grantIdOf("Cat", "admin"), "x")).toEqual({ refused: "forbidden" });
  });

  it(`revokes an admin when ${ADMIN_REVOKE_VOTES} other admins vote for it`, async () => {
    await operatorGrant("Cat", "admin");
    await operatorGrant("Dan", "admin");
    const dan = await grantIdOf("Dan", "admin");
    const ann = await staffAs("Ann", "vote_revoke_admin");
    expect(await revokeRole(deps, ann, dan, "abuse")).toEqual({ revoked: false, votes: 1, needed: ADMIN_REVOKE_VOTES });
    expect(await revokeRole(deps, ann, dan, "abuse")).toEqual({ refused: "already_voted" });
    expect(await revokeRole(deps, await staffAs("Dan", "vote_revoke_admin"), dan, "no")).toEqual({ refused: "self" });
    expect(await deps.staff.roles(ids.Dan!)).toEqual(["admin"]);
    expect(await revokeRole(deps, await staffAs("Cat", "vote_revoke_admin"), dan, "agreed")).toEqual({ revoked: true });
    expect(await deps.staff.roles(ids.Dan!)).toEqual([]);
  });

  it("doesn't count or list a vote from an admin who has since lost the role", async () => {
    await operatorGrant("Cat", "admin");
    await operatorGrant("Dan", "admin");
    await operatorGrant("Eve", "admin");
    const dan = await grantIdOf("Dan", "admin");
    await revokeRole(deps, await staffAs("Cat", "vote_revoke_admin"), dan, "x");
    expect(await revokeRole(deps, asOperator(deps, "revoke"), await grantIdOf("Cat", "admin"), "gone")).toEqual({ revoked: true });
    const listedBefore = await deps.staff.list((await staffAs("Ann", "view_staff")).ticket);
    expect(listedBefore.find((g) => g.grantId === dan)?.revokeVotes).toEqual([]);
    expect(await revokeRole(deps, await staffAs("Ann", "vote_revoke_admin"), dan, "x")).toEqual({ revoked: false, votes: 1, needed: 2 });
    const listedAfter = await deps.staff.list((await staffAs("Ann", "view_staff")).ticket);
    expect(listedAfter.find((g) => g.grantId === dan)?.revokeVotes).toEqual(["Ann"]);
    expect(await revokeRole(deps, await staffAs("Eve", "vote_revoke_admin"), dan, "x")).toEqual({ revoked: true });
  });

  it("never revokes the last admin, even for the operator", async () => {
    expect(await revokeRole(deps, asOperator(deps, "revoke"), await grantIdOf("Ann", "admin"), "x")).toEqual({ refused: "last_admin" });
    expect(await deps.staff.roles(ids.Ann!)).toEqual(["admin"]);
    await operatorGrant("Cat", "admin");
    expect(await revokeRole(deps, asOperator(deps, "revoke"), await grantIdOf("Ann", "admin"), "x")).toEqual({ revoked: true });
    expect(await revokeRole(deps, asOperator(deps, "revoke"), await grantIdOf("Cat", "admin"), "x")).toEqual({ refused: "last_admin" });
  });
});

describe("the audit log", () => {
  it("has a row for every command that passed the check, refused or not, and none for one that didn't", async () => {
    await operatorGrant("Ann", "admin");
    expect(await asStaff(deps, ids.Bob!, "grant_moderator")).toBeNull();
    const ann = await staffAs("Ann", "grant_moderator");
    await grantRole(deps, ann, "moderator", "Bob", "why");
    await grantRole(deps, ann, "moderator", "Ann", null);
    await deps.staff.list((await staffAs("Ann", "view_staff")).ticket);
    expect(await auditRows()).toEqual([
      { actor: null, action: "operator:grant", target: ids.Ann, outcome: "granted" },
      { actor: ids.Ann, action: "grant_moderator", target: ids.Bob, outcome: "granted" },
      { actor: ids.Ann, action: "grant_moderator", target: ids.Ann, outcome: "self" },
      { actor: ids.Ann, action: "view_staff", target: null, outcome: "listed" },
    ]);
  });

  it("stores targetRoom and paginates newest-first with stable (at, id) cursors without writing audit rows", async () => {
    await operatorGrant("Ann", "admin");
    // Multiple rows at the same timestamp (1000) and a newer timestamp (2000), including a room-scoped entry and a listed entry.
    const annGrant = await staffAs("Ann", "grant_moderator");
    await grantRole(deps, annGrant, "moderator", "Bob", "first");
    await deps.staff.list((await staffAs("Ann", "view_staff")).ticket);
    await deps.staff.audit(annGrant.ticket, { outcome: "opened", targetAccount: ids.Cat, targetRoom: "room-42", detail: "check" });
    deps.now = 2000;
    await deps.staff.audit((await staffAs("Bob", "view_audit")).ticket, { outcome: "forced", targetRoom: "room-99", detail: "stuck" });

    const beforeCount = (await auditRows()).length;
    const annAudit = await staffAs("Ann", "view_audit");

    // Default hides `listed` entries and returns newest-first.
    const page1 = await deps.staff.listAudit(annAudit.ticket, { limit: 2 });
    expect(page1.entries.map((e) => [e.at, e.outcome, e.targetRoom])).toEqual([
      [2000, "forced", "room-99"],
      [1000, "opened", "room-42"],
    ]);
    expect(page1.next).not.toBeNull();

    const page2 = await deps.staff.listAudit(annAudit.ticket, { limit: 2, before: page1.next! });
    expect(page2.entries.map((e) => [e.at, e.outcome, e.targetAccountName])).toEqual([
      [1000, "granted", "Bob"],
      [1000, "granted", "Ann"],
    ]);
    expect(page2.next).toBeNull();

    // Including read-only `listed` entries surfaces the `view_staff` row.
    const withListed = await deps.staff.listAudit(annAudit.ticket, { includeListed: true });
    expect(withListed.entries.some((e) => e.outcome === "listed")).toBe(true);

    // Viewing and paging wrote zero new audit rows.
    expect((await auditRows()).length).toBe(beforeCount);
  });
});

describe("the staff routes", () => {
  const ORIGIN = "https://mush.test";

  async function as(name: string): Promise<Record<string, string>> {
    const session = await deps.accounts.createSession(ids[name]!, 10_000_000);
    return { Cookie: `__Host-mush2_session=${session}` };
  }

  async function call(path: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; json: unknown }> {
    const init: RequestInit =
      body === undefined
        ? { headers }
        : {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(JSON.stringify(body)).length) },
            body: JSON.stringify(body),
          };
    const response = await handleAuth(new Request(`${ORIGIN}${path}`, init), {} as Env, {
      store: deps.accounts,
      staff: deps.staff,
      notifications: new NotificationStore(db),
      sanctions: new SanctionStore(db),
      ships,
      games,
      boardingRooms: async () => boardingRooms,
      retireShip: (roomId: string, unreadable: boolean) => retireShipMock(roomId, unreadable),
      recheckLobbies: async () => {
        recheckCalls++;
      },
      now: deps.now,
    } as never);
    return { status: response!.status, json: await response!.json() };
  }

  it("lists staff only to staff", async () => {
    await operatorGrant("Ann", "admin");
    expect(await call("/api/staff")).toEqual({ status: 401, json: { ok: false, reason: "signed_out" } });
    expect(await call("/api/staff", await as("Bob"))).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    const { status, json } = await call("/api/staff", await as("Ann"));
    expect(status).toBe(200);
    expect(json).toEqual({
      ok: true,
      grants: [{ grantId: expect.any(Number), role: "admin", accountId: ids.Ann, displayName: "Ann", grantedAt: 1000, grantedBy: null, revokeVotes: [] }],
    });
  });

  it("grants and revokes through the routes, and /api/me shows the roles", async () => {
    await operatorGrant("Ann", "admin");
    const ann = await as("Ann");
    expect(await call("/api/staff/grant", ann, { name: "bob", role: "moderator" })).toEqual({ status: 200, json: { ok: true } });
    expect(await call("/api/staff/grant", ann, { name: "Cat", role: "admin" })).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    expect(await call("/api/staff/grant", await as("Bob"), { name: "Cat", role: "moderator" })).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    expect(await call("/api/staff/grant", ann, { name: "Cat", role: "janitor" })).toEqual({ status: 400, json: { ok: false, reason: "invalid" } });
    const me = (await call("/api/me", await as("Bob"))).json as { account: { staffRoles: string[] } };
    expect(me.account.staffRoles).toEqual(["moderator"]);
    const grantId = await grantIdOf("Bob", "moderator");
    expect(await call("/api/staff/revoke", ann, { grantId, reason: "  " })).toEqual({ status: 400, json: { ok: false, reason: "invalid" } });
    expect(await call("/api/staff/revoke", await as("Cat"), { grantId: 999, reason: "x" })).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    // A full-length non-ASCII reason exceeds 1 KB in UTF-8 and still fits within the staff body cap.
    expect(await call("/api/staff/revoke", ann, { grantId, reason: "é".repeat(200) + "—".repeat(250) })).toEqual({ status: 200, json: { ok: true, revoked: true } });
  });

  it("serves GET /api/staff/audit only to staff with view_audit, with filters, pagination, and no audit write", async () => {
    await operatorGrant("Ann", "admin");
    await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", "helps");
    await deps.staff.list((await staffAs("Ann", "view_staff")).ticket);
    await deps.staff.audit((await staffAs("Ann", "view_staff")).ticket, {
      outcome: "opened",
      targetAccount: ids.Cat,
      targetRoom: "ship-7",
      detail: "inspect",
    });

    const rowsBefore = (await auditRows()).length;

    // Signed out and non-staff get 401/403 even with a bad cursor, learning nothing.
    expect(await call("/api/staff/audit?before=bad")).toEqual({ status: 401, json: { ok: false, reason: "signed_out" } });
    expect(await call("/api/staff/audit?before=bad", await as("Cat"))).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });

    // Both admin and moderator have view_audit.
    const modRes = await call("/api/staff/audit", await as("Bob"));
    expect(modRes.status).toBe(200);
    const modBody = modRes.json as { ok: true; entries: StaffAuditEntry[]; next: string | null };
    expect(modBody.entries.map((e) => e.outcome)).toEqual(["opened", "granted", "granted"]);

    // Invalid cursor returns 400 for authorized staff.
    expect(await call("/api/staff/audit?before=not-a-cursor", await as("Ann"))).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid_cursor" },
    });

    // Filters: actor=operator, actor=ann, target by name & by ID, room, action, includeListed.
    const opOnly = (await call("/api/staff/audit?actor=operator", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(opOnly.entries.map((e) => e.action)).toEqual(["operator:grant"]);

    const byActor = (await call("/api/staff/audit?actor=ann", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(byActor.entries.map((e) => e.outcome)).toEqual(["opened", "granted"]);

    const unknownActor = (await call("/api/staff/audit?actor=Nobody", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(unknownActor.entries).toEqual([]);

    const byTargetName = (await call("/api/staff/audit?target=bob", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(byTargetName.entries.map((e) => e.targetAccountName)).toEqual(["Bob"]);

    const byTargetId = (await call(`/api/staff/audit?target=${ids.Cat}`, await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(byTargetId.entries.map((e) => e.targetRoom)).toEqual(["ship-7"]);

    const byRoom = (await call("/api/staff/audit?room=ship-7", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(byRoom.entries).toHaveLength(1);
    expect(byRoom.entries[0]!.targetAccountName).toBe("Cat");

    const byAction = (await call("/api/staff/audit?action=grant_moderator", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(byAction.entries).toHaveLength(1);
    expect(byAction.entries[0]!.targetAccountName).toBe("Bob");

    const withListed = (await call("/api/staff/audit?includeListed=1", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[] };
    expect(withListed.entries.some((e) => e.outcome === "listed")).toBe(true);

    // Keyset pagination over HTTP.
    const p1 = (await call("/api/staff/audit?limit=2", await as("Ann"))).json as { ok: true; entries: StaffAuditEntry[]; next: string | null };
    expect(p1.entries).toHaveLength(2);
    expect(p1.next).not.toBeNull();
    const p2 = (await call(`/api/staff/audit?limit=2&before=${encodeURIComponent(p1.next!)}`, await as("Ann"))).json as {
      ok: true;
      entries: StaffAuditEntry[];
      next: string | null;
    };
    expect(p2.entries).toHaveLength(1);
    expect(p2.next).toBeNull();

    // None of those reads wrote an audit row.
    expect((await auditRows()).length).toBe(rowsBefore);
  });

  it("serves GET /api/staff/ships only to staff with view_ships, filters by language, excludes single-player, and audits views (#433)", async () => {
    await operatorGrant("Ann", "admin");
    await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", null);

    // Seed three ships: an English boarding ship, a French in-progress ship (with moderator Bob aboard), and a single-player ship.
    await ships.launched({ roomId: "ship-en", language: "en", singlePlayer: false, seats: 16, launchedAt: 2000 });
    await ships.launched({ roomId: "ship-fr", language: "fr", singlePlayer: false, seats: 12, launchedAt: 3000 });
    await ships.launched({ roomId: "ship-sp", language: "en", singlePlayer: true, seats: 9, launchedAt: 4000 });
    boardingRooms.add("ship-en");

    await deps.accounts.boardShip(ids.Dan!, "ship-en", 2010);
    await deps.accounts.boardShip(ids.Cat!, "ship-en", 2020);
    await deps.accounts.boardShip(ids.Eve!, "ship-en", 2030);
    await deps.accounts.leaveShip(ids.Eve!, "ship-en", 2040); // left: should not appear
    await deps.accounts.boardShip(ids.Bob!, "ship-fr", 3010); // moderator seated in ship-fr: still shown

    const rowsBefore = (await auditRows()).length;

    // Signed out and non-staff get 401/403 even with a bad language, and write no audit row.
    expect(await call("/api/staff/ships?language=xx")).toEqual({ status: 401, json: { ok: false, reason: "signed_out" } });
    expect(await call("/api/staff/ships?language=xx", await as("Cat"))).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    expect((await auditRows()).length).toBe(rowsBefore);

    // Invalid language returns 400 for authorized staff, without auditing a listing.
    expect(await call("/api/staff/ships?language=de", await as("Bob"))).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid_language" },
    });
    expect((await auditRows()).length).toBe(rowsBefore);

    // Moderator sees all multiplayer ships newest-first, including their own ship, never single-player.
    const allRes = await call("/api/staff/ships", await as("Bob"));
    expect(allRes.status).toBe(200);
    expect(allRes.json).toEqual({
      ok: true,
      deployment: "dev",
      ships: [
        {
          roomId: "ship-fr",
          language: "fr",
          launchedAt: 3000,
          seats: 12,
          boarding: false,
          players: [{ accountId: ids.Bob, displayName: "Bob" }],
        },
        {
          roomId: "ship-en",
          language: "en",
          launchedAt: 2000,
          seats: 16,
          boarding: true,
          players: [
            { accountId: ids.Cat, displayName: "Cat" },
            { accountId: ids.Dan, displayName: "Dan" },
          ],
        },
      ],
    });

    // Language filter returns only matching ships.
    const frRes = await call("/api/staff/ships?language=fr", await as("Ann"));
    expect(frRes.status).toBe(200);
    const frBody = frRes.json as { ok: true; ships: StaffRunningShip[] };
    expect(frBody.ships.map((s) => s.roomId)).toEqual(["ship-fr"]);

    // Both views were recorded in the audit log under view_ships / listed.
    const newAudit = (await auditRows()).slice(rowsBefore);
    expect(newAudit).toEqual([
      { actor: ids.Bob, action: "view_ships", target: null, outcome: "listed" },
      { actor: ids.Ann, action: "view_ships", target: null, outcome: "listed" },
    ]);
  });

  it("leaks no roles, character state, or chat for a running game with Mush chosen (#433)", async () => {
    await operatorGrant("Ann", "admin");
    await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", null);

    // Build a real running game with Mush chosen, private stats, and secret Mush chat.
    const game = createGame(
      [
        { id: "p0", name: "Cat", character: "jin_su" },
        { id: "p1", name: "Dan", character: "frieda" },
        { id: "p2", name: "Eve", character: "kuan_ti" },
      ],
      DEFAULT_CONFIG,
      42,
      { p0: "mush", p1: "human", p2: "human" },
    );
    const secretChat = "SECRET_MUSH_PLAN_9981";
    game.chat.push({ id: 1, channel: MUSH_CHANNEL, from: "p0", text: secretChat, cycle: 1, day: 1 });

    await ships.launched(shipRow(game, { roomId: "ship-live", language: "en", singlePlayer: false, launchedAt: 5000 }));
    await deps.accounts.boardShip(ids.Cat!, "ship-live", 5001);
    await deps.accounts.boardShip(ids.Dan!, "ship-live", 5002);
    await deps.accounts.boardShip(ids.Eve!, "ship-live", 5003);

    const res = await call("/api/staff/ships", await as("Bob"));
    expect(res.status).toBe(200);
    const raw = JSON.stringify(res.json);
    expect(raw).not.toContain("mush");
    expect(raw).not.toContain("human");
    expect(raw).not.toContain("jin_su");
    expect(raw).not.toContain("frieda");
    expect(raw).not.toContain("kuan_ti");
    expect(raw).not.toContain(secretChat);
    expect(raw).not.toContain("spores");
    expect(raw).not.toContain("morale");

    const body = res.json as { ok: true; ships: StaffRunningShip[] };
    expect(body.ships).toHaveLength(1);
    expect(Object.keys(body.ships[0]!).sort()).toEqual(["boarding", "language", "launchedAt", "players", "roomId", "seats"]);
    for (const player of body.ships[0]!.players) {
      expect(Object.keys(player).sort()).toEqual(["accountId", "displayName"]);
    }
  });

  it("retires a ship only for admins, audits every outcome, and rechecks lobbies on success (#353)", async () => {
    await operatorGrant("Ann", "admin");
    await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", null);
    const ann = await as("Ann");
    const bob = await as("Bob");
    const cat = await as("Cat");

    const rowsBefore = (await auditRows()).length;
    // Signed out, regular player, and moderator are all refused with no audit row.
    expect(await call("/api/staff/ships/retire", {}, { roomId: "ship-1", reason: "griefing" })).toEqual({
      status: 401,
      json: { ok: false, reason: "signed_out" },
    });
    expect(await call("/api/staff/ships/retire", cat, { roomId: "ship-1", reason: "griefing", deployment: "dev" })).toEqual({
      status: 403,
      json: { ok: false, reason: "forbidden" },
    });
    expect(await call("/api/staff/ships/retire", bob, { roomId: "ship-1", reason: "griefing", deployment: "dev" })).toEqual({
      status: 403,
      json: { ok: false, reason: "forbidden" },
    });
    expect((await auditRows()).length).toBe(rowsBefore);

    // Blank reason or invalid roomId is 400 invalid with no audit row.
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-1", reason: "   ", deployment: "dev" })).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid" },
    });
    expect(await call("/api/staff/ships/retire", ann, { roomId: "bad room!", reason: "griefing", deployment: "dev" })).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid" },
    });
    // The deployment's name must be typed as this deployment's: refused with no audit row and no room call.
    retireShipMock = async () => {
      throw new Error("never called");
    };
    for (const deployment of ["production", "", "Dev"]) {
      expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-1", reason: "griefing", deployment })).toEqual({
        status: 400,
        json: { ok: false, reason: "wrong_deployment" },
      });
    }
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-1", reason: "griefing" })).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid" },
    });
    expect((await auditRows()).length).toBe(rowsBefore);

    // Not found: audited with target_room and detail, does not recheck lobbies.
    retireShipMock = async () => "not_found";
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-missing", reason: "stuck ship", deployment: "dev" })).toEqual({
      status: 400,
      json: { ok: false, reason: "not_found" },
    });
    expect(recheckCalls).toBe(0);

    // Success: audited, rechecks lobbies.
    const retiredIds: string[] = [];
    retireShipMock = async (id) => {
      retiredIds.push(id);
      return "retired";
    };
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-42", reason: "coordinated OGI", deployment: "dev" })).toEqual({
      status: 200,
      json: { ok: true },
    });
    expect(retiredIds).toEqual(["ship-42"]);
    expect(recheckCalls).toBe(1);

    // A ship this build can't read: refused until confirmed, then retired without a replay (#384).
    retireShipMock = async (_id, unreadable) => (unreadable ? "retired_unread" : "unreadable");
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-new", reason: "stuck", deployment: "dev" })).toEqual({
      status: 400,
      json: { ok: false, reason: "unreadable" },
    });
    expect(recheckCalls).toBe(1);
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-new", reason: "stuck", deployment: "dev", unreadable: true })).toEqual({
      status: 200,
      json: { ok: true, withoutReplay: true },
    });
    expect(recheckCalls).toBe(2);
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-new", reason: "stuck", deployment: "dev", unreadable: false })).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid" },
    });

    // Failure: 500 failed, audited.
    retireShipMock = async () => {
      throw new Error("DO unreachable");
    };
    expect(await call("/api/staff/ships/retire", ann, { roomId: "ship-err", reason: "broken", deployment: "dev" })).toEqual({
      status: 500,
      json: { ok: false, reason: "failed" },
    });

    const audit = (await call("/api/staff/audit?action=retire_ship", bob)).json as { ok: true; entries: StaffAuditEntry[] };
    expect(audit.entries.map((e) => ({ room: e.targetRoom, outcome: e.outcome, detail: e.detail, actor: e.actorName }))).toEqual([
      { room: "ship-err", outcome: "failed", detail: "broken", actor: "Ann" },
      { room: "ship-new", outcome: "disqualified", detail: "game #2", actor: "Ann" },
      { room: "ship-new", outcome: "retired_unread", detail: "stuck", actor: "Ann" },
      { room: "ship-new", outcome: "unreadable", detail: "stuck", actor: "Ann" },
      { room: "ship-42", outcome: "disqualified", detail: "game #1", actor: "Ann" },
      { room: "ship-42", outcome: "retired", detail: "coordinated OGI", actor: "Ann" },
      { room: "ship-missing", outcome: "not_found", detail: "stuck ship", actor: "Ann" },
    ]);
  });

  it("retires the ship and rechecks the lobbies even when disqualifying it fails (#663)", async () => {
    await operatorGrant("Ann", "admin");
    retireShipMock = async () => "retired";
    vi.spyOn(SanctionStore.prototype, "disqualify").mockRejectedValue(new Error("D1 down"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const body = { roomId: "ship-42", reason: "stuck", deployment: "dev" };
    expect(await call("/api/staff/ships/retire", await as("Ann"), body)).toEqual({ status: 200, json: { ok: true } });
    expect(recheckCalls).toBe(1);
    expect(warn.mock.calls.map(([text]) => JSON.parse(String(text)).event)).toEqual(["retire_disqualify_failed"]);
  });

  it("lists retired ships only to staff (view_ships) and keeps them out of public GET /api/games (#353)", async () => {
    await operatorGrant("Ann", "admin");
    await grantRole(deps, await staffAs("Ann", "grant_moderator"), "moderator", "Bob", null);

    const seats = [
      { id: "p0", name: "Cat", isBot: false, character: "jin_su" as const },
      { id: "p1", name: "Dan", isBot: false, character: "frieda" as const },
    ];
    const normal = createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, 1, { p0: "mush" });
    endGame(normal, "humans", "sol");
    await games.recordFinished(
      finishedEntry(normal, {
        roomId: "normal-1",
        language: "en",
        singlePlayer: false,
        startedAt: 10,
        endedAt: 100,
        rulesVersion: "test",
        starts: { p0: { role: "mush", character: "jin_su" }, p1: { role: "human", character: "frieda" } },
        accounts: { p0: ids.Cat!, p1: ids.Dan! },
      })!,
    );

    const retired1 = retireGame(createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, 2, { p0: "mush" }));
    if (!retired1.ok) throw new Error("retire failed");
    await games.recordFinished(
      finishedEntry(retired1.state, {
        roomId: "retired-1",
        language: "en",
        singlePlayer: false,
        startedAt: 20,
        endedAt: 200,
        rulesVersion: "test",
        starts: { p0: { role: "mush", character: "jin_su" }, p1: { role: "human", character: "frieda" } },
        accounts: { p0: ids.Cat!, p1: ids.Dan! },
      })!,
    );

    // Public list excludes retired ships.
    const pub = await call("/api/games");
    expect(pub.status).toBe(200);
    expect((pub.json as { games: FinishedGame[] }).games.map((g) => g.id)).toEqual(["normal-1"]);

    // Staff retired list: 401 signed out, 403 non-staff, 200 for moderator and admin.
    expect(await call("/api/staff/ships/retired")).toEqual({ status: 401, json: { ok: false, reason: "signed_out" } });
    expect(await call("/api/staff/ships/retired", await as("Cat"))).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    expect(await call("/api/staff/ships/retired?before=bad", await as("Bob"))).toEqual({
      status: 400,
      json: { ok: false, reason: "invalid_cursor" },
    });

    const mod = await call("/api/staff/ships/retired", await as("Bob"));
    expect(mod.status).toBe(200);
    const modBody = mod.json as { ok: true; games: FinishedGame[]; next: string | null };
    expect(modBody.games.map((g) => ({ id: g.id, winner: g.winner, ending: g.ending }))).toEqual([
      { id: "retired-1", winner: null, ending: "retired" },
    ]);
    expect(modBody.next).toBeNull();
  });
});

describe("the operator routes", () => {
  const TOKEN = "t0ken";
  const admin = (path: string, body?: unknown) =>
    handleAdmin(
      new Request(`https://x${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(body !== undefined && { "Content-Length": String(JSON.stringify(body).length) }) },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }),
      { ADMIN_TOKEN: TOKEN },
      () => ({ staff: deps }) as AdminDeps,
    );

  it("grants, lists and revokes admins", async () => {
    expect((await (await admin("/admin/staff/grant", { name: "Ann", role: "admin" }))!.json())).toEqual({ outcome: "granted" });
    expect((await admin("/admin/staff/revoke", { name: "Ann", role: "admin", reason: "x" }))!.status).toBe(400);
    await admin("/admin/staff/grant", { name: "Bob", role: "admin", reason: "co-owner" });
    const { grants } = (await (await admin("/admin/staff"))!.json()) as { grants: { displayName: string }[] };
    expect(grants.map((g) => g.displayName)).toEqual(["Ann", "Bob"]);
    expect(await (await admin("/admin/staff/revoke", { name: "Ann", role: "admin", reason: "x" }))!.json()).toEqual({ outcome: "revoked" });
    expect((await admin("/admin/staff/revoke", { name: "Ann", role: "admin" }))!.status).toBe(400);
    // Revoking an account/grant that isn't active is refused and audited.
    expect(await (await admin("/admin/staff/revoke", { name: "Ann", role: "admin", reason: "again" }))!.json()).toEqual({ outcome: "not_found" });
    expect((await auditRows()).at(-1)).toEqual({ actor: null, action: "operator:revoke", target: ids.Ann, outcome: "not_found" });

    // Operator can query /admin/staff/audit without writing an audit row.
    const rowsBefore = (await auditRows()).length;
    const auditRes = await admin("/admin/staff/audit?actor=operator&limit=2");
    expect(auditRes!.status).toBe(200);
    const auditBody = (await auditRes!.json()) as { entries: StaffAuditEntry[]; next: string | null };
    expect(auditBody.entries).toHaveLength(2);
    expect(auditBody.next).not.toBeNull();
    expect((await admin("/admin/staff/audit?before=bad"))!.status).toBe(400);
    expect((await auditRows()).length).toBe(rowsBefore);
  });
});
