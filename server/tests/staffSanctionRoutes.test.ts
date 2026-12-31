// The staff player pages' routes (#660): search, dossier, issue, revoke, retry, through handleAuth like a request.

import type { StaffRole } from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import type { KickResult } from "../src/GameRoom.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { ReportStore } from "../src/reportStore.ts";
import type { LiveRoomDeps } from "../src/sanctionEnforcement.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { asOperator, grantRole, type StaffDeps } from "../src/staff.ts";
import { StaffStore } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

const ORIGIN = "https://mush.test";
const DAY = 24 * 60 * 60 * 1000;

let db: SqlDatabase;
let deps: StaffDeps;
let reports: ReportStore;
let ids: Record<string, string>;
let kicks: string[];
let kickResult: KickResult;
let now: number;

const live: LiveRoomDeps = {
  currentShip: (accountId) => deps.accounts.currentShip(accountId),
  kick: async (roomId, accountId) => {
    kicks.push(`${roomId}:${accountId}`);
    return kickResult;
  },
  renameSeat: async () => "renamed",
  checkStanding: async () => "flagged",
  dropVote: async () => {},
};

async function account(name: string): Promise<void> {
  const result = await deps.accounts.createAccount(name, "google", name, 1);
  if (!result.ok) throw new Error(result.reason);
  ids[name] = result.account.id;
}

async function grant(name: string, role: StaffRole): Promise<void> {
  expect(await grantRole(deps, asOperator(deps, "grant"), role, name, null)).toBe("granted");
}

async function as(name: string): Promise<Record<string, string>> {
  return { Cookie: `__Host-mush2_session=${await deps.accounts.createSession(ids[name]!, 10_000_000_000)}` };
}

async function call(path: string, headers: Record<string, string> = {}, body?: unknown): Promise<{ status: number; json: any }> {
  const init: RequestInit =
    body === undefined
      ? { headers, ...(path.includes("retry-room") && { method: "POST" }) }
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
    reports,
    liveRooms: live,
    now,
  } as never);
  return { status: response!.status, json: await response!.json() };
}

const outcomes = async () => (await db.prepare("SELECT outcome FROM staff_audit ORDER BY id").all<{ outcome: string }>()).results.map((r) => r.outcome);

const issue = async (by: string, body: Record<string, unknown>) => call("/api/staff/sanctions", await as(by), { ruleCode: "1.2", ...body });

beforeEach(async () => {
  db = migratedDatabase();
  now = 1000;
  deps = { accounts: new AccountStore(db), staff: new StaffStore(db), now };
  reports = new ReportStore(db);
  ids = {};
  kicks = [];
  kickResult = "kicked";
  live.renameSeat = async () => "renamed";
  for (const name of ["Admin", "Mod", "Mod2", "Player", "Other"]) await account(name);
  await grant("Admin", "admin");
  await grant("Mod", "moderator");
  await grant("Mod2", "moderator");
});

describe("GET /api/staff/players", () => {
  it("is staff only, and refuses an empty or overlong query", async () => {
    expect((await call("/api/staff/players?q=pl")).status).toBe(401);
    expect(await call("/api/staff/players?q=pl", await as("Player"))).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    expect((await call("/api/staff/players?q=%20", await as("Mod"))).status).toBe(400);
    expect((await call(`/api/staff/players?q=${"a".repeat(65)}`, await as("Mod"))).status).toBe(400);
  });

  it("finds by account ID, by the start of the current name, and by a past name; and audits the search", async () => {
    const mod = await as("Mod");
    expect((await call(`/api/staff/players?q=${ids.Other}`, mod)).json).toEqual({ ok: true, players: [{ accountId: ids.Other, displayName: "Other", pastName: null }] });
    expect((await call("/api/staff/players?q=pLa", mod)).json.players).toEqual([{ accountId: ids.Player, displayName: "Player", pastName: null }]);
    expect(await deps.accounts.rename(ids.Player!, "Renamed", 2000)).toBe("ok");
    expect((await call("/api/staff/players?q=play", mod)).json.players).toEqual([{ accountId: ids.Player, displayName: "Renamed", pastName: "Player" }]);
    expect(await outcomes()).toEqual(["granted", "granted", "granted", "listed", "listed", "listed"]);
  });

  it("matches non-ASCII past names ignoring case, including a prefix followed by an emoji", async () => {
    const mod = await as("Mod");
    expect(await deps.accounts.rename(ids.Other!, "Élodie", 2000)).toBe("ok");
    expect(await deps.accounts.rename(ids.Other!, "Ana😀x", 2000 + DAY)).toBe("ok");
    expect(await deps.accounts.rename(ids.Other!, "Plain", 2000 + 2 * DAY)).toBe("ok");
    expect((await call(`/api/staff/players?q=${encodeURIComponent("élo")}`, mod)).json.players).toEqual([{ accountId: ids.Other, displayName: "Plain", pastName: "Élodie" }]);
    expect((await call("/api/staff/players?q=ana", mod)).json.players).toEqual([{ accountId: ids.Other, displayName: "Plain", pastName: "Ana😀x" }]);
  });
});

describe("GET /api/staff/players/<id>", () => {
  it("answers 404 for an unknown account, audited", async () => {
    expect(await call("/api/staff/players/nobody", await as("Mod"))).toEqual({ status: 404, json: { ok: false, reason: "not_found" } });
    expect((await outcomes()).at(-1)).toBe("refused:not_found");
  });

  it("shows the record with roles, ship, reports and the names of everyone it mentions", async () => {
    await deps.accounts.boardShip(ids.Mod2!, "ship-1", 1);
    await reports.submit({ roomId: "ship-1", reporterAccountId: ids.Other!, targetKind: "player", targetAccountId: ids.Mod2!, targetSeat: "p1", reason: "cheating", note: null, cycle: 2 }, 500);
    expect((await issue("Admin", { accountId: ids.Mod2, kind: "warning" })).status).toBe(200);
    const { status, json } = await call(`/api/staff/players/${ids.Mod2}`, await as("Mod"));
    expect(status).toBe(200);
    expect(json.player).toMatchObject({
      accountId: ids.Mod2,
      displayName: "Mod2",
      staffRoles: ["moderator"],
      activeShip: "ship-1",
      reports: [{ reporterId: ids.Other, reason: "cheating", status: "open" }],
      sanctions: [{ kind: "warning", issuedBy: ids.Admin }],
      standing: { status: "unacknowledged_warning" },
      suggestion: { kind: "game_ban" },
      inactivityGames: 0,
    });
    expect(json.player.names).toEqual({ [ids.Admin!]: "Admin", [ids.Other!]: "Other" });
    expect(json.player.reports[0]).not.toHaveProperty("context");
  });
});

describe("POST /api/staff/players/<id>/check-discord", () => {
  const LINKED = "123456789012345678";
  // One digit apart, and the same number once rounded to a JavaScript number.
  const NEAR = "123456789012345679";
  const ANOTHER = "223456789012345678";

  const check = async (by: string, target: string, discordId: unknown) =>
    call(`/api/staff/players/${ids[target] ?? target}/check-discord`, await as(by), { discordId });
  const link = (name: string, discordId: string) =>
    db.prepare("INSERT INTO identities (provider, provider_user_id, account_id, created_at) VALUES ('discord', ?, ?, 1)").bind(discordId, ids[name]!).run();
  const auditRows = async () => (await db.prepare("SELECT * FROM staff_audit ORDER BY id").all<Record<string, unknown>>()).results;

  beforeEach(async () => {
    await link("Player", LINKED);
    await link("Mod2", ANOTHER);
  });

  it("answers only whether the ID matches, and the same mismatch for another account's ID", async () => {
    expect(await check("Mod", "Player", LINKED)).toEqual({ status: 200, json: { ok: true, result: "match" } });
    expect(await check("Mod", "Player", NEAR)).toEqual({ status: 200, json: { ok: true, result: "mismatch" } });
    expect(await check("Mod", "Player", ANOTHER)).toEqual({ status: 200, json: { ok: true, result: "mismatch" } });
    expect(await check("Mod", "Other", LINKED)).toEqual({ status: 200, json: { ok: true, result: "not_linked" } });
  });

  it("audits who checked which account and the result, without any Discord ID", async () => {
    const before = (await auditRows()).length;
    await check("Mod", "Player", LINKED);
    await check("Mod", "Player", NEAR);
    await check("Mod", "Other", ANOTHER);
    const rows = (await auditRows()).slice(before);
    expect(rows).toMatchObject([
      { actor_id: ids.Mod, target_account: ids.Player, outcome: "match" },
      { actor_id: ids.Mod, target_account: ids.Player, outcome: "mismatch" },
      { actor_id: ids.Mod, target_account: ids.Other, outcome: "not_linked" },
    ]);
    const text = JSON.stringify(rows);
    for (const id of [LINKED, NEAR, ANOTHER]) expect(text).not.toContain(id);
  });

  it("refuses anything that isn't a numeric user ID", async () => {
    for (const bad of ["someone", "someone#1234", "1234", `${LINKED}0000`, ` ${LINKED}`, Number(LINKED), undefined]) {
      expect(await check("Mod", "Player", bad)).toEqual({ status: 400, json: { ok: false, reason: "invalid" } });
    }
  });

  it("is staff only, and answers 404 for an unknown account", async () => {
    const path = `/api/staff/players/${ids.Player}/check-discord`;
    expect(await call(path, {}, { discordId: LINKED })).toEqual({ status: 401, json: { ok: false, reason: "signed_out" } });
    expect(await check("Player", "Player", LINKED)).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    expect(await check("Mod", "nobody", LINKED)).toEqual({ status: 404, json: { ok: false, reason: "not_found" } });
  });

  it("keeps the Discord ID out of the player's record", async () => {
    const { json } = await call(`/api/staff/players/${ids.Player}`, await as("Mod"));
    expect(JSON.stringify(json)).not.toContain(LINKED);
  });
});

describe("POST /api/staff/sanctions", () => {
  it("needs the sanction permission", async () => {
    expect(await issue("Player", { accountId: ids.Other, kind: "warning" })).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
  });

  it("refuses an account at or above the caller's rank, audited; an admin may sanction a moderator", async () => {
    expect(await issue("Mod", { accountId: ids.Mod2, kind: "warning" })).toEqual({ status: 403, json: { ok: false, reason: "outranked" } });
    expect(await issue("Mod", { accountId: ids.Admin, kind: "warning" })).toEqual({ status: 403, json: { ok: false, reason: "outranked" } });
    expect((await outcomes()).slice(-2)).toEqual(["refused:outranked", "refused:outranked"]);
    expect((await issue("Admin", { accountId: ids.Mod, kind: "warning" })).json).toMatchObject({ ok: true, roomActionFailed: false });
  });

  it("answers self_sanction for the caller's own account", async () => {
    expect(await issue("Mod", { accountId: ids.Mod, kind: "warning" })).toEqual({ status: 400, json: { ok: false, reason: "self_sanction" } });
  });

  it("trims the texts and stores an empty one as null", async () => {
    const { json } = await issue("Mod", { accountId: ids.Player, kind: "warning", reason: "  be kind \n", staffNote: "   " });
    expect(json.sanction).toMatchObject({ reason: "be kind", staffNote: null, issuedBy: ids.Mod });
  });

  it("kicks from the ship the player is aboard, and refuses a kick with no ship", async () => {
    expect(await issue("Mod", { accountId: ids.Player, kind: "kick" })).toEqual({ status: 400, json: { ok: false, reason: "not_aboard" } });
    await deps.accounts.boardShip(ids.Player!, "ship-1", 1);
    const { json } = await issue("Mod", { accountId: ids.Player, kind: "kick" });
    expect(json).toMatchObject({ ok: true, sanction: { kind: "kick", kickedRoomId: "ship-1", kicked: true }, roomActionFailed: false });
    expect(kicks).toEqual([`ship-1:${ids.Player}`]);
  });

  it("issues a game ban with alsoKick and no ship without a kick; refuses alsoKick on a warning", async () => {
    const { json } = await issue("Mod", { accountId: ids.Player, kind: "game_ban", durationMs: DAY, alsoKick: true });
    expect(json).toMatchObject({ ok: true, sanction: { kickedRoomId: null, kicked: false } });
    expect(kicks).toEqual([]);
    expect(await issue("Mod", { accountId: ids.Player, kind: "warning", alsoKick: true })).toEqual({ status: 400, json: { ok: false, reason: "invalid" } });
  });

  it("says roomActionFailed when the ship can't be reached, and audits it", async () => {
    await deps.accounts.boardShip(ids.Player!, "ship-1", 1);
    kickResult = "unavailable";
    const { status, json } = await issue("Mod", { accountId: ids.Player, kind: "game_ban", durationMs: DAY, alsoKick: true });
    expect(status).toBe(200);
    expect(json.roomActionFailed).toBe(true);
    expect((await outcomes()).slice(-2)).toEqual(["sanction_issued", "room_action_failed"]);
  });

  it("refuses a body that doesn't parse", async () => {
    expect(await issue("Mod", { accountId: ids.Player, kind: "mute" })).toEqual({ status: 400, json: { ok: false, reason: "invalid" } });
  });
});

describe("POST /api/staff/sanctions/<id>/revoke", () => {
  it("applies the rank check: a moderator can't lift a sanction on a peer or on themselves", async () => {
    const onMod = (await issue("Admin", { accountId: ids.Mod, kind: "warning" })).json.sanction.id;
    const onMod2 = (await issue("Admin", { accountId: ids.Mod2, kind: "warning" })).json.sanction.id;
    expect(await call(`/api/staff/sanctions/${onMod}/revoke`, await as("Mod"), {})).toEqual({ status: 403, json: { ok: false, reason: "outranked" } });
    expect(await call(`/api/staff/sanctions/${onMod2}/revoke`, await as("Mod"), {})).toEqual({ status: 403, json: { ok: false, reason: "outranked" } });
    expect((await outcomes()).at(-1)).toBe("refused:outranked");
    expect(await call(`/api/staff/sanctions/${onMod}/revoke`, await as("Admin"), { reason: "mistake" })).toEqual({ status: 200, json: { ok: true } });
    expect(await call(`/api/staff/sanctions/${onMod}/revoke`, await as("Admin"), {})).toEqual({ status: 400, json: { ok: false, reason: "already_revoked" } });
  });

  it("answers 404 for an unknown or malformed id", async () => {
    expect((await call("/api/staff/sanctions/999/revoke", await as("Mod"), {})).status).toBe(404);
    expect((await call("/api/staff/sanctions/abc/revoke", await as("Mod"), {})).status).toBe(404);
  });
});

describe("POST /api/staff/sanctions/<id>/retry-room", () => {
  it("runs the kick again", async () => {
    await deps.accounts.boardShip(ids.Player!, "ship-1", 1);
    kickResult = "failed";
    const id = (await issue("Mod", { accountId: ids.Player, kind: "kick" })).json.sanction.id;
    kickResult = "kicked";
    expect(await call(`/api/staff/sanctions/${id}/retry-room`, await as("Mod"))).toEqual({ status: 200, json: { ok: true, roomActionFailed: false } });
    expect(kicks).toHaveLength(2);
    expect((await outcomes()).at(-1)).toBe("room_action_retried");
  });

  it("refuses a revoked sanction and a ban that has ended", async () => {
    const revoked = (await issue("Mod", { accountId: ids.Player, kind: "game_ban", durationMs: DAY })).json.sanction.id;
    await call(`/api/staff/sanctions/${revoked}/revoke`, await as("Mod"), {});
    expect(await call(`/api/staff/sanctions/${revoked}/retry-room`, await as("Mod"))).toEqual({ status: 400, json: { ok: false, reason: "revoked" } });
    const ended = (await issue("Mod", { accountId: ids.Other, kind: "game_ban", durationMs: DAY })).json.sanction.id;
    now += DAY;
    expect(await call(`/api/staff/sanctions/${ended}/retry-room`, await as("Mod"))).toEqual({ status: 400, json: { ok: false, reason: "ended" } });
    expect(await call("/api/staff/sanctions/999/retry-room", await as("Mod"))).toEqual({ status: 404, json: { ok: false, reason: "not_found" } });
  });

  it("retries a name reset only while the account still has the reset name", async () => {
    const renames: string[] = [];
    live.renameSeat = async (roomId, accountId, name) => {
      renames.push(`${roomId}:${accountId}:${name}`);
      return "renamed";
    };
    await deps.accounts.boardShip(ids.Player!, "ship-1", 1);
    const id = (await issue("Mod", { accountId: ids.Player, kind: "name_reset" })).json.sanction.id;
    expect((await call(`/api/staff/sanctions/${id}/retry-room`, await as("Mod"))).json).toEqual({ ok: true, roomActionFailed: false });
    expect(renames).toHaveLength(2);
    expect(await deps.accounts.rename(ids.Player!, "Chosen", now)).toBe("ok");
    expect(await call(`/api/staff/sanctions/${id}/retry-room`, await as("Mod"))).toEqual({ status: 400, json: { ok: false, reason: "renamed" } });
    expect(renames).toHaveLength(2);
    expect((await outcomes()).at(-1)).toBe("refused:renamed");
  });

  it("refuses a sanction on an account of equal or higher rank, audited", async () => {
    await deps.accounts.boardShip(ids.Mod2!, "ship-1", 1);
    const id = (await issue("Admin", { accountId: ids.Mod2, kind: "kick" })).json.sanction.id;
    expect(await call(`/api/staff/sanctions/${id}/retry-room`, await as("Mod"))).toEqual({ status: 403, json: { ok: false, reason: "outranked" } });
    expect(kicks).toHaveLength(1);
    expect((await outcomes()).at(-1)).toBe("refused:outranked");
  });
});
