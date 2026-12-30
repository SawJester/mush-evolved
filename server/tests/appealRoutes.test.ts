// Appeals (#662): the player's route, the staff queue and resolving, through handleAuth and handleAdmin like a request.

import { APPEALS_PAGE, MAX_SANCTION_TEXT_LENGTH, type StaffRole } from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { type AdminDeps, handleAdmin } from "../src/adminRoutes.ts";
import { handleAuth } from "../src/auth.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { asOperator, grantRole, type StaffDeps } from "../src/staff.ts";
import { StaffStore } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

const ORIGIN = "https://mush.test";
const DAY = 24 * 60 * 60 * 1000;

let db: SqlDatabase;
let deps: StaffDeps;
let ids: Record<string, string>;
let now: number;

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
    now,
  } as never);
  return { status: response!.status, json: await response!.json() };
}

const outcomes = async () => (await db.prepare("SELECT outcome FROM staff_audit ORDER BY id").all<{ outcome: string }>()).results.map((r) => r.outcome);

/** Issues a sanction on Player through the store and answers its id. */
async function sanction(by: string, target = "Player", kind: "warning" | "site_ban" = "warning"): Promise<number> {
  const ticket = asOperator(deps, "test").ticket;
  const issued = await new SanctionStore(db).issueSanction({ ...ticket, actorId: ids[by]! }, { accountId: ids[target]!, kind, ruleCode: "people", staffNote: "secret note", roomId: "ship-1" });
  if (!issued.ok) throw new Error(issued.reason);
  return issued.sanction.id;
}

async function appeal(by: string, sanctionId: number, message = "Please"): Promise<number> {
  const { json } = await call(`/api/sanctions/${sanctionId}/appeal`, await as(by), { message });
  if (!json.ok) throw new Error(json.reason);
  return json.appealId;
}

const resolve = async (by: string, id: number, body: Record<string, unknown>) => call(`/api/staff/appeals/${id}/resolve`, await as(by), body);

beforeEach(async () => {
  db = migratedDatabase();
  now = 1000;
  deps = { accounts: new AccountStore(db), staff: new StaffStore(db), now };
  ids = {};
  for (const name of ["Admin", "Mod", "Mod2", "Player", "Other"]) await account(name);
  await grant("Admin", "admin");
  await grant("Mod", "moderator");
  await grant("Mod2", "moderator");
});

describe("POST /api/sanctions/<id>/appeal", () => {
  it("sends an appeal of the caller's own sanction, even while site-banned", async () => {
    const id = await sanction("Mod", "Player", "site_ban");
    const { status, json } = await call(`/api/sanctions/${id}/appeal`, await as("Player"), { message: "  I quoted them: idiot  " });
    expect(status).toBe(200);
    const mine = await call("/api/sanctions/mine", await as("Player"));
    expect(mine.json.appeals).toEqual([
      { id: json.appealId, sanctionId: id, message: "I quoted them: idiot", status: "open", createdAt: 1000, resolvedAt: null, resolutionNote: null },
    ]);
  });

  it("refuses the signed out, a bad message, another account's sanction and a second open appeal", async () => {
    const id = await sanction("Mod");
    const player = await as("Player");
    expect((await call(`/api/sanctions/${id}/appeal`, {}, { message: "x" })).status).toBe(401);
    expect((await call(`/api/sanctions/${id}/appeal`, player, { message: "   " })).json.reason).toBe("invalid");
    expect((await call(`/api/sanctions/${id}/appeal`, player, { message: "x".repeat(MAX_SANCTION_TEXT_LENGTH + 1) })).status).toBe(400);
    expect(await call(`/api/sanctions/${id}/appeal`, await as("Other"), { message: "x" })).toEqual({ status: 404, json: { ok: false, reason: "not_found" } });
    await appeal("Player", id);
    expect(await call(`/api/sanctions/${id}/appeal`, player, { message: "x" })).toEqual({ status: 409, json: { ok: false, reason: "already_open" } });
  });

  it("waits 7 days after a rejection, for that sanction only", async () => {
    const id = await sanction("Mod");
    await resolve("Mod2", await appeal("Player", id), { decision: "reject" });
    now += 7 * DAY - 1;
    expect((await call(`/api/sanctions/${id}/appeal`, await as("Player"), { message: "x" })).json.reason).toBe("appeal_cooldown");
    expect(await appeal("Player", await sanction("Mod"))).toBeGreaterThan(0);
    now += 1;
    expect((await call(`/api/sanctions/${id}/appeal`, await as("Player"), { message: "x" })).status).toBe(200);
  });
});

describe("GET /api/staff/appeals", () => {
  it("is staff only, and refuses a bad show or cursor", async () => {
    expect((await call("/api/staff/appeals")).status).toBe(401);
    expect((await call("/api/staff/appeals", await as("Player"))).status).toBe(403);
    expect((await call("/api/staff/appeals?show=all", await as("Mod"))).status).toBe(400);
    expect((await call("/api/staff/appeals?cursor=-1", await as("Mod"))).status).toBe(400);
  });

  it("lists open appeals with who may resolve them, then resolved ones", async () => {
    const id = await appeal("Player", await sanction("Mod"));
    const forIssuer = await call("/api/staff/appeals", await as("Mod"));
    expect(forIssuer.json.appeals).toMatchObject([{ id, blocked: "not_independent", sanction: { roomId: "ship-1", issuedBy: ids.Mod } }]);
    expect(forIssuer.json.names).toEqual({ [ids.Player!]: "Player", [ids.Mod!]: "Mod" });
    expect((await call("/api/staff/appeals", await as("Mod2"))).json.appeals[0].blocked).toBeNull();
    expect((await call("/api/staff/appeals?show=resolved", await as("Mod2"))).json.appeals).toEqual([]);
    await resolve("Mod2", id, { decision: "reject" });
    expect((await call("/api/staff/appeals", await as("Mod2"))).json.appeals).toEqual([]);
    expect((await call("/api/staff/appeals?show=resolved", await as("Mod2"))).json.appeals).toMatchObject([{ id, status: "rejected", resolvedBy: ids.Mod2, blocked: null }]);
  });

  it("pages, open ones oldest first and resolved ones newest first", async () => {
    const sent: number[] = [];
    for (let i = 0; i <= APPEALS_PAGE; i++) sent.push(await appeal("Player", await sanction("Mod")));
    const mod = await as("Mod2");
    const first = (await call("/api/staff/appeals", mod)).json;
    expect(first.appeals.map((a: { id: number }) => a.id)).toEqual(sent.slice(0, APPEALS_PAGE));
    const second = (await call(`/api/staff/appeals?cursor=${first.next}`, mod)).json;
    expect(second).toMatchObject({ appeals: [{ id: sent.at(-1) }], next: null });
    await resolve("Mod2", sent[0]!, { decision: "reject" });
    await resolve("Mod2", sent[1]!, { decision: "accept" });
    const resolved = (await call("/api/staff/appeals?show=resolved", mod)).json;
    expect(resolved.appeals.map((a: { id: number }) => a.id)).toEqual([sent[1], sent[0]]);
  });
});

describe("POST /api/staff/appeals/<id>/resolve", () => {
  it("lets another moderator accept: lifts the sanction, tells the player and names nobody", async () => {
    const sanctionId = await sanction("Mod");
    const id = await appeal("Player", sanctionId);
    expect(await resolve("Mod2", id, { decision: "accept", note: "A mistake" })).toEqual({ status: 200, json: { ok: true, status: "accepted" } });
    const mine = (await call("/api/sanctions/mine", await as("Player"))).json;
    expect(mine.sanctions[0]).toMatchObject({ id: sanctionId, revokedAt: 1000 });
    expect(mine.appeals[0]).toMatchObject({ status: "accepted", resolutionNote: "A mistake" });
    const notices = await new NotificationStore(db).list(ids.Player!);
    expect(notices[0]).toMatchObject({ kind: "sanction_revoked", params: { sanctionId, viaAppeal: true } });
    const seen = JSON.stringify([mine, notices]);
    for (const secret of [ids.Mod!, ids.Mod2!, "Mod2", "secret note"]) expect(seen).not.toContain(secret);
    expect((await outcomes()).at(-1)).toBe("appeal_accepted");
  });

  it("refuses the issuer, the sanctioned staff member, an equal rank and non-staff", async () => {
    const id = await appeal("Player", await sanction("Mod"));
    expect((await resolve("Player", id, { decision: "accept" })).status).toBe(403);
    expect(await resolve("Mod", id, { decision: "accept" })).toEqual({ status: 403, json: { ok: false, reason: "not_independent" } });
    const against = await appeal("Mod2", await sanction("Admin", "Mod2"));
    expect((await resolve("Mod2", against, { decision: "accept" })).json.reason).toBe("not_independent");
    expect((await resolve("Mod", against, { decision: "accept" })).json.reason).toBe("outranked");
    expect((await outcomes()).filter((o) => o.startsWith("refused:"))).toEqual(["refused:not_independent", "refused:not_independent", "refused:outranked"]);
  });

  it("answers a bad body, an unknown appeal and one resolved already", async () => {
    const id = await appeal("Player", await sanction("Mod"));
    expect((await resolve("Mod2", id, { decision: "maybe" })).status).toBe(400);
    expect((await resolve("Mod2", 999, { decision: "accept" })).status).toBe(404);
    await resolve("Mod2", id, { decision: "reject" });
    expect(await resolve("Mod2", id, { decision: "accept" })).toEqual({ status: 409, json: { ok: false, reason: "not_open" } });
  });
});

describe("/admin/staff/appeals (the operator)", () => {
  const TOKEN = "s3cret-token";
  const admin = async (path: string, body?: unknown) => {
    const text = JSON.stringify(body);
    const response = await handleAdmin(
      new Request(`https://x${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json", ...(text && { "Content-Length": String(text.length) }) },
        ...(text && { body: text }),
      }),
      { ADMIN_TOKEN: TOKEN },
      () => ({ staff: deps, sanctions: new SanctionStore(db) }) as unknown as AdminDeps,
    );
    return { status: response!.status, json: response!.status === 405 ? null : await response!.json() };
  };

  it("lists and resolves any appeal, audited with no actor", async () => {
    const id = await appeal("Mod2", await sanction("Admin", "Mod2"));
    expect((await admin("/admin/staff/appeals")).json).toMatchObject({ appeals: [{ id, blocked: null }], next: null });
    expect((await admin(`/admin/staff/appeals/${id}/resolve`)).status).toBe(405);
    expect((await admin(`/admin/staff/appeals/${id}/resolve`, { decision: "?" })).status).toBe(400);
    expect(await admin(`/admin/staff/appeals/${id}/resolve`, { decision: "accept" })).toEqual({ status: 200, json: { outcome: "accepted" } });
    const row = await db.prepare("SELECT actor_id AS actor, action, outcome FROM staff_audit ORDER BY id DESC LIMIT 1").first();
    expect(row).toEqual({ actor: null, action: "operator:resolve_appeal", outcome: "appeal_accepted" });
  });
});
