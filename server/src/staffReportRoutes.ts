// The staff reports queue (#961), in the /api chain (auth.ts). Like staffRoutes.ts: each route reads the session, then
// `asStaff` checks the permission. Every read and close is audited by the ReportStore.
//
//   GET  /api/staff/reports?show=open|closed&sort=newest|oldest|most&cursor=   one page of groups (view_reports)
//   GET  /api/staff/reports/group?room=&account=&show=open|closed              one group's reports in full (view_reports)
//   POST /api/staff/reports/close                                              dismiss reports, or link them to a sanction (close_reports)
//
// Reports about running games are shown in full, private and Mush channels included, also to a moderator playing that
// game (owner, 2026-12-30; docs/plans/moderation.md, "Staff"). Only the filtered text stored with the report is sent.

import {
  MAX_REPORT_CURSOR_LENGTH,
  REPORT_SORTS,
  REPORT_STATUSES,
  type ReportSort,
  type ReportStatus,
  type StaffCloseReportsResponse,
  type StaffReportGroupResponse,
  type StaffReportsResponse,
} from "@mush2/shared";
import type { StaffCloseReportsRequestBody } from "./apiSchemas.ts";
import type { CurrentSession } from "./auth.ts";
import { json, type JsonResponse } from "./http.ts";
import type { ReportCursor, ReportStore } from "./reportStore.ts";
import { asStaff, type StaffDeps } from "./staff.ts";

export interface StaffReportRouteDeps extends StaffDeps {
  session: () => Promise<CurrentSession | null>;
  reports: ReportStore;
}

const cookiesOf = (session: CurrentSession | null) => (session?.renewedCookie ? [session.renewedCookie] : []);

const CURSOR = /^(\d{1,16}):([A-Za-z0-9-]{1,64}):([^:]{1,64})$/;

const encodeCursor = (c: ReportCursor): string => `${c.value}:${c.roomId}:${c.accountId}`;

function decodeCursor(raw: string): ReportCursor | null {
  const match = raw.length <= MAX_REPORT_CURSOR_LENGTH ? CURSOR.exec(raw) : null;
  if (!match) return null;
  return { value: Number(match[1]), roomId: match[2]!, accountId: match[3]! };
}

/** The status asked for; `open` when missing, null when it isn't one. */
function parseShow(raw: string | undefined): ReportStatus | null {
  return REPORT_STATUSES.find((s) => s === (raw || "open")) ?? null;
}

/** The sort asked for; `newest` when missing, null when it isn't one. */
function parseSort(raw: string | undefined): ReportSort | null {
  return REPORT_SORTS.find((s) => s === (raw || "newest")) ?? null;
}

/** `GET /api/staff/reports`. */
export async function staffReportsRoute(
  query: { show: string | undefined; sort: string | undefined; cursor: string | undefined },
  deps: StaffReportRouteDeps,
): Promise<JsonResponse<StaffReportsResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffReportsResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_reports");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const show = parseShow(query.show);
  const sort = parseSort(query.sort);
  const cursor = query.cursor ? decodeCursor(query.cursor) : null;
  const isBadCursor = Boolean(query.cursor) && cursor === null;
  // i18n-ignore: API reason code
  if (!show || !sort || isBadCursor) return reply({ ok: false, reason: "invalid" }, 400);
  const { groups, next } = await deps.reports.listGroups(actor.ticket, show, sort, cursor);
  const names = await deps.accounts.displayNames(groups.map((g) => g.accountId));
  return reply({ ok: true, groups, names, next: next && encodeCursor(next) }, 200);
}

/** `GET /api/staff/reports/group`. */
export async function staffReportGroupRoute(
  query: { room: string | undefined; account: string | undefined; show: string | undefined },
  deps: StaffReportRouteDeps,
): Promise<JsonResponse<StaffReportGroupResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffReportGroupResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_reports");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const show = parseShow(query.show);
  const { room, account } = query;
  // i18n-ignore: API reason code
  if (!show || !room || !account || room.length > 64 || account.length > 64) return reply({ ok: false, reason: "invalid" }, 400);
  const reports = await deps.reports.readGroup(actor.ticket, room, account, show);
  const mentioned = [account, ...reports.flatMap((r) => [r.reporterId, r.closedBy])];
  const names = await deps.accounts.displayNames(mentioned.filter((id): id is string => id !== null));
  const linkable = show === "open" ? await deps.reports.linkableSanctions(account) : [];
  return reply({ ok: true, reports, names, linkable }, 200);
}

/** `POST /api/staff/reports/close`. */
export async function staffCloseReportsRoute(
  body: StaffCloseReportsRequestBody | null,
  deps: StaffReportRouteDeps,
): Promise<JsonResponse<StaffCloseReportsResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffCloseReportsResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "close_reports");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const closed = await deps.reports.closeReports(actor.ticket, body.roomId, body.accountId, body.reportIds, body.sanctionId);
  // i18n-ignore: API reason code
  if (closed === "invalid_sanction") return reply({ ok: false, reason: "invalid" }, 400);
  return reply({ ok: true, closed }, 200);
}
