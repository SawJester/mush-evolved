// The staff reports queue (#961): GET /api/staff/reports, GET /api/staff/reports/group and POST
// /api/staff/reports/close. Staff only: nothing here goes in a PlayerView, a game socket, a public route, a sanction
// notice or /sanctions.
//
// Reports are grouped when read, by game and reported account; a message report counts toward its sender's group.

import type { ReportContextMessage } from "./playerReports.ts";
import type { SanctionKind } from "./sanctions.ts";
import type { ChannelId } from "./types.ts";

/** How a moderator judged a report when closing it. */
export const REPORT_OUTCOMES = ["upheld", "dismissed"] as const;
export type ReportOutcome = (typeof REPORT_OUTCOMES)[number];

export const REPORT_STATUSES = ["open", "closed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/** `newest` and `oldest` go by each group's newest or oldest report; `most` by how many it has. */
export const REPORT_SORTS = ["newest", "oldest", "most"] as const;
export type ReportSort = (typeof REPORT_SORTS)[number];

/** Groups in one page of the queue. */
export const REPORT_GROUPS_PAGE = 25;
/** Most reports one request closes or links to a sanction. */
export const MAX_REPORT_IDS = 500;
/** Longest valid queue cursor (`<sort value>:<room>:<account>`). */
export const MAX_REPORT_CURSOR_LENGTH = 160;

/** A sanction a report led to. `revokedAt` set: it was lifted since. */
export interface ReportSanctionLink {
  sanctionId: number;
  kind: SanctionKind;
  revokedAt: number | null;
}

/** A report (#74) as staff see it, without a message report's chat. */
export interface StaffReportEntry {
  id: number;
  roomId: string;
  reporterId: string;
  targetKind: string;
  reason: string;
  note: string | null;
  cycle: number | null;
  status: ReportStatus;
  createdAt: number;
  /** Null while open, like `closedAt` and `closedBy`. */
  outcome: ReportOutcome | null;
  closedAt: number | null;
  closedBy: string | null;
  sanctions: ReportSanctionLink[];
}

/** The text of a reported joke or post-it (#978), as it was, and when it was written. */
export interface ReportedWriting {
  text: string;
  at: number;
}

/** A report with what it cites. `channel` and `context` are null except on a message report. */
export interface StaffReportDetail extends StaffReportEntry {
  channel: ChannelId | null;
  /** The filtered text stored with the report, in order, with the reported message marked `cited`. */
  context: ReportContextMessage[] | null;
  /** Null except on a joke or post-it report. */
  writing: ReportedWriting | null;
}

/** One account's reports in one game, all open or all closed. */
export interface StaffReportGroup {
  roomId: string;
  accountId: string;
  count: number;
  oldestAt: number;
  newestAt: number;
  /** The game has finished, so its replay can be watched. */
  finished: boolean;
}

/**
 * `GET /api/staff/reports?show=open|closed&sort=newest|oldest|most&cursor=`. `next` is the next page's cursor, or null.
 * `names` maps the reported account IDs to their current names.
 */
export type StaffReportsResponse =
  | { ok: true; groups: StaffReportGroup[]; names: Record<string, string>; next: string | null }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "rate_limited" };

/**
 * `GET /api/staff/reports/group?room=&account=&show=open|closed`: every report in one group, newest first. Empty when
 * there is none (any more). `names` maps every account ID mentioned to its current name. `linkable` lists the
 * player's sanctions that aren't lifted, newest first (none for closed reports).
 */
export type StaffReportGroupResponse =
  | { ok: true; reports: StaffReportDetail[]; names: Record<string, string>; linkable: LinkableSanction[] }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "rate_limited" };

/** A sanction the reported player already has, which late reports about the same thing can be linked to. */
export interface LinkableSanction {
  sanctionId: number;
  kind: SanctionKind;
  issuedAt: number;
}

/**
 * `POST /api/staff/reports/close`: closes the listed reports of one group, the ones the moderator was shown. With a
 * `sanctionId`, a sanction of that player that isn't lifted, they close as upheld and link to it; with null, as
 * dismissed. So an upheld report always has a sanction behind it. A new sanction closes its own reports
 * (`StaffIssueSanctionRequest.reportIds`).
 */
export interface StaffCloseReportsRequest {
  roomId: string;
  accountId: string;
  reportIds: number[];
  sanctionId: number | null;
}

/** `closed`: how many were still open. The rest keep their first outcome, moderator and time. */
export type StaffCloseReportsResponse =
  | { ok: true; closed: number }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "rate_limited" };
