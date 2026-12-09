// Site notifications in D1 (#22). The schema is server/migrations/0011_notifications.sql; this file has the only SQL
// for it. A producer (sanctions, #76) batches `insertStatement` with its own writes, so a sanction and its notice are
// written together or not at all.

import { NOTIFICATIONS_PAGE, type NewNotification, readNotification, type SiteNotification } from "@mush2/shared";
import type { SqlDatabase, SqlStatement } from "./accountStore.ts";

interface NotificationRow {
  id: number;
  kind: string;
  params: string;
  created_at: number;
  read_at: number | null;
}

export class NotificationStore {
  constructor(private readonly db: SqlDatabase) {}

  /** The insert for one notice, unrun: batch it with the producer's own writes. */
  insertStatement(accountId: string, notice: NewNotification, now: number): SqlStatement {
    return this.db
      .prepare("INSERT INTO notifications (account_id, kind, params, created_at) VALUES (?, ?, ?, ?)")
      .bind(accountId, notice.kind, JSON.stringify(notice.params), now);
  }

  /** Writes one notice on its own. */
  async notify(accountId: string, notice: NewNotification, now: number): Promise<void> {
    await this.insertStatement(accountId, notice, now).run();
  }

  /** The account's newest notices first, at most `limit`. */
  async list(accountId: string, limit = NOTIFICATIONS_PAGE): Promise<SiteNotification[]> {
    const { results } = await this.db
      .prepare("SELECT id, kind, params, created_at, read_at FROM notifications WHERE account_id = ? ORDER BY id DESC LIMIT ?")
      .bind(accountId, limit)
      .all<NotificationRow>();
    return results.map((row) => ({ ...readNotification(row.kind, row.params), id: row.id, createdAt: row.created_at, read: row.read_at !== null }));
  }

  async unreadCount(accountId: string): Promise<number> {
    const row = await this.db
      .prepare("SELECT COUNT(*) AS n FROM notifications WHERE account_id = ? AND read_at IS NULL")
      .bind(accountId)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }

  /**
   * Marks the account's unread notices with `id <= upTo` read, and answers how many stay unread. A notice that
   * arrived after the client fetched its list has a higher id, so it stays unread.
   */
  async markRead(accountId: string, upTo: number, now: number): Promise<number> {
    await this.db
      .prepare("UPDATE notifications SET read_at = ? WHERE account_id = ? AND id <= ? AND read_at IS NULL")
      .bind(now, accountId, upTo)
      .run();
    return this.unreadCount(accountId);
  }
}

export function notificationStoreFor(env: Pick<Env, "DB">): NotificationStore {
  return new NotificationStore(env.DB as unknown as SqlDatabase);
}
