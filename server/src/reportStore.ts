// Player, message, joke and post-it reports in D1 (#74, #978), and the staff queue that reviews and closes them (#961). The schema is
// server/migrations/0010_reports.sql, 0021_report_outcomes.sql and 0023_text_reports.sql.
//
// Each report is stored as one row and grouped on read by `(room_id, target_account_id)`: a message report counts
// toward its sender's group. A repeat report from the same reporter on the same target is dropped silently and does
// not count toward the 10-per-day cap. Games with any open report are kept until all their reports are closed (#132).
//
// A list of report ids is bound as one JSON array and read with json_each: D1 takes at most 100 bound values.

import {
  MAX_REPORTS_PER_DAY,
  REPORT_DAY_WINDOW_MS,
  REPORT_GROUPS_PAGE,
  type ChannelId,
  type LinkableSanction,
  type PlayerId,
  type ReportContextMessage,
  type ReportOutcome,
  type ReportReason,
  type ReportSanctionLink,
  type ReportSort,
  type ReportStatus,
  type SanctionKind,
  type StaffReportDetail,
  type StaffReportEntry,
  type StaffReportGroup,
} from "@mush2/shared";
import type { SqlDatabase, SqlStatement } from "./accountStore.ts";
import { type AuditTicket, StaffStore } from "./staffStore.ts";

export interface NewPlayerReport {
  roomId: string;
  reporterAccountId: string;
  targetKind: "player";
  targetAccountId: string;
  targetSeat: PlayerId;
  reason: ReportReason;
  note: string | null;
  cycle: number | null;
}

export interface NewMessageReport {
  roomId: string;
  reporterAccountId: string;
  targetKind: "message";
  targetAccountId: string;
  targetSeat: PlayerId;
  messageId: number;
  channel: ChannelId;
  messageSeq: number;
  reason: ReportReason;
  note: string | null;
  cycle: number;
  context: ReportContextMessage[];
}

/** A joke or a post-it (#978), credited to whoever wrote it, with its text as it was. */
export interface NewTextReport {
  roomId: string;
  reporterAccountId: string;
  targetKind: "joke" | "post_it";
  targetAccountId: string;
  targetSeat: PlayerId;
  textId: string;
  text: string;
  writtenAt: number;
  reason: ReportReason;
  note: string | null;
  /** The cycle it was written in. */
  cycle: number;
}

export type NewReport = NewPlayerReport | NewMessageReport | NewTextReport;

export type SubmitStoreResult = { outcome: "created" } | { outcome: "duplicate" } | { outcome: "daily_limit" };

/** Where a page of the queue starts: after the group with this sort value, room and account. */
export interface ReportCursor {
  value: number;
  roomId: string;
  accountId: string;
}

interface ReportRow {
  id: number;
  room_id: string;
  reporter_account_id: string;
  target_kind: string;
  channel: ChannelId | null;
  reason: string;
  note: string | null;
  cycle: number | null;
  context_json: string | null;
  text: string | null;
  text_at: number | null;
  status: ReportStatus;
  created_at: number;
  outcome: ReportOutcome | null;
  closed_at: number | null;
  closed_by: string | null;
}

type ReportEntryRow = Omit<ReportRow, "channel" | "context_json" | "text" | "text_at">;

const reportEntry = (r: ReportEntryRow, sanctions: ReportSanctionLink[]): StaffReportEntry => ({
  id: r.id,
  roomId: r.room_id,
  reporterId: r.reporter_account_id,
  targetKind: r.target_kind,
  reason: r.reason,
  note: r.note,
  cycle: r.cycle,
  status: r.status,
  createdAt: r.created_at,
  outcome: r.outcome,
  closedAt: r.closed_at,
  closedBy: r.closed_by,
  sanctions,
});

/** Each sort's value for a group, and its direction. Ties go by room and account, in the same direction. */
const SORTS: Record<ReportSort, { value: string; direction: "ASC" | "DESC"; after: "<" | ">" }> = {
  newest: { value: "MAX(created_at)", direction: "DESC", after: "<" },
  oldest: { value: "MIN(created_at)", direction: "ASC", after: ">" },
  most: { value: "COUNT(*)", direction: "DESC", after: "<" },
};

const IDS_IN = "id IN (SELECT value FROM json_each(?))";

export class ReportStore {
  constructor(private readonly db: SqlDatabase) {}

  private async isDuplicate(report: NewReport): Promise<boolean> {
    if (report.targetKind === "player") {
      const row = await this.db
        .prepare(
          `SELECT 1 AS hit FROM reports
           WHERE room_id = ? AND reporter_account_id = ? AND target_kind = 'player' AND target_account_id = ?
           LIMIT 1`,
        )
        .bind(report.roomId, report.reporterAccountId, report.targetAccountId)
        .first<{ hit: number }>();
      return row !== null;
    }
    if (report.targetKind !== "message") {
      const row = await this.db
        .prepare(
          `SELECT 1 AS hit FROM reports
           WHERE room_id = ? AND reporter_account_id = ? AND target_kind = ? AND text_id = ?
           LIMIT 1`,
        )
        .bind(report.roomId, report.reporterAccountId, report.targetKind, report.textId)
        .first<{ hit: number }>();
      return row !== null;
    }
    const row = await this.db
      .prepare(
        `SELECT 1 AS hit FROM reports
         WHERE room_id = ? AND reporter_account_id = ? AND target_kind = 'message' AND message_id = ?
         LIMIT 1`,
      )
      .bind(report.roomId, report.reporterAccountId, report.messageId)
      .first<{ hit: number }>();
    return row !== null;
  }

  /** Whether the account has used up its reports for the day, as `submit` counts them. */
  async isAtDailyLimit(accountId: string, now: number): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_account_id = ? AND created_at > ?")
      .bind(accountId, now - REPORT_DAY_WINDOW_MS)
      .first<{ n: number }>();
    return (row?.n ?? 0) >= MAX_REPORTS_PER_DAY;
  }

  /**
   * Stores a report atomically with deduplication and the rolling 24-hour cap (`MAX_REPORTS_PER_DAY`).
   * A repeat report on the same target is dropped silently and does NOT count toward the daily cap.
   */
  async submit(report: NewReport, now: number): Promise<SubmitStoreResult> {
    if (await this.isDuplicate(report)) return { outcome: "duplicate" };

    const windowStart = now - REPORT_DAY_WINDOW_MS;
    const messageId = report.targetKind === "message" ? report.messageId : null;
    const channel = report.targetKind === "message" ? report.channel : null;
    const messageSeq = report.targetKind === "message" ? report.messageSeq : null;
    const contextJson = report.targetKind === "message" ? JSON.stringify(report.context) : null;
    const writing = report.targetKind === "joke" || report.targetKind === "post_it" ? report : null;

    const result = await this.db
      .prepare(
        `INSERT OR IGNORE INTO reports (
           room_id, reporter_account_id, target_kind, target_account_id, target_seat,
           message_id, channel, message_seq, reason, note, cycle, context_json, text_id, text, text_at, status, created_at
         )
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?
         WHERE (
           SELECT COUNT(*) FROM reports
           WHERE reporter_account_id = ? AND created_at > ?
         ) < ?`,
      )
      .bind(
        report.roomId,
        report.reporterAccountId,
        report.targetKind,
        report.targetAccountId,
        report.targetSeat,
        messageId,
        channel,
        messageSeq,
        report.reason,
        report.note,
        report.cycle,
        contextJson,
        writing?.textId ?? null,
        writing?.text ?? null,
        writing?.writtenAt ?? null,
        now,
        report.reporterAccountId,
        windowStart,
        MAX_REPORTS_PER_DAY,
      )
      .run();

    if (result.meta.changes > 0) return { outcome: "created" };
    // Zero rows inserted: either a concurrent duplicate hit the unique index, or the 24h cap was reached.
    if (await this.isDuplicate(report)) return { outcome: "duplicate" };
    return { outcome: "daily_limit" };
  }

  /** Every report against the account, newest first, for the staff dossier (#660). Staff only: names the reporter. */
  async againstAccount(accountId: string): Promise<StaffReportEntry[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id, room_id, reporter_account_id, target_kind, reason, note, cycle, status, created_at, outcome, closed_at, closed_by
         FROM reports WHERE target_account_id = ? ORDER BY created_at DESC, id DESC`,
      )
      .bind(accountId)
      .all<ReportEntryRow>();
    const links = await this.sanctionLinks(results.map((r) => r.id));
    return results.map((r) => reportEntry(r, links.get(r.id) ?? []));
  }

  /** The sanctions each of these reports led to, oldest first. */
  private async sanctionLinks(reportIds: readonly number[]): Promise<Map<number, ReportSanctionLink[]>> {
    const links = new Map<number, ReportSanctionLink[]>();
    if (reportIds.length === 0) return links;
    const { results } = await this.db
      .prepare(
        `SELECT l.report_id AS reportId, s.id AS sanctionId, s.kind, s.revoked_at AS revokedAt
         FROM report_sanctions l JOIN sanctions s ON s.id = l.sanction_id
         WHERE l.report_id IN (SELECT value FROM json_each(?)) ORDER BY s.id`,
      )
      .bind(JSON.stringify(reportIds))
      .all<{ reportId: number; sanctionId: number; kind: SanctionKind; revokedAt: number | null }>();
    for (const { reportId, sanctionId, kind, revokedAt } of results) {
      const link = { sanctionId, kind, revokedAt };
      const others = links.get(reportId);
      if (others) others.push(link);
      else links.set(reportId, [link]);
    }
    return links;
  }

  /** One page of the queue (audited as a read): the open or closed reports, grouped by game and reported account. */
  async listGroups(
    ticket: AuditTicket,
    show: ReportStatus,
    sort: ReportSort,
    cursor: ReportCursor | null,
  ): Promise<{ groups: StaffReportGroup[]; next: ReportCursor | null }> {
    const { value, direction, after } = SORTS[sort];
    const start = cursor ? `WHERE (value, roomId, accountId) ${after} (?, ?, ?)` : "";
    const startValues = cursor ? [cursor.value, cursor.roomId, cursor.accountId] : [];
    const { results } = await this.db
      .prepare(
        `SELECT g.*, EXISTS (SELECT 1 FROM games WHERE room_id = g.roomId) AS finished
         FROM (
           SELECT room_id AS roomId, target_account_id AS accountId, COUNT(*) AS count,
                  MIN(created_at) AS oldestAt, MAX(created_at) AS newestAt, ${value} AS value
           FROM reports WHERE status = ? AND target_account_id IS NOT NULL
           GROUP BY room_id, target_account_id
         ) g
         ${start}
         ORDER BY value ${direction}, roomId ${direction}, accountId ${direction} LIMIT ?`,
      )
      .bind(show, ...startValues, REPORT_GROUPS_PAGE + 1)
      .all<{ roomId: string; accountId: string; count: number; oldestAt: number; newestAt: number; value: number; finished: number }>();
    await new StaffStore(this.db).audit(ticket, { outcome: "listed", detail: `reports: ${show}` });
    const page = results.slice(0, REPORT_GROUPS_PAGE);
    const last = page.at(-1);
    const hasMore = results.length > page.length;
    const next = hasMore && last ? { value: last.value, roomId: last.roomId, accountId: last.accountId } : null;
    const groups = page.map((g) => ({
      roomId: g.roomId,
      accountId: g.accountId,
      count: g.count,
      oldestAt: g.oldestAt,
      newestAt: g.newestAt,
      finished: g.finished === 1,
    }));
    return { groups, next };
  }

  /** One group's open or closed reports, newest first, with the cited messages' stored context (audited as a read). */
  async readGroup(ticket: AuditTicket, roomId: string, accountId: string, show: ReportStatus): Promise<StaffReportDetail[]> {
    const { results } = await this.db
      .prepare("SELECT * FROM reports WHERE status = ? AND room_id = ? AND target_account_id = ? ORDER BY created_at DESC, id DESC")
      .bind(show, roomId, accountId)
      .all<ReportRow>();
    await new StaffStore(this.db).audit(ticket, { outcome: "listed", targetAccount: accountId, targetRoom: roomId, detail: `reports: ${show}` });
    const links = await this.sanctionLinks(results.map((r) => r.id));
    return results.map((r) => ({
      ...reportEntry(r, links.get(r.id) ?? []),
      channel: r.channel,
      context: r.context_json === null ? null : (JSON.parse(r.context_json) as ReportContextMessage[]),
      writing: r.text === null || r.text_at === null ? null : { text: r.text, at: r.text_at },
    }));
  }

  /** The account's sanctions that late reports can be linked to: those not lifted, newest first. */
  async linkableSanctions(accountId: string): Promise<LinkableSanction[]> {
    const { results } = await this.db
      .prepare("SELECT id AS sanctionId, kind, issued_at AS issuedAt FROM sanctions WHERE account_id = ? AND revoked_at IS NULL ORDER BY id DESC")
      .bind(accountId)
      .all<LinkableSanction>();
    return results;
  }

  /**
   * Closes those of the group's reports in `reportIds` that are still open, with the audit row, and answers how many:
   * as upheld and linked to `sanctionId`, or as dismissed when it is null. One closed already, or filed since, is left
   * as it is. Refused (and audited) when the sanction isn't one of `linkableSanctions`.
   */
  async closeReports(
    ticket: AuditTicket,
    roomId: string,
    accountId: string,
    reportIds: readonly number[],
    sanctionId: number | null,
  ): Promise<number | "invalid_sanction"> {
    const staff = new StaffStore(this.db);
    const outcome: ReportOutcome = sanctionId === null ? "dismissed" : "upheld";
    const where = `${IDS_IN} AND room_id = ? AND target_account_id = ? AND status = 'open'`;
    const values = [JSON.stringify(reportIds), roomId, accountId];
    const target = { targetAccount: accountId, targetRoom: roomId };
    if (sanctionId !== null) {
      const linkable = await this.linkableSanctions(accountId);
      if (!linkable.some((s) => s.sanctionId === sanctionId)) {
        await staff.audit(ticket, { outcome: "refused:invalid_sanction", ...target, detail: `sanction ${sanctionId}` });
        return "invalid_sanction";
      }
    }
    const { results } = await this.db.prepare(`SELECT id FROM reports WHERE ${where} ORDER BY id`).bind(...values).all<{ id: number }>();
    const closing = `reports ${results.map((r) => r.id).join(", ")}`;
    const detail = sanctionId === null ? closing : `${closing}; sanction ${sanctionId}`;
    const linkRows = this.db.prepare(`INSERT INTO report_sanctions (report_id, sanction_id) SELECT id, ? FROM reports WHERE ${where}`);
    const links = sanctionId === null ? [] : [linkRows.bind(sanctionId, ...values)];
    if (results.length === 0) {
      await staff.audit(ticket, { outcome: "refused:already_closed", ...target, detail: `reports ${reportIds.join(", ")}` });
      return 0;
    }
    // The update goes last: the audit row and the links test the same condition, so a close that lost a race is audited
    // as one and links nothing.
    const done = await this.db.batch([
      staff.auditRow(ticket, {
        outcome: `reports_${outcome}`,
        outcomeIf: { sql: `EXISTS (SELECT 1 FROM reports WHERE ${where})`, values, otherwise: "refused:already_closed" },
        ...target,
        detail,
      }),
      ...links,
      this.db
        .prepare(`UPDATE reports SET status = 'closed', outcome = ?, closed_at = ?, closed_by = ? WHERE ${where}`)
        .bind(outcome, ticket.at, ticket.actorId, ...values),
    ]);
    return done.at(-1)!.meta.changes;
  }

  /** Whether every one of these ids is a report against the account. */
  async areAgainst(accountId: string, reportIds: readonly number[]): Promise<boolean> {
    const row = await this.db
      .prepare(`SELECT COUNT(*) AS n FROM reports WHERE ${IDS_IN} AND target_account_id = ?`)
      .bind(JSON.stringify(reportIds), accountId)
      .first<{ n: number }>();
    return row?.n === new Set(reportIds).size;
  }

  /**
   * What a new sanction does to the reports it answers, for its batch (`SanctionStore.issueSanction`): links the open and
   * upheld ones to it, then closes the open ones as upheld. One dismissed meanwhile keeps its outcome and gets no link.
   * `sanctionIdQuery` reads the sanction's id inside the batch.
   */
  upholdStatements(ticket: AuditTicket, accountId: string, reportIds: readonly number[], sanctionIdQuery: string): SqlStatement[] {
    const ids = JSON.stringify(reportIds);
    return [
      this.db
        .prepare(
          `INSERT INTO report_sanctions (report_id, sanction_id)
           SELECT id, (${sanctionIdQuery}) FROM reports
           WHERE ${IDS_IN} AND target_account_id = ? AND (status = 'open' OR outcome = 'upheld')`,
        )
        .bind(ids, accountId),
      this.db
        .prepare(
          `UPDATE reports SET status = 'closed', outcome = 'upheld', closed_at = ?, closed_by = ?
           WHERE ${IDS_IN} AND target_account_id = ? AND status = 'open'`,
        )
        .bind(ticket.at, ticket.actorId, ids, accountId),
    ];
  }

  /** Whether a game has at least one open report (retention #74, #132: must not be deleted while true). */
  async hasOpenReports(roomId: string): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT 1 AS hit FROM reports WHERE room_id = ? AND status = 'open' LIMIT 1")
      .bind(roomId)
      .first<{ hit: number }>();
    return row !== null;
  }
}

export function reportStoreFor(env: Pick<Env, "DB">): ReportStore {
  return new ReportStore(env.DB as unknown as SqlDatabase);
}
