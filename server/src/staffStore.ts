// Staff grants and the staff audit log in D1 (#352, #77). The schema is in server/migrations/0007_staff.sql and
// 0009_staff_audit_room.sql.
//
// Checking and logging are one step: every method here that reads or changes staff data takes an `AuditTicket`, which
// only `asStaff` (after the permission check) and `asOperator` (behind ADMIN_TOKEN) in staff.ts hand out, and writes
// its audit row itself, in the same batch as its own writes. So no command can act without the check, or without the
// row. Two exceptions: `roles` is the check itself, and `listAudit` reads the audit log without writing a row so
// viewing or paging the log never floods it.

import {
  DEFAULT_AUDIT_PAGE,
  hasPermission,
  isStaffRole,
  MAX_AUDIT_CURSOR_LENGTH,
  MAX_AUDIT_PAGE,
  ROLE_TABLE,
  STAFF_ROLES,
  type StaffAuditEntry,
  type StaffGrant,
  type StaffPermission,
  type StaffRole,
} from "@mush2/shared";
import type { SqlDatabase, SqlGuard, SqlStatement, SqlValue } from "./accountStore.ts";

declare const auditBrand: unique symbol;

/** Proof that a permission check passed (or that the operator is acting): who, under which permission, when. */
export interface AuditTicket {
  readonly [auditBrand]: true;
  /** Null: the operator. */
  readonly actorId: string | null;
  /** The permission checked, or `operator:<command>`. */
  readonly action: StaffPermission | `operator:${string}`;
  readonly at: number;
}

/** Made only by staff.ts. */
export function issueTicket(actorId: string | null, action: AuditTicket["action"], at: number): AuditTicket {
  return { actorId, action, at } as AuditTicket;
}

export interface AuditFacts {
  outcome: string;
  targetAccount?: string | null;
  targetRoom?: string | null;
  grantId?: number | null;
  detail?: string | null;
  /**
   * Fixed SQL (never player input) for an id an earlier statement in the same batch just created, appended to the
   * detail as ` #<id>`: a sanction's audit row names the sanction.
   */
  detailIdQuery?: string;
  /**
   * Records `outcome` only if the guard holds when the row is written (later in the same batch as the command's own
   * writes); otherwise `otherwise`. So a command that lost a race to another staff member is audited as refused.
   */
  outcomeIf?: SqlGuard & { otherwise: string };
}

/** A place in the audit log: the last entry of a page, as `<at>:<id>`. */
export interface AuditCursor {
  at: number;
  id: number;
}

export function encodeAuditCursor(cursor: AuditCursor): string {
  return `${cursor.at}:${cursor.id}`;
}

/** The cursor, or null if it isn't one. */
export function decodeAuditCursor(raw: string): AuditCursor | null {
  if (raw.length > MAX_AUDIT_CURSOR_LENGTH) return null;
  const match = /^(\d{1,15}):(\d{1,15})$/.exec(raw);
  if (!match) return null;
  const at = Number(match[1]);
  const id = Number(match[2]);
  return Number.isSafeInteger(at) && Number.isSafeInteger(id) && id > 0 ? { at, id } : null;
}

export interface AuditQuery {
  actor?: "operator" | { accountId: string };
  targetAccount?: string;
  targetRoom?: string;
  action?: string;
  /** Include read-only `listed` entries (default false). */
  includeListed?: boolean;
  before?: AuditCursor;
  limit?: number;
}

/** An active grant. */
export interface GrantRow {
  id: number;
  accountId: string;
  kind: string;
}

export type RevokeOutcome = "revoked" | "not_found" | "last_admin";

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** The roles whose holders have `permission`, for votes counted by who may cast them. */
const rolesWith = (permission: StaffPermission): StaffRole[] => STAFF_ROLES.filter((r) => ROLE_TABLE[r].permissions.includes(permission));

export class StaffStore {
  constructor(private db: SqlDatabase) {}

  /** The account's active staff roles. Read from D1 on every command, so a revocation takes effect at once. */
  async roles(accountId: string): Promise<StaffRole[]> {
    const { results } = await this.db
      .prepare(`SELECT kind FROM grants WHERE account_id = ? AND revoked_at IS NULL AND kind IN (${placeholders(STAFF_ROLES.length)})`)
      .bind(accountId, ...STAFF_ROLES)
      .all<{ kind: string }>();
    return results.map((r) => r.kind).filter(isStaffRole);
  }

  /** The active staff roles of each of these accounts, in one query. An account without any has an empty list. */
  async rolesOf(accountIds: readonly string[]): Promise<Map<string, StaffRole[]>> {
    const roles = new Map<string, StaffRole[]>(accountIds.map((id) => [id, []]));
    const { results } = await this.db
      .prepare(
        `SELECT account_id AS accountId, kind FROM grants
         WHERE account_id IN (SELECT value FROM json_each(?)) AND revoked_at IS NULL AND kind IN (${placeholders(STAFF_ROLES.length)})`,
      )
      .bind(JSON.stringify(accountIds), ...STAFF_ROLES)
      .all<{ accountId: string; kind: string }>();
    for (const { accountId, kind } of results) {
      if (isStaffRole(kind)) roles.get(accountId)?.push(kind);
    }
    return roles;
  }

  /** The audit row for a command, unrun: batch it with the command's own writes (sanctionStore.ts does). */
  auditRow(ticket: AuditTicket, facts: AuditFacts): SqlStatement {
    const detail = facts.detailIdQuery === undefined ? "?" : `COALESCE(?, '') || ' #' || (${facts.detailIdQuery})`;
    const guard = facts.outcomeIf;
    const outcome = guard ? `CASE WHEN ${guard.sql} THEN ? ELSE ? END` : "?";
    const outcomeValues: SqlValue[] = guard ? [...guard.values, facts.outcome, guard.otherwise] : [facts.outcome];
    return this.db
      .prepare(`INSERT INTO staff_audit (actor_id, action, target_account, target_room, grant_id, outcome, detail, at) VALUES (?, ?, ?, ?, ?, ${outcome}, ${detail}, ?)`)
      .bind(
        ticket.actorId,
        ticket.action,
        facts.targetAccount ?? null,
        facts.targetRoom ?? null,
        facts.grantId ?? null,
        ...outcomeValues,
        facts.detail ?? null,
        ticket.at,
      );
  }

  /** Records a command that changed nothing (refused after the check, or a read). */
  async audit(ticket: AuditTicket, facts: AuditFacts): Promise<void> {
    await this.auditRow(ticket, facts).run();
  }

  /**
   * Newest-first page of audit entries (#77), with stable `(at, id)` keyset pagination. Requires an `AuditTicket`
   * (proving `view_audit` or operator), and intentionally writes no audit row so viewing or paging never floods the log.
   */
  async listAudit(_ticket: AuditTicket, query: AuditQuery = {}): Promise<{ entries: StaffAuditEntry[]; next: AuditCursor | null }> {
    const limit = Math.max(1, Math.min(MAX_AUDIT_PAGE, Math.floor(query.limit ?? DEFAULT_AUDIT_PAGE)));
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (query.actor === "operator") {
      where.push("s.actor_id IS NULL");
    } else if (query.actor) {
      where.push("s.actor_id = ?");
      params.push(query.actor.accountId);
    }
    if (query.targetAccount !== undefined) {
      where.push("s.target_account = ?");
      params.push(query.targetAccount);
    }
    if (query.targetRoom !== undefined) {
      where.push("s.target_room = ?");
      params.push(query.targetRoom);
    }
    if (query.action !== undefined) {
      where.push("s.action = ?");
      params.push(query.action);
    }
    if (!query.includeListed) {
      where.push("s.outcome != 'listed'");
    }
    if (query.before) {
      where.push("(s.at, s.id) < (?, ?)");
      params.push(query.before.at, query.before.id);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const { results } = await this.db
      .prepare(
        `SELECT s.id, s.actor_id AS actorId, a.display_name AS actorName, s.action,
                s.target_account AS targetAccount, t.display_name AS targetAccountName,
                s.target_room AS targetRoom, s.grant_id AS grantId, s.outcome, s.detail, s.at
         FROM staff_audit s
         LEFT JOIN accounts a ON a.id = s.actor_id
         LEFT JOIN accounts t ON t.id = s.target_account
         ${whereSql}
         ORDER BY s.at DESC, s.id DESC
         LIMIT ?`,
      )
      .bind(...params, limit + 1)
      .all<StaffAuditEntry>();
    const entries = results.slice(0, limit);
    const last = entries.at(-1);
    return {
      entries,
      next: results.length > limit && last ? { at: last.at, id: last.id } : null,
    };
  }

  /** Every active staff grant, highest role first, with the names of those who voted to revoke it. */
  async list(ticket: AuditTicket): Promise<StaffGrant[]> {
    await this.audit(ticket, { outcome: "listed" });
    const { results } = await this.db
      .prepare(
        `SELECT g.id AS grantId, g.kind AS role, g.account_id AS accountId, a.display_name AS displayName, g.granted_at AS grantedAt,
                b.display_name AS grantedBy
         FROM grants g JOIN accounts a ON a.id = g.account_id LEFT JOIN accounts b ON b.id = g.granted_by
         WHERE g.revoked_at IS NULL AND g.kind IN (${placeholders(STAFF_ROLES.length)})
         ORDER BY g.granted_at, g.id`,
      )
      .bind(...STAFF_ROLES)
      .all<Omit<StaffGrant, "revokeVotes">>();
    const { results: votes } = await this.db
      .prepare(
        `SELECT v.grant_id AS grantId, v.voter_id AS voterId, a.display_name AS name FROM revoke_votes v
         JOIN grants g ON g.id = v.grant_id JOIN accounts a ON a.id = v.voter_id
         WHERE g.revoked_at IS NULL ORDER BY v.at`,
      )
      .all<{ grantId: number; voterId: string; name: string }>();
    const active = results.filter((g) => isStaffRole(g.role));
    const rolesByAccount = new Map<string, StaffRole[]>();
    for (const g of active) {
      const list = rolesByAccount.get(g.accountId);
      if (list) list.push(g.role);
      else rolesByAccount.set(g.accountId, [g.role]);
    }
    return active
      .map((g) => {
        const permission = ROLE_TABLE[g.role].revokedWith.permission;
        const revokeVotes = votes
          .filter((v) => v.grantId === g.grantId && v.voterId !== g.accountId && hasPermission(rolesByAccount.get(v.voterId) ?? [], permission))
          .map((v) => v.name);
        return { ...g, revokeVotes };
      })
      .sort((a, b) => ROLE_TABLE[b.role].rank - ROLE_TABLE[a.role].rank);
  }

  /** The active grant with this ID, if any. */
  findGrant(grantId: number): Promise<GrantRow | null> {
    return this.db
      .prepare("SELECT id, account_id AS accountId, kind FROM grants WHERE id = ? AND revoked_at IS NULL")
      .bind(grantId)
      .first<GrantRow>();
  }

  /** The account's active grant of this kind, if any. */
  findActive(accountId: string, kind: string): Promise<GrantRow | null> {
    return this.db
      .prepare("SELECT id, account_id AS accountId, kind FROM grants WHERE account_id = ? AND kind = ? AND revoked_at IS NULL")
      .bind(accountId, kind)
      .first<GrantRow>();
  }

  /** Grants `kind` to the account, with its audit row. `already_granted`: it holds an active one (also audited). */
  async grant(ticket: AuditTicket, accountId: string, kind: string, reason: string | null): Promise<"granted" | "already_granted"> {
    try {
      await this.db.batch([
        this.db
          .prepare("INSERT INTO grants (account_id, kind, granted_by, granted_at, grant_reason) VALUES (?, ?, ?, ?, ?)")
          .bind(accountId, kind, ticket.actorId, ticket.at, reason),
        this.auditRow(ticket, { outcome: "granted", targetAccount: accountId, detail: reason === null ? kind : `${kind}: ${reason}` }),
      ]);
    } catch (e) {
      if (!String(e instanceof Error ? `${e.message} ${String(e.cause ?? "")}` : e).includes("UNIQUE constraint failed")) throw e;
      await this.audit(ticket, { outcome: "already_granted", targetAccount: accountId, detail: kind });
      return "already_granted";
    }
    return "granted";
  }

  /**
   * Ends the grant, with its audit row, unless it is no longer active or it is the last active admin grant. Every
   * outcome is audited.
   */
  async revoke(ticket: AuditTicket, grantId: number, reason: string): Promise<RevokeOutcome> {
    // The audit insert and the update test the same condition against the same state, so they happen or skip together.
    const allowed = `id = ? AND revoked_at IS NULL
      AND (kind != 'admin' OR (SELECT COUNT(*) FROM grants WHERE kind = 'admin' AND revoked_at IS NULL) > 1)`;
    const [audited] = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO staff_audit (actor_id, action, target_account, grant_id, outcome, detail, at)
           SELECT ?, ?, account_id, id, 'revoked', kind || ': ' || ?, ? FROM grants WHERE ${allowed}`,
        )
        .bind(ticket.actorId, ticket.action, reason, ticket.at, grantId),
      this.db
        .prepare(`UPDATE grants SET revoked_by = ?, revoked_at = ?, revoke_reason = ? WHERE ${allowed}`)
        .bind(ticket.actorId, ticket.at, reason, grantId),
    ]);
    if (audited?.meta.changes === 1) return "revoked";
    const grant = await this.findGrant(grantId);
    const outcome = grant ? "last_admin" : "not_found";
    await this.audit(ticket, { outcome, targetAccount: grant?.accountId ?? null, grantId, detail: reason });
    return outcome;
  }

  /**
   * Records the ticket's actor's vote to revoke the grant, with its audit row, and returns how many holders of the
   * revoking permission have voted (votes from accounts that have since lost it don't count). `already_voted` is audited.
   */
  async vote(ticket: AuditTicket, grant: GrantRow, reason: string): Promise<number | "already_voted"> {
    if (ticket.actorId === null) throw new Error("the operator revokes without a vote");
    try {
      await this.db.batch([
        this.db.prepare("INSERT INTO revoke_votes (grant_id, voter_id, reason, at) VALUES (?, ?, ?, ?)").bind(grant.id, ticket.actorId, reason, ticket.at),
        this.auditRow(ticket, { outcome: "voted", targetAccount: grant.accountId, grantId: grant.id, detail: `${grant.kind}: ${reason}` }),
      ]);
    } catch (e) {
      if (!String(e instanceof Error ? `${e.message} ${String(e.cause ?? "")}` : e).includes("UNIQUE constraint failed")) throw e;
      await this.audit(ticket, { outcome: "already_voted", targetAccount: grant.accountId, grantId: grant.id });
      return "already_voted";
    }
    const voters = rolesWith(ticket.action as StaffPermission);
    const row = await this.db
      .prepare(
        `SELECT COUNT(DISTINCT v.voter_id) AS n FROM revoke_votes v
         JOIN grants g ON g.account_id = v.voter_id AND g.revoked_at IS NULL AND g.kind IN (${placeholders(voters.length)})
         WHERE v.grant_id = ? AND v.voter_id != ?`,
      )
      .bind(...voters, grant.id, grant.accountId)
      .first<{ n: number }>();
    return row?.n ?? 0;
  }
}

/** The store over the Worker's D1 binding. */
export function staffStoreFor(env: { DB: D1Database }): StaffStore {
  return new StaffStore(env.DB);
}
