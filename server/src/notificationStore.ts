// Site notifications in D1 (#22). The schema is server/migrations/0011_notifications.sql; this file has the only SQL
// for it. A producer (sanctions, #76) batches `insertStatement` with its own writes, so a sanction and its notice are
// written together or not at all.

import { NOTIFICATIONS_PAGE, type NewNotification, type NotificationKind, readNotification, type SiteNotification } from "@mush2/shared";
import type { SqlDatabase, SqlGuard, SqlStatement, SqlValue } from "./accountStore.ts";

interface NotificationRow {
  id: number;
  kind: string;
  params: string;
  created_at: number;
  read_at: number | null;
}

export class NotificationStore {
  constructor(private readonly db: SqlDatabase) {}

  /**
   * The insert for one notice, unrun: batch it with the producer's own writes. `linkId` fills one numeric parameter
   * from a query run inside the batch, for an id an earlier statement in it just created (a sanction's, whose notice
   * must name it): `idQuery` is fixed SQL from the caller, never player input. `onlyIf` skips the insert when the
   * guard is false, so a notice goes out only if the write it reports actually happened.
   */
  insertStatement(
    accountId: string,
    notice: NewNotification,
    now: number,
    opts: { linkId?: { param: string; idQuery: string }; onlyIf?: SqlGuard } = {},
  ): SqlStatement {
    const { linkId, onlyIf } = opts;
    const json = JSON.stringify(notice.params);
    const params = linkId ? `json_set(?, ?, (${linkId.idQuery}))` : "?";
    const paramValues: SqlValue[] = linkId ? [json, `$.${linkId.param}`] : [json];
    const guard = onlyIf ? ` WHERE ${onlyIf.sql}` : "";
    return this.db
      .prepare(`INSERT INTO notifications (account_id, kind, params, created_at) SELECT ?, ?, ${params}, ?${guard}`)
      .bind(accountId, notice.kind, ...paramValues, now, ...(onlyIf?.values ?? []));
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
  async markRead(accountId: string, upTo: number, now: number, kind?: NotificationKind): Promise<number> {
    const ofKind = kind === undefined ? "" : " AND kind = ?";
    await this.db
      .prepare(`UPDATE notifications SET read_at = ? WHERE account_id = ? AND id <= ? AND read_at IS NULL${ofKind}`)
      .bind(now, accountId, upTo, ...(kind === undefined ? [] : [kind]))
      .run();
    return this.unreadCount(accountId);
  }

  /** The id of the account's newest unread notice of `kind`, or null. */
  async newestUnread(accountId: string, kind: NotificationKind): Promise<number | null> {
    const row = await this.db
      .prepare("SELECT MAX(id) AS id FROM notifications WHERE account_id = ? AND kind = ? AND read_at IS NULL")
      .bind(accountId, kind)
      .first<{ id: number | null }>();
    return row?.id ?? null;
  }
}

export function notificationStoreFor(env: Pick<Env, "DB">): NotificationStore {
  return new NotificationStore(env.DB as unknown as SqlDatabase);
}
