// Player and message reports in D1 (#74). The schema is server/migrations/0010_reports.sql.
//
// Each report is stored as one row and grouped on read by `(room_id, target_account_id)`: a message report counts
// toward its sender's group. A repeat report from the same reporter on the same target is dropped silently and does
// not count toward the 10-per-day cap. Games with any open report are kept until all their reports are closed (#132).

import {
  MAX_REPORTS_PER_DAY,
  REPORT_DAY_WINDOW_MS,
  type ChannelId,
  type PlayerId,
  type ReportContextMessage,
  type ReportReason,
  type StaffReportEntry,
} from "@mush2/shared";
import type { SqlDatabase } from "./accountStore.ts";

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

export type NewReport = NewPlayerReport | NewMessageReport;

export type SubmitStoreResult = { outcome: "created" } | { outcome: "duplicate" } | { outcome: "daily_limit" };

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

    const result = await this.db
      .prepare(
        `INSERT OR IGNORE INTO reports (
           room_id, reporter_account_id, target_kind, target_account_id, target_seat,
           message_id, channel, message_seq, reason, note, cycle, context_json, status, created_at
         )
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?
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
        `SELECT id, room_id, reporter_account_id, target_kind, reason, note, cycle, status, created_at, closed_at, closed_by
         FROM reports WHERE target_account_id = ? ORDER BY created_at DESC, id DESC`,
      )
      .bind(accountId)
      .all<{
        id: number;
        room_id: string;
        reporter_account_id: string;
        target_kind: string;
        reason: string;
        note: string | null;
        cycle: number | null;
        status: string;
        created_at: number;
        closed_at: number | null;
        closed_by: string | null;
      }>();
    return results.map((r) => ({
      id: r.id,
      roomId: r.room_id,
      reporterId: r.reporter_account_id,
      targetKind: r.target_kind,
      reason: r.reason,
      note: r.note,
      cycle: r.cycle,
      status: r.status,
      createdAt: r.created_at,
      closedAt: r.closed_at,
      closedBy: r.closed_by,
    }));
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
