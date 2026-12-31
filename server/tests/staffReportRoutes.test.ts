// The staff reports queue (#961): listing, reading and closing reports, and sanctions that answer them, through
// handleAuth like a request.

import { REPORT_GROUPS_PAGE, type StaffRole } from "@mush2/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AccountStore, type SqlDatabase } from "../src/accountStore.ts";
import { handleAuth } from "../src/auth.ts";
import { NotificationStore } from "../src/notificationStore.ts";
import { type NewReport, ReportStore } from "../src/reportStore.ts";
import { SanctionStore } from "../src/sanctionStore.ts";
import { asOperator, grantRole, type StaffDeps } from "../src/staff.ts";
import { StaffStore } from "../src/staffStore.ts";
import { migratedDatabase } from "./sqliteD1.ts";

const ORIGIN = "https://mush.test";

let db: SqlDatabase;
let deps: StaffDeps;
let reports: ReportStore;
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
  const text = JSON.stringify(body);
  const init: RequestInit =
    body === undefined
      ? { headers }
      : { method: "POST", headers: { ...headers, "Content-Type": "application/json", "Content-Length": String(new TextEncoder().encode(text).length) }, body: text };
  const response = await handleAuth(new Request(`${ORIGIN}${path}`, init), {} as Env, {
    store: deps.accounts,
    staff: deps.staff,
    notifications: new NotificationStore(db),
    sanctions: new SanctionStore(db),
    reports,
    now,
  } as never);
  return { status: response!.status, json: await response!.json() };
}

/** Files a player report and answers its id. */
async function report(by: string, target: string, roomId = "ship-1", at = now): Promise<number> {
  const filed: NewReport = {
    roomId,
    reporterAccountId: ids[by]!,
    targetKind: "player",
    targetAccountId: ids[target]!,
    targetSeat: "p1",
    reason: "cheating",
    note: `by ${by}`,
    cycle: 5,
  };
  expect(await reports.submit(filed, at)).toEqual({ outcome: "created" });
  return (await db.prepare("SELECT MAX(id) AS id FROM reports").first<{ id: number }>())!.id;
}

const row = async (id: number) => db.prepare("SELECT status, outcome, closed_at, closed_by FROM reports WHERE id = ?").bind(id).first();
const lastAudit = async () => db.prepare("SELECT action, outcome, target_account, target_room, detail FROM staff_audit ORDER BY id DESC LIMIT 1").first();
const list = async (query = "") => (await call(`/api/staff/reports${query}`, await as("Mod"))).json;
const group = async (target: string, show = "open", roomId = "ship-1") =>
  (await call(`/api/staff/reports/group?room=${roomId}&account=${ids[target]}&show=${show}`, await as("Mod"))).json;
const close = async (by: string, target: string, reportIds: number[], sanctionId: unknown = null) =>
  call("/api/staff/reports/close", await as(by), { roomId: "ship-1", accountId: ids[target], reportIds, sanctionId });
const issue = async (body: Record<string, unknown>) => call("/api/staff/sanctions", await as("Mod"), { accountId: ids.Player, kind: "warning", ruleCode: "people", ...body });
const recordOf = async (name: string) => (await call(`/api/staff/players/${ids[name]}`, await as("Mod"))).json.player;

beforeEach(async () => {
  db = migratedDatabase();
  now = 1000;
  deps = { accounts: new AccountStore(db), staff: new StaffStore(db), now };
  reports = new ReportStore(db);
  ids = {};
  for (const name of ["Mod", "Mod2", "Player", "Other", "Ann", "Bob"]) await account(name);
  await grant("Mod", "moderator");
  await grant("Mod2", "moderator");
});

describe("permissions", () => {
  it("refuses everyone but staff, alike whether or not there are reports", async () => {
    const id = await report("Ann", "Player");
    const paths = ["/api/staff/reports", `/api/staff/reports/group?room=ship-1&account=${ids.Player}`];
    for (const path of paths) {
      expect(await call(path)).toEqual({ status: 401, json: { ok: false, reason: "signed_out" } });
      expect(await call(path, await as("Ann"))).toEqual({ status: 403, json: { ok: false, reason: "forbidden" } });
    }
    expect((await call("/api/staff/reports/close", {}, { roomId: "ship-1", accountId: ids.Player, reportIds: [id], sanctionId: null })).status).toBe(401);
    expect((await close("Ann", "Player", [id])).status).toBe(403);
    expect(await row(id)).toMatchObject({ status: "open" });
  });

  it("refuses bad queries and bodies", async () => {
    const mod = await as("Mod");
    for (const query of ["show=all", "sort=name", "cursor=x"]) expect((await call(`/api/staff/reports?${query}`, mod)).status).toBe(400);
    expect((await call("/api/staff/reports/group?room=ship-1", mod)).status).toBe(400);
    expect((await close("Mod", "Player", [])).status).toBe(400);
    expect((await close("Mod", "Player", [1], "7")).status).toBe(400);
  });
});

describe("GET /api/staff/reports", () => {
  it("groups open reports by game and account, sorted as asked, and audits the read", async () => {
    await report("Ann", "Player", "ship-1", 100);
    await report("Bob", "Player", "ship-1", 300);
    await report("Ann", "Other", "ship-1", 200);
    await report("Ann", "Player", "ship-2", 400);
    const order = (json: any) => json.groups.map((g: any) => `${g.roomId}:${json.names[g.accountId]}:${g.count}`);
    expect(order(await list())).toEqual(["ship-2:Player:1", "ship-1:Player:2", "ship-1:Other:1"]);
    expect(order(await list("?sort=oldest"))).toEqual(["ship-1:Player:2", "ship-1:Other:1", "ship-2:Player:1"]);
    expect(order(await list("?sort=most"))[0]).toBe("ship-1:Player:2");
    expect((await list()).groups[1]).toMatchObject({ oldestAt: 100, newestAt: 300, finished: false });
    expect(await lastAudit()).toMatchObject({ action: "view_reports", outcome: "listed" });
  });

  it("pages every sort without repeating or skipping a group, ties included", async () => {
    const reporters = ["Ann", "Bob", "Other", "Mod2"];
    const total = REPORT_GROUPS_PAGE + 5;
    for (let i = 0; i < total; i++) await report(reporters[i % 4]!, "Player", `ship-${i}`, 100);
    for (const sort of ["newest", "oldest", "most"]) {
      const first = await list(`?sort=${sort}`);
      expect(first.groups).toHaveLength(REPORT_GROUPS_PAGE);
      const second = await list(`?sort=${sort}&cursor=${encodeURIComponent(first.next)}`);
      expect(second.next).toBeNull();
      const rooms = [...first.groups, ...second.groups].map((g: any) => g.roomId);
      expect(new Set(rooms).size).toBe(total);
      expect(rooms).toHaveLength(total);
    }
  });
});

describe("GET /api/staff/reports/group", () => {
  it("shows a message report's cited message in its context, and nothing of other groups", async () => {
    await report("Ann", "Player");
    await report("Ann", "Other");
    const context = [
      { id: 7, channel: "mush" as const, seq: 0, from: "p2", at: 10, cycle: 3, text: "before" },
      { id: 8, channel: "mush" as const, seq: 1, from: "p1", at: 20, cycle: 3, text: "bad words", cited: true as const },
    ];
    await reports.submit(
      { roomId: "ship-1", reporterAccountId: ids.Bob!, targetKind: "message", targetAccountId: ids.Player!, targetSeat: "p1", messageId: 8, channel: "mush", messageSeq: 1, reason: "spam", note: null, cycle: 3, context },
      2000,
    );
    const { reports: shown, names } = await group("Player");
    expect(shown).toHaveLength(2);
    expect(shown[0]).toMatchObject({ targetKind: "message", channel: "mush", cycle: 3, context });
    expect(shown[1]).toMatchObject({ targetKind: "player", note: "by Ann", cycle: 5, context: null });
    expect(names).toEqual({ [ids.Player!]: "Player", [ids.Ann!]: "Ann", [ids.Bob!]: "Bob" });
    expect(await lastAudit()).toMatchObject({ outcome: "listed", target_account: ids.Player, target_room: "ship-1" });
  });
});

describe("POST /api/staff/reports/close", () => {
  it("closes the reports shown, leaving one filed since open, which keeps the game", async () => {
    const shown = await report("Ann", "Player");
    const later = await report("Bob", "Player");
    expect((await close("Mod", "Player", [shown])).json).toEqual({ ok: true, closed: 1 });
    expect(await row(shown)).toEqual({ status: "closed", outcome: "dismissed", closed_at: 1000, closed_by: ids.Mod });
    expect(await lastAudit()).toEqual({ action: "close_reports", outcome: "reports_dismissed", target_account: ids.Player, target_room: "ship-1", detail: `reports ${shown}` });
    expect((await group("Player")).reports.map((r: any) => r.id)).toEqual([later]);
    expect((await group("Player", "closed")).reports.map((r: any) => r.id)).toEqual([shown]);
    expect((await list("?show=closed")).groups).toHaveLength(1);
    expect(await reports.hasOpenReports("ship-1")).toBe(true);
    await close("Mod", "Player", [later]);
    expect(await reports.hasOpenReports("ship-1")).toBe(false);
    expect((await list()).groups).toEqual([]);
  });

  it("keeps the first outcome, moderator and time when closed twice", async () => {
    const id = await report("Ann", "Player");
    const sanctionId = (await issue({})).json.sanction.id;
    await close("Mod", "Player", [id], sanctionId);
    now = 5000;
    expect((await close("Mod2", "Player", [id])).json).toEqual({ ok: true, closed: 0 });
    expect(await row(id)).toEqual({ status: "closed", outcome: "upheld", closed_at: 1000, closed_by: ids.Mod });
    expect(await lastAudit()).toMatchObject({ outcome: "refused:already_closed" });
  });

  it("closes late reports as upheld by linking them to a sanction the player already has", async () => {
    const id = await report("Ann", "Player");
    const sanctionId = (await issue({})).json.sanction.id;
    expect((await group("Player")).linkable).toEqual([{ sanctionId, kind: "warning", issuedAt: 1000 }]);
    now = 3000;
    expect((await close("Mod2", "Player", [id], sanctionId)).json).toEqual({ ok: true, closed: 1 });
    expect(await row(id)).toEqual({ status: "closed", outcome: "upheld", closed_at: 3000, closed_by: ids.Mod2 });
    expect(await lastAudit()).toMatchObject({ outcome: "reports_upheld", detail: `reports ${id}; sanction ${sanctionId}` });
    expect((await group("Player", "closed")).reports[0].sanctions).toEqual([{ sanctionId, kind: "warning", revokedAt: null }]);
  });

  it("links nothing to a report closed already", async () => {
    const id = await report("Ann", "Player");
    await close("Mod", "Player", [id]);
    const sanctionId = (await issue({})).json.sanction.id;
    expect((await close("Mod", "Player", [id], sanctionId)).json).toEqual({ ok: true, closed: 0 });
    expect((await group("Player", "closed")).reports[0]).toMatchObject({ outcome: "dismissed", sanctions: [] });
  });

  it("refuses an unknown sanction, another player's and a lifted one, closing nothing", async () => {
    const id = await report("Ann", "Player");
    const others = (await issue({ accountId: ids.Other })).json.sanction.id;
    const lifted = (await issue({})).json.sanction.id;
    await call(`/api/staff/sanctions/${lifted}/revoke`, await as("Mod"), {});
    expect((await group("Player")).linkable).toEqual([]);
    for (const sanctionId of [999, others, lifted]) {
      expect(await close("Mod", "Player", [id], sanctionId)).toEqual({ status: 400, json: { ok: false, reason: "invalid" } });
    }
    expect(await lastAudit()).toMatchObject({ outcome: "refused:invalid_sanction", target_account: ids.Player });
    expect(await row(id)).toMatchObject({ status: "open" });
  });

  it("never closes a report of another group", async () => {
    const other = await report("Ann", "Other");
    expect((await close("Mod", "Player", [other])).json).toEqual({ ok: true, closed: 0 });
    expect(await row(other)).toMatchObject({ status: "open" });
  });
});

describe("sanctions that answer reports", () => {
  it("closes the ticked reports as upheld and links them; the others stay open", async () => {
    const ticked = await report("Ann", "Player");
    const unticked = await report("Bob", "Player");
    const { status, json } = await issue({ reportIds: [ticked] });
    expect(status).toBe(200);
    expect(await row(ticked)).toEqual({ status: "closed", outcome: "upheld", closed_at: 1000, closed_by: ids.Mod });
    expect(await row(unticked)).toMatchObject({ status: "open", outcome: null });
    const audit = await db.prepare("SELECT detail FROM staff_audit WHERE outcome = 'sanction_issued'").first<{ detail: string }>();
    expect(audit!.detail).toBe(`warning (people); reports ${ticked} #${json.sanction.id}`);
    const link = { sanctionId: json.sanction.id, kind: "warning", revokedAt: null };
    expect((await recordOf("Player")).reports.find((r: any) => r.id === ticked).sanctions).toEqual([link]);
    expect((await group("Player", "closed")).reports[0].sanctions).toEqual([link]);
  });

  it("links an upheld report to a second sanction without changing how it was closed", async () => {
    const id = await report("Ann", "Player");
    const first = (await issue({ kind: "name_reset", reportIds: [id] })).json.sanction.id;
    const before = await row(id);
    now = 9000;
    const second = (await issue({ kind: "game_ban", reportIds: [id] })).json.sanction.id;
    expect(await row(id)).toEqual(before);
    const [shown] = (await group("Player", "closed")).reports;
    expect(shown.sanctions.map((s: any) => s.sanctionId)).toEqual([first, second]);
  });

  it("doesn't link a report another moderator dismissed meanwhile", async () => {
    const id = await report("Ann", "Player");
    await close("Mod2", "Player", [id]);
    expect((await issue({ reportIds: [id] })).status).toBe(200);
    expect(await row(id)).toMatchObject({ outcome: "dismissed", closed_by: ids.Mod2 });
    expect((await group("Player", "closed")).reports[0].sanctions).toEqual([]);
  });

  it("closes nothing when the sanction is refused, as for a report against someone else", async () => {
    const mine = await report("Ann", "Player");
    const other = await report("Ann", "Other");
    expect((await issue({ ruleCode: "nope", reportIds: [mine] })).json.ok).toBe(false);
    expect((await issue({ kind: "kick", reportIds: [mine] })).json.reason).toBe("not_aboard");
    expect((await issue({ reportIds: [mine, other] })).json.reason).toBe("invalid_sanction");
    expect(await row(mine)).toMatchObject({ status: "open" });
    expect(await row(other)).toMatchObject({ status: "open" });
    expect((await recordOf("Player")).sanctions).toEqual([]);
  });

  it("keeps the report closed and linked once the sanction is lifted, and says so", async () => {
    const id = await report("Ann", "Player");
    const sanctionId = (await issue({ reportIds: [id] })).json.sanction.id;
    now = 7000;
    expect((await call(`/api/staff/sanctions/${sanctionId}/revoke`, await as("Mod"), {})).status).toBe(200);
    expect(await row(id)).toMatchObject({ status: "closed", outcome: "upheld", closed_at: 1000 });
    expect((await group("Player", "closed")).reports[0].sanctions).toEqual([{ sanctionId, kind: "warning", revokedAt: 7000 }]);
  });

  it("tells the player nothing about the report", async () => {
    const id = await report("Ann", "Player");
    await issue({ reportIds: [id] });
    const player = await as("Player");
    for (const path of ["/api/sanctions/mine", "/api/notifications", "/api/me"]) {
      const { status, json } = await call(path, player);
      expect(status).toBe(200);
      const text = JSON.stringify(json);
      expect(text).not.toMatch(/report/i);
      expect(text).not.toContain(ids.Ann);
      expect(text).not.toContain(ids.Mod);
    }
  });
});
