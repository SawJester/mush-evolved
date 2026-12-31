// Sanctions, appeals and disqualifications in D1 (#658; docs/plans/sanctions.md). The schema is
// server/migrations/0012_sanctions.sql; this file has the only SQL for it. What the records mean (standing,
// forgiveness, the next step) is pure code in shared/src/sanctions.ts.
//
// Every staff command takes an `AuditTicket` (staff.ts) and writes its staff_audit row in the same `batch()` as its own
// writes and the player's notice (#22), so a sanction, its notice and its audit row land together or not at all.
//
// Moderator anonymity: `forPlayer`, `appealsForPlayer` and the notices never carry issued_by, revoked_by, resolved_by or
// the staff note.
//
// The rank check (staff act only on accounts of a lower rank) is the staff routes' (staffSanctionRoutes.ts, #660), which
// know both accounts' roles. Acting on a live room (kick, rename) is a GameRoom RPC after the batch
// (sanctionEnforcement.ts, #659).

import {
  type AccountStanding,
  accountStanding,
  APPEAL_COOLDOWN_MS,
  APPEALS_PAGE,
  BAN_KINDS,
  checkDisplayName,
  computeStanding,
  FORGIVENESS_PERIOD_MS,
  inactivityGames,
  isConductRule,
  isForgiven,
  isSanctionKind,
  type NewNotification,
  pickRandomDisplayName,
  type PlayerAppeal,
  type PlayerDisqualification,
  type PlayerDossier,
  type PlayerSanction,
  type DisqualificationSanction,
  type SanctionFacts,
  type SanctionKind,
  type Standing,
  type StaffAppeal,
  type StaffAppealEntry,
  type StaffDisqualification,
  type StaffSanction,
  suggestNextSanction,
  WARNING_KINDS,
} from "@mush2/shared";
import { nameKey, type SqlDatabase, type SqlGuard, type SqlStatement } from "./accountStore.ts";
import { GameStore } from "./gameStore.ts";
import { NotificationStore } from "./notificationStore.ts";
import { ReportStore } from "./reportStore.ts";
import { type AuditFacts, type AuditTicket, StaffStore } from "./staffStore.ts";

export interface IssueSanctionInput {
  accountId: string;
  kind: SanctionKind;
  ruleCode: string;
  /** Shown to the player. */
  reason?: string | null;
  /** Staff-only. */
  staffNote?: string | null;
  /** The game the violation happened in. */
  roomId?: string | null;
  /** The game the player is kicked from: a kick, or a ban that also kicks. */
  kickedRoomId?: string | null;
  /** Bans only: how long; null is permanent. */
  durationMs?: number | null;
  /** Reports against the account that this sanction answers (#961): closed as upheld if open, and linked to it. */
  reportIds?: readonly number[];
}

export type IssueResult =
  | { ok: true; sanction: StaffSanction }
  | { ok: false; reason: IssueRefusal };

export type IssueRefusal = "self_sanction" | "no_account" | "invalid_rule" | "invalid_sanction" | "name_unavailable";

export type RevokeResult = "revoked" | "not_found" | "already_revoked";

export type AppealResult = { ok: true; appealId: number } | { ok: false; reason: "not_found" | "already_revoked" | "already_open" | "appeal_cooldown" };

export type ResolveResult = "accepted" | "rejected" | "not_found" | "not_open" | "not_independent";

export interface DisqualifyInput {
  roomId: string;
  /** The players to disqualify; null is the whole game. */
  players: readonly { seat: string; accountId: string }[] | null;
  sanctionId?: number | null;
  ruleCode?: string | null;
  /** Shown to a disqualified player; staff-only for a whole game. */
  reason?: string | null;
}

export type DisqualifyResult = { ok: true; ids: number[] } | { ok: false; reason: "already_disqualified" | "invalid_disqualification" };

/** `retired_ship`: a ship staff retired had no real ending, so its game stays disqualified. */
export type ReverseResult = "reversed" | "not_found" | "already_reversed" | "retired_ship";

/** An appeal in the staff queue, before the routes add who may resolve it. */
export type QueuedAppeal = Omit<StaffAppealEntry, "blocked">;

interface SanctionRow {
  id: number;
  account_id: string | null;
  kind: SanctionKind;
  rule_code: string;
  reason: string | null;
  staff_note: string | null;
  room_id: string | null;
  kicked_room_id: string | null;
  reset_name: string | null;
  issued_by: string | null;
  issued_at: number;
  expires_at: number | null;
  acknowledged_at: number | null;
  revoked_at: number | null;
  revoked_by: string | null;
  revoke_reason: string | null;
  revoked_via_appeal_id: number | null;
}

interface AppealRow {
  id: number;
  sanction_id: number;
  account_id: string | null;
  message: string;
  status: StaffAppeal["status"];
  created_at: number;
  resolved_by: string | null;
  resolved_at: number | null;
  resolution_note: string | null;
}

interface DisqualificationRow {
  id: number;
  room_id: string;
  seat: string | null;
  account_id: string | null;
  sanction_id: number | null;
  rule_code: string | null;
  reason: string | null;
  issued_by: string | null;
  issued_at: number;
  reversed_at: number | null;
  reversed_by: string | null;
  reverse_reason: string | null;
}

const facts = (r: SanctionRow): SanctionFacts => ({
  id: r.id,
  kind: r.kind,
  issuedAt: r.issued_at,
  expiresAt: r.expires_at,
  acknowledgedAt: r.acknowledged_at,
  revokedAt: r.revoked_at,
  roomId: r.room_id,
});

/** The player's own projection: built field by field, so nothing staff-only can ride along. */
const playerSanction = (r: SanctionRow): PlayerSanction => ({
  id: r.id,
  kind: r.kind,
  ruleCode: r.rule_code,
  reason: r.reason,
  issuedAt: r.issued_at,
  expiresAt: r.expires_at,
  acknowledgedAt: r.acknowledged_at,
  revokedAt: r.revoked_at,
  resetName: r.reset_name,
  kicked: r.kicked_room_id !== null,
});

const staffSanction = (r: SanctionRow, now: number, period: number): StaffSanction => ({
  ...playerSanction(r),
  accountId: r.account_id,
  staffNote: r.staff_note,
  roomId: r.room_id,
  kickedRoomId: r.kicked_room_id,
  issuedBy: r.issued_by,
  revokedBy: r.revoked_by,
  revokeReason: r.revoke_reason,
  revokedViaAppealId: r.revoked_via_appeal_id,
  forgiven: isForgiven(facts(r), now, period),
});

const staffAppeal = (r: AppealRow): StaffAppeal => ({
  id: r.id,
  sanctionId: r.sanction_id,
  accountId: r.account_id,
  message: r.message,
  status: r.status,
  createdAt: r.created_at,
  resolvedBy: r.resolved_by,
  resolvedAt: r.resolved_at,
  resolutionNote: r.resolution_note,
});

/** The player's own projection. A `closed` appeal's note is the staff-only reason its sanction was lifted for. */
const playerAppeal = (r: AppealRow): PlayerAppeal => ({
  id: r.id,
  sanctionId: r.sanction_id,
  message: r.message,
  status: r.status,
  createdAt: r.created_at,
  resolvedAt: r.resolved_at,
  resolutionNote: r.status === "closed" ? null : r.resolution_note,
});

const staffDisqualification = (r: DisqualificationRow): StaffDisqualification => ({
  id: r.id,
  roomId: r.room_id,
  seat: r.seat,
  accountId: r.account_id,
  sanctionId: r.sanction_id,
  ruleCode: r.rule_code,
  reason: r.reason,
  issuedBy: r.issued_by,
  issuedAt: r.issued_at,
  reversedAt: r.reversed_at,
  reversedBy: r.reversed_by,
  reverseReason: r.reverse_reason,
});

/** The player's own projection, built field by field as `playerSanction` is. */
const playerDisqualification = (r: DisqualificationRow & { real_ending: number }): PlayerDisqualification => ({
  roomId: r.room_id,
  gamePublic: r.real_ending === 1,
  ruleCode: r.rule_code,
  reason: r.reason,
  issuedAt: r.issued_at,
  reversedAt: r.reversed_at,
});

/**
 * The sanctions that can still decide standing (`computeStanding`): unrevoked bans, expired or not (the expiry is checked
 * in code), and unrevoked warnings not yet acknowledged. Term for term the WHERE clause of the `sanctions_in_force`
 * partial index (migration 0013), so SQLite uses it; a test checks the query plan.
 */
export const IN_FORCE = `revoked_at IS NULL AND (kind IN ('game_ban', 'site_ban') OR (kind IN ('warning', 'inactivity_warning') AND acknowledged_at IS NULL))`;

/** The standing from `IN_FORCE` rows (or any superset of them), as `accountStanding` answers it. */
export function standingOfRows(rows: readonly unknown[], now: number): AccountStanding {
  return accountStanding((rows as SanctionRow[]).map(playerSanction), now);
}

/** Which unique index an insert violated: a name, or another. */
function uniqueViolation(e: unknown): "name" | "other" | null {
  const message = e instanceof Error ? `${e.message} ${String(e.cause ?? "")}` : String(e);
  if (!message.includes("UNIQUE constraint failed")) return null;
  if (message.includes("accounts.name_key")) return "name";
  return "other";
}

/**
 * The newest sanction's id, read inside the batch that just inserted it (an INTEGER PRIMARY KEY takes the highest id
 * plus one, and the batch's transaction keeps other writes out).
 */
const LATEST_SANCTION = "SELECT MAX(id) FROM sanctions";

/** The newest disqualification's id, as `LATEST_SANCTION`. */
const LATEST_DISQUALIFICATION = "SELECT MAX(id) FROM disqualifications";

/**
 * Whether a disqualification's game reached a real ending. A ship staff retired didn't; one retired unread, or whose row
 * isn't written yet, has no `games` row and counts the same (staff disqualify only games that have one).
 */
const REAL_ENDING = "EXISTS (SELECT 1 FROM games WHERE games.room_id = disqualifications.room_id AND games.ending != 'retired')";

/** What can be reversed: any player's disqualification, but a whole game's only with a real ending (owner, 2026-12-30). */
const REVERSIBLE = `(seat IS NOT NULL OR ${REAL_ENDING})`;

/** Tries before a name reset gives up finding a free name. */
const MAX_TRIES = 10;

export class SanctionStore {
  private readonly notifications: NotificationStore;
  private readonly staff: StaffStore;
  private readonly reports: ReportStore;
  private readonly games: GameStore;

  constructor(
    private readonly db: SqlDatabase,
    /** The forgiveness period, from config (default 4 years). */
    private readonly forgivenessMs = FORGIVENESS_PERIOD_MS,
    /** [0, 1); picks name-reset names. */
    private readonly random: () => number = Math.random,
  ) {
    this.notifications = new NotificationStore(db);
    this.staff = new StaffStore(db);
    this.reports = new ReportStore(db);
    this.games = new GameStore(db);
  }

  private audit(ticket: AuditTicket, f: AuditFacts): SqlStatement {
    return this.staff.auditRow(ticket, f);
  }

  private async sanctionRow(id: number): Promise<SanctionRow | null> {
    return this.db.prepare("SELECT * FROM sanctions WHERE id = ?").bind(id).first<SanctionRow>();
  }

  private async rows(accountId: string): Promise<SanctionRow[]> {
    const { results } = await this.db.prepare("SELECT * FROM sanctions WHERE account_id = ? ORDER BY issued_at, id").bind(accountId).all<SanctionRow>();
    return results;
  }

  /**
   * Issues a sanction with its notice and audit row in one batch. A name reset also renames the account to a random
   * free name, logs it in the name history and clears the rename lock (owner, 2026-12-08), in the same batch.
   * The reports it answers are closed and linked in that batch too, so a refused sanction closes none.
   * Refused (and audited): sanctioning yourself, an unknown kind or rule, a duration on a non-ban, a kicked room on a
   * warning, or a report that isn't against the account.
   */
  async issueSanction(ticket: AuditTicket, input: IssueSanctionInput): Promise<IssueResult> {
    const { accountId, kind } = input;
    const isBan = BAN_KINDS.includes(kind);
    const refuse = async (reason: IssueRefusal): Promise<IssueResult> => {
      await this.audit(ticket, { outcome: `refused:${reason}`, targetAccount: accountId, detail: kind }).run();
      return { ok: false, reason };
    };
    if (ticket.actorId === accountId) return refuse("self_sanction");
    if (!isSanctionKind(kind)) return refuse("invalid_sanction");
    if (!isConductRule(input.ruleCode)) return refuse("invalid_rule");
    const duration = input.durationMs ?? null;
    if (!isBan && duration !== null) return refuse("invalid_sanction");
    if (duration !== null && !(Number.isSafeInteger(duration) && duration > 0)) return refuse("invalid_sanction");
    const kickedRoomId = input.kickedRoomId ?? null;
    if (kickedRoomId !== null && kind !== "kick" && !isBan) return refuse("invalid_sanction");
    if (kind === "kick" && kickedRoomId === null) return refuse("invalid_sanction");
    const account = await this.db.prepare("SELECT 1 AS found FROM accounts WHERE id = ?").bind(accountId).first<{ found: number }>();
    if (!account) return refuse("no_account");
    const reportIds = input.reportIds ?? [];
    if (reportIds.length > 0 && !(await this.reports.areAgainst(accountId, reportIds))) return refuse("invalid_sanction");
    const answers = reportIds.length > 0 ? `; reports ${reportIds.join(", ")}` : "";

    const now = ticket.at;
    const expiresAt = isBan && duration !== null ? now + duration : null;
    const roomId = input.roomId ?? null;
    // Only a name reset can collide (on a name someone already has), so only it ever tries again.
    for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
      let resetName: string | null = null;
      if (kind === "name_reset") {
        const checked = checkDisplayName(pickRandomDisplayName(this.random));
        if (!checked.ok) continue;
        resetName = checked.name;
      }
      // The sanction's id is made by its insert. The notice and the audit row, later in the same batch, read it back
      // with LATEST_SANCTION: a batch is one transaction, so nothing else writes in between and there is nothing to
      // race for. `sanctionId: 0` is replaced there.
      const notice: NewNotification = {
        kind: "sanction",
        params: { sanctionId: 0, sanctionKind: kind, ruleCode: input.ruleCode, reason: input.reason ?? null, expiresAt, resetName, kicked: kickedRoomId !== null },
      };
      const statements = [
        this.db
          .prepare(
            `INSERT INTO sanctions (account_id, kind, rule_code, reason, staff_note, room_id, kicked_room_id, reset_name, issued_by, issued_at, expires_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(accountId, kind, input.ruleCode, input.reason ?? null, input.staffNote ?? null, roomId, kickedRoomId, resetName, ticket.actorId, now, expiresAt),
        this.notifications.insertStatement(accountId, notice, now, { linkId: { param: "sanctionId", idQuery: LATEST_SANCTION } }),
        this.audit(ticket, {
          outcome: "sanction_issued",
          targetAccount: accountId,
          targetRoom: kickedRoomId ?? roomId,
          detail: `${kind} (${input.ruleCode})${answers}`,
          detailIdQuery: LATEST_SANCTION,
        }),
      ];
      if (resetName !== null) {
        statements.push(
          this.db
            .prepare("INSERT INTO name_history (account_id, old_name, old_key, new_name, at) SELECT id, display_name, name_key, ?, ? FROM accounts WHERE id = ?")
            .bind(resetName, now, accountId),
          this.db.prepare("UPDATE accounts SET display_name = ?, name_key = ?, renamed_at = NULL WHERE id = ?").bind(resetName, nameKey(resetName), accountId),
        );
      }
      if (reportIds.length > 0) statements.push(...this.reports.upholdStatements(ticket, accountId, reportIds, LATEST_SANCTION));
      let id: number;
      try {
        id = (await this.db.batch(statements))[0]!.meta.last_row_id;
      } catch (e) {
        if (uniqueViolation(e) === "name") continue;
        throw e;
      }
      return { ok: true, sanction: staffSanction((await this.sanctionRow(id))!, now, this.forgivenessMs) };
    }
    return refuse("name_unavailable");
  }

  /**
   * Lifts a sanction, with the player's notice and the audit row. It stays in the history, revoked, and no longer
   * counts. Any open appeal of it is closed (`closed`) in the same batch. If another revoke or an accepted appeal
   * lands first, this one changes nothing, sends no notice and is audited as refused.
   */
  async revokeSanction(ticket: AuditTicket, sanctionId: number, reason: string | null): Promise<RevokeResult> {
    const row = await this.sanctionRow(sanctionId);
    const outcome: RevokeResult = !row ? "not_found" : row.revoked_at !== null ? "already_revoked" : "revoked";
    if (!row || outcome !== "revoked") {
      await this.audit(ticket, { outcome: `refused:${outcome}`, targetAccount: row?.account_id ?? null, detail: String(sanctionId) }).run();
      return outcome;
    }
    const { at, actorId } = ticket;
    // True only if the first statement below is the one that revoked it.
    const won: SqlGuard = {
      sql: "EXISTS (SELECT 1 FROM sanctions WHERE id = ? AND revoked_at = ? AND revoked_by IS ? AND revoked_via_appeal_id IS NULL)",
      values: [sanctionId, at, actorId],
    };
    const statements = [
      this.db
        .prepare("UPDATE sanctions SET revoked_at = ?, revoked_by = ?, revoke_reason = ? WHERE id = ? AND revoked_at IS NULL")
        .bind(at, actorId, reason, sanctionId),
      this.db
        .prepare(`UPDATE sanction_appeals SET status = 'closed', resolved_by = ?, resolved_at = ?, resolution_note = ? WHERE sanction_id = ? AND status = 'open' AND ${won.sql}`)
        .bind(actorId, at, reason, sanctionId, ...won.values),
      this.audit(ticket, {
        outcome: "sanction_revoked",
        outcomeIf: { ...won, otherwise: "refused:already_revoked" },
        targetAccount: row.account_id,
        detail: reason === null ? String(sanctionId) : `${sanctionId}: ${reason}`,
      }),
    ];
    if (row.account_id !== null) {
      statements.push(
        this.notifications.insertStatement(row.account_id, { kind: "sanction_revoked", params: { sanctionId, sanctionKind: row.kind, viaAppeal: false } }, at, { onlyIf: won }),
      );
    }
    const [revoked] = await this.db.batch(statements);
    return revoked!.meta.changes === 1 ? "revoked" : "already_revoked";
  }

  /** One sanction as staff see it, for the staff routes' checks (#660). Reading it writes no audit row. */
  async staffSanction(id: number, now: number): Promise<StaffSanction | null> {
    const row = await this.sanctionRow(id);
    return row && staffSanction(row, now, this.forgivenessMs);
  }

  /** The player acknowledges one of their own warnings. False if it isn't theirs, isn't a warning, or is already acknowledged or revoked. */
  async acknowledgeWarning(accountId: string, sanctionId: number, now: number): Promise<boolean> {
    const kinds = WARNING_KINDS.map(() => "?").join(", ");
    const { meta } = await this.db
      .prepare(
        `UPDATE sanctions SET acknowledged_at = ?
         WHERE id = ? AND account_id = ? AND kind IN (${kinds}) AND acknowledged_at IS NULL AND revoked_at IS NULL`,
      )
      .bind(now, sanctionId, accountId, ...WARNING_KINDS)
      .run();
    return meta.changes === 1;
  }

  /** What the account may do now (shared/src/sanctions.ts `computeStanding`). */
  async standing(accountId: string, now: number): Promise<Standing> {
    return computeStanding((await this.rows(accountId)).map(facts), now);
  }

  /** The account's own sanctions, newest first, as the player sees them. */
  async forPlayer(accountId: string): Promise<PlayerSanction[]> {
    return (await this.rows(accountId)).reverse().map(playerSanction);
  }

  /**
   * The account's standing as its player sees it (`GET /api/me`, the site-ban guard and the GameRoom, #659). Reads only
   * the sanctions in force (`IN_FORCE`), so an account with none reads no rows.
   */
  async accountStanding(accountId: string, now: number): Promise<AccountStanding> {
    const { results } = await this.db.prepare(`SELECT * FROM sanctions WHERE account_id = ? AND ${IN_FORCE}`).bind(accountId).all<SanctionRow>();
    return standingOfRows(results, now);
  }

  /**
   * The sanctions in force for the account a live session belongs to, as one statement, so the Matchmaker can read the
   * session's account and its standing in one `batch` (one D1 round trip). Read with `standingOfRows`.
   */
  inForceBySessionStatement(sessionKey: string, now: number): SqlStatement {
    return this.db
      .prepare(`SELECT * FROM sanctions WHERE account_id = (SELECT account_id FROM sessions WHERE id_hash = ? AND expires_at > ?) AND ${IN_FORCE}`)
      .bind(sessionKey, now);
  }

  /** The account's own appeals, newest first, as the player sees them: never who resolved them. */
  async appealsForPlayer(accountId: string): Promise<PlayerAppeal[]> {
    const { results } = await this.db.prepare("SELECT * FROM sanction_appeals WHERE account_id = ? ORDER BY created_at DESC, id DESC").bind(accountId).all<AppealRow>();
    return results.map(playerAppeal);
  }

  /** Everything staff see about an account's record (audited as a read). */
  async playerDossier(ticket: AuditTicket, accountId: string): Promise<PlayerDossier> {
    const now = ticket.at;
    const rows = await this.rows(accountId);
    const { results: appeals } = await this.db.prepare("SELECT * FROM sanction_appeals WHERE account_id = ? ORDER BY created_at, id").bind(accountId).all<AppealRow>();
    const { results: dqs } = await this.db.prepare("SELECT * FROM disqualifications WHERE account_id = ? ORDER BY issued_at, id").bind(accountId).all<DisqualificationRow>();
    await this.audit(ticket, { outcome: "listed", targetAccount: accountId, detail: "dossier" }).run();
    const all = rows.map(facts);
    return {
      sanctions: rows.map((r) => staffSanction(r, now, this.forgivenessMs)),
      appeals: appeals.map(staffAppeal),
      disqualifications: dqs.map(staffDisqualification),
      standing: computeStanding(all, now),
      suggestion: suggestNextSanction(all, now, this.forgivenessMs),
      inactivityGames: inactivityGames(all, now, this.forgivenessMs),
    };
  }

  /**
   * The player appeals one of their own sanctions: any time, even after a ban expired, but not a revoked one, not while
   * an appeal of it is open, and not within APPEAL_COOLDOWN_MS of a rejected one.
   */
  async createAppeal(accountId: string, sanctionId: number, message: string, now: number): Promise<AppealResult> {
    // One statement checks and writes, so an appeal can't slip in after a revoke or a rejection that lands meanwhile.
    const insert = this.db
      .prepare(
        `INSERT INTO sanction_appeals (sanction_id, account_id, message, created_at)
         SELECT id, account_id, ?, ? FROM sanctions
         WHERE id = ? AND account_id = ? AND revoked_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM sanction_appeals WHERE sanction_id = ? AND status = 'rejected' AND resolved_at > ?)`,
      )
      .bind(message, now, sanctionId, accountId, sanctionId, now - APPEAL_COOLDOWN_MS);
    try {
      const { meta } = await insert.run();
      if (meta.changes === 1) return { ok: true, appealId: meta.last_row_id };
    } catch (e) {
      if (uniqueViolation(e)) return { ok: false, reason: "already_open" };
      throw e;
    }
    const row = await this.sanctionRow(sanctionId);
    if (!row || row.account_id !== accountId) return { ok: false, reason: "not_found" };
    if (row.revoked_at !== null) return { ok: false, reason: "already_revoked" };
    return { ok: false, reason: "appeal_cooldown" };
  }

  /** One appeal as staff see it, for the staff routes' checks. Reading it writes no audit row. */
  async staffAppeal(id: number): Promise<StaffAppeal | null> {
    const row = await this.db.prepare("SELECT * FROM sanction_appeals WHERE id = ?").bind(id).first<AppealRow>();
    return row && staffAppeal(row);
  }

  /**
   * One page of the staff queue (audited as a read): open appeals oldest first, or resolved ones newest first, each with
   * its sanction. `cursor` is the last page's `next`, the id of its last appeal.
   */
  async listAppeals(ticket: AuditTicket, show: "open" | "resolved", cursor: number | null): Promise<{ appeals: QueuedAppeal[]; next: number | null }> {
    const open = show === "open";
    const where = open ? "status = 'open' AND id > ?" : "status <> 'open' AND id < ?";
    const start = cursor ?? (open ? 0 : Number.MAX_SAFE_INTEGER);
    const { results } = await this.db
      .prepare(`SELECT * FROM sanction_appeals WHERE ${where} ORDER BY id ${open ? "ASC" : "DESC"} LIMIT ?`)
      .bind(start, APPEALS_PAGE + 1)
      .all<AppealRow>();
    await this.audit(ticket, { outcome: "listed", detail: `appeals: ${show}` }).run();
    const page = results.slice(0, APPEALS_PAGE);
    const next = results.length > page.length ? page.at(-1)!.id : null;
    if (page.length === 0) return { appeals: [], next };

    const ids = [...new Set(page.map((a) => a.sanction_id))];
    const marks = ids.map(() => "?").join(", ");
    const sanctions = await this.db.prepare(`SELECT * FROM sanctions WHERE id IN (${marks})`).bind(...ids).all<SanctionRow>();
    const linked = await this.db
      .prepare(
        `SELECT sanction_id, COUNT(*) AS n FROM disqualifications
         WHERE sanction_id IN (${marks}) AND reversed_at IS NULL AND ${REVERSIBLE} GROUP BY sanction_id`,
      )
      .bind(...ids)
      .all<{ sanction_id: number; n: number }>();
    const sanctionById = new Map(sanctions.results.map((r) => [r.id, r]));
    const linkedBySanction = new Map(linked.results.map((r) => [r.sanction_id, r.n]));
    const appeals = page.map((a) => ({
      ...staffAppeal(a),
      // Always found: sanction_id is a foreign key and sanctions are never deleted.
      sanction: staffSanction(sanctionById.get(a.sanction_id)!, ticket.at, this.forgivenessMs),
      activeDisqualifications: linkedBySanction.get(a.sanction_id) ?? 0,
    }));
    return { appeals, next };
  }

  /**
   * Resolves an open appeal. Staff can't resolve an appeal of a sanction they issued, or of one against themselves;
   * the operator (actorId null) is the break-glass fallback (owner, 2026-12-08). Accepting revokes the sanction and,
   * unless `reverseDisqualifications` is false, reverses the active disqualifications linked to it (never a retired
   * ship's, `REVERSIBLE`). The rank check is the staff routes'.
   * Every outcome is audited. If another resolution (or a revoke, which closes the appeal) lands first, this one
   * changes nothing, sends no notice, is audited as refused and returns `not_open`.
   */
  async resolveAppeal(ticket: AuditTicket, appealId: number, accept: boolean, note: string | null, reverseDisqualifications = true): Promise<ResolveResult> {
    const appeal = await this.db.prepare("SELECT * FROM sanction_appeals WHERE id = ?").bind(appealId).first<AppealRow>();
    const sanction = appeal && (await this.sanctionRow(appeal.sanction_id));
    let refusal: ResolveResult | null = null;
    if (!appeal || !sanction) refusal = "not_found";
    else if (appeal.status !== "open") refusal = "not_open";
    else if (ticket.actorId !== null && (ticket.actorId === sanction.issued_by || ticket.actorId === sanction.account_id)) refusal = "not_independent";
    if (refusal || !appeal || !sanction) {
      await this.audit(ticket, { outcome: `refused:${refusal}`, targetAccount: sanction?.account_id ?? null, detail: `appeal ${appealId}` }).run();
      return refusal ?? "not_found";
    }
    const status = accept ? "accepted" : "rejected";
    const { at, actorId } = ticket;
    const linked = accept && reverseDisqualifications ? await this.linkedDisqualifications(sanction.id) : [];
    const reversed = linked.length > 0 ? `; reversed disqualifications ${linked.map((d) => d.id).join(", ")}` : "";
    // True only if the first statement below is the one that resolved the appeal. (The same staff member resolving it
    // the same way twice in one millisecond would pass both; nothing worse than a second notice.)
    const won: SqlGuard = {
      sql: "EXISTS (SELECT 1 FROM sanction_appeals WHERE id = ? AND status = ? AND resolved_at = ? AND resolved_by IS ?)",
      values: [appealId, status, at, actorId],
    };
    const statements = [
      this.db
        .prepare("UPDATE sanction_appeals SET status = ?, resolved_by = ?, resolved_at = ?, resolution_note = ? WHERE id = ? AND status = 'open'")
        .bind(status, actorId, at, note, appealId),
      this.audit(ticket, {
        outcome: `appeal_${status}`,
        outcomeIf: { ...won, otherwise: "refused:not_open" },
        targetAccount: sanction.account_id,
        detail: `appeal ${appealId} of ${sanction.id}${reversed}`,
      }),
    ];
    const lifts = accept && sanction.revoked_at === null;
    if (lifts) {
      statements.push(
        this.db
          .prepare(`UPDATE sanctions SET revoked_at = ?, revoked_by = ?, revoke_reason = ?, revoked_via_appeal_id = ? WHERE id = ? AND revoked_at IS NULL AND ${won.sql}`)
          .bind(at, actorId, note, appealId, sanction.id, ...won.values),
      );
    }
    for (const d of linked) statements.push(...this.reverseStatements(ticket, d, `appeal ${appealId}`, won));
    if (sanction.account_id !== null && (lifts || !accept)) {
      const notice: NewNotification = lifts
        ? { kind: "sanction_revoked", params: { sanctionId: sanction.id, sanctionKind: sanction.kind, viaAppeal: true } }
        : { kind: "appeal_rejected", params: { sanctionId: sanction.id, sanctionKind: sanction.kind } };
      statements.push(this.notifications.insertStatement(sanction.account_id, notice, at, { onlyIf: won }));
    }
    const [resolved] = await this.db.batch(statements);
    if (resolved!.meta.changes !== 1) return "not_open";
    for (const roomId of new Set(linked.map((d) => d.room_id))) await this.games.recomputeRankings(roomId);
    return status;
  }

  /** The active disqualifications issued with a sanction that can be reversed. */
  private async linkedDisqualifications(sanctionId: number): Promise<DisqualificationRow[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM disqualifications WHERE sanction_id = ? AND reversed_at IS NULL AND ${REVERSIBLE} ORDER BY id`)
      .bind(sanctionId)
      .all<DisqualificationRow>();
    return results;
  }

  /**
   * Disqualifies a whole finished game, or players in it, all or none: one active disqualification per game and per seat.
   * Each player disqualified gets a private notice; a whole game's is public (`FinishedGame.disqualified`) and sends
   * none. One audit row each. Whether the game is finished, who played it and the rank check are the staff routes'.
   */
  async disqualify(ticket: AuditTicket, d: DisqualifyInput): Promise<DisqualifyResult> {
    const { roomId } = d;
    const targets = d.players ?? [{ seat: null, accountId: null }];
    const ruleCode = d.ruleCode ?? null;
    const seatList = d.players === null ? "game" : d.players.map((p) => p.seat).join(", ");
    const onlyAccount = targets.length === 1 ? targets[0]!.accountId : null;
    if (targets.length === 0 || (ruleCode !== null && !isConductRule(ruleCode))) {
      await this.audit(ticket, { outcome: "refused:invalid", targetRoom: roomId, targetAccount: onlyAccount, detail: seatList }).run();
      return { ok: false, reason: "invalid_disqualification" };
    }
    const reason = d.reason ?? null;
    const statements: SqlStatement[] = [];
    /** Where each target's insert is in `statements`, to read its id from the batch's answer. */
    const insertAt: number[] = [];
    for (const { seat, accountId } of targets) {
      insertAt.push(statements.length);
      statements.push(
        this.db
          .prepare(
            `INSERT INTO disqualifications (room_id, seat, account_id, sanction_id, rule_code, reason, issued_by, issued_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(roomId, seat, accountId, d.sanctionId ?? null, ruleCode, reason, ticket.actorId, ticket.at),
        this.audit(ticket, {
          outcome: "disqualified",
          targetRoom: roomId,
          targetAccount: accountId,
          detail: seat ?? "game",
          detailIdQuery: LATEST_DISQUALIFICATION,
        }),
      );
      if (accountId === null) continue;
      const notice: NewNotification = { kind: "disqualification_issued", params: { roomId, ruleCode, reason } };
      statements.push(this.notifications.insertStatement(accountId, notice, ticket.at));
    }
    let ids: number[];
    try {
      const results = await this.db.batch(statements);
      ids = insertAt.map((i) => results[i]!.meta.last_row_id);
    } catch (e) {
      if (uniqueViolation(e) !== "other") throw e;
      await this.audit(ticket, { outcome: "refused:already_disqualified", targetRoom: roomId, targetAccount: onlyAccount, detail: seatList }).run();
      return { ok: false, reason: "already_disqualified" };
    }
    await this.games.recomputeRankings(roomId);
    return { ok: true, ids };
  }

  /**
   * The writes that reverse one disqualification, with the player's notice (none for a whole game, or a deleted
   * account). The notice goes only if this is what reversed it; `onlyIf` is a further condition on both.
   */
  private reverseStatements(ticket: AuditTicket, d: DisqualificationRow, reason: string | null, onlyIf?: SqlGuard): SqlStatement[] {
    const { at, actorId } = ticket;
    const condition = onlyIf ? ` AND ${onlyIf.sql}` : "";
    const statements = [
      this.db
        .prepare(`UPDATE disqualifications SET reversed_at = ?, reversed_by = ?, reverse_reason = ? WHERE id = ? AND reversed_at IS NULL${condition}`)
        .bind(at, actorId, reason, d.id, ...(onlyIf?.values ?? [])),
    ];
    if (d.account_id !== null) {
      const notice: NewNotification = { kind: "disqualification_reversed", params: { roomId: d.room_id } };
      statements.push(this.notifications.insertStatement(d.account_id, notice, at, { onlyIf: this.reversedBy(ticket, d.id, reason) }));
    }
    return statements;
  }

  /** True once the disqualification has been reversed by exactly this command. */
  private reversedBy(ticket: AuditTicket, id: number, reason: string | null): SqlGuard {
    return {
      sql: "EXISTS (SELECT 1 FROM disqualifications WHERE id = ? AND reversed_at = ? AND reversed_by IS ? AND reverse_reason IS ?)",
      values: [id, ticket.at, ticket.actorId, reason],
    };
  }

  /**
   * Reverses an active disqualification, with the player's notice. Every outcome is audited. If another reversal lands
   * first, this one changes nothing and sends no notice. A retired ship's is never reversed (`REVERSIBLE`).
   */
  async reverseDisqualification(ticket: AuditTicket, id: number, reason: string | null): Promise<ReverseResult> {
    const row = await this.disqualificationRow(id);
    if (!row) {
      await this.audit(ticket, { outcome: "refused:not_found", detail: String(id) }).run();
      return "not_found";
    }
    if (row.reversed_at !== null || row.reversible === 0) {
      const refusal = row.reversed_at === null ? "retired_ship" : "already_reversed";
      const target = { targetRoom: row.room_id, targetAccount: row.account_id };
      await this.audit(ticket, { outcome: `refused:${refusal}`, ...target, detail: String(id) }).run();
      return refusal;
    }
    const [reversed] = await this.db.batch([
      ...this.reverseStatements(ticket, row, reason),
      this.audit(ticket, {
        outcome: "disqualification_reversed",
        outcomeIf: { ...this.reversedBy(ticket, id, reason), otherwise: "refused:already_reversed" },
        targetRoom: row.room_id,
        targetAccount: row.account_id,
        detail: reason === null ? String(id) : `${id}: ${reason}`,
      }),
    ]);
    if (reversed!.meta.changes !== 1) return "already_reversed";
    await this.games.recomputeRankings(row.room_id);
    return "reversed";
  }

  private async disqualificationRow(id: number): Promise<(DisqualificationRow & { reversible: number }) | null> {
    return this.db
      .prepare(`SELECT *, ${REVERSIBLE} AS reversible FROM disqualifications WHERE id = ?`)
      .bind(id)
      .first<DisqualificationRow & { reversible: number }>();
  }

  /** One disqualification as staff see it, for the staff routes' checks. Reading it writes no audit row. */
  async staffDisqualification(id: number): Promise<StaffDisqualification | null> {
    const row = await this.disqualificationRow(id);
    return row && staffDisqualification(row);
  }

  /** Every disqualification in a game, reversed ones included, newest first (audited as a read). */
  async gameDisqualifications(ticket: AuditTicket, roomId: string): Promise<StaffDisqualification[]> {
    const { results } = await this.db.prepare("SELECT * FROM disqualifications WHERE room_id = ? ORDER BY id DESC").bind(roomId).all<DisqualificationRow>();
    await this.audit(ticket, { outcome: "listed", targetRoom: roomId, detail: "disqualifications" }).run();
    return results.map(staffDisqualification);
  }

  /** The sanctions on these accounts a disqualification can be linked to: any that isn't lifted, newest first. */
  async linkableSanctions(accountIds: readonly string[]): Promise<DisqualificationSanction[]> {
    const { results } = await this.db
      .prepare(
        `SELECT id AS sanctionId, account_id AS accountId, kind, issued_at AS issuedAt FROM sanctions
         WHERE account_id IN (SELECT value FROM json_each(?)) AND revoked_at IS NULL ORDER BY id DESC`,
      )
      .bind(JSON.stringify(accountIds))
      .all<DisqualificationSanction>();
    return results;
  }

  /** The account's own disqualifications, newest first, as the player sees them: never who acted, nor a whole game's. */
  async disqualificationsForPlayer(accountId: string): Promise<PlayerDisqualification[]> {
    const { results } = await this.db
      .prepare(
        `SELECT *, ${REAL_ENDING} AS real_ending FROM disqualifications
         WHERE account_id = ? AND seat IS NOT NULL ORDER BY issued_at DESC, id DESC`,
      )
      .bind(accountId)
      .all<DisqualificationRow & { real_ending: number }>();
    return results.map(playerDisqualification);
  }

  /** A room's active disqualifications (whole game and per player). */
  async activeDisqualifications(roomId: string): Promise<StaffDisqualification[]> {
    const { results } = await this.db.prepare("SELECT * FROM disqualifications WHERE room_id = ? AND reversed_at IS NULL ORDER BY id").bind(roomId).all<DisqualificationRow>();
    return results.map(staffDisqualification);
  }
}

declare global {
  interface Env {
    /** The forgiveness period in days (#658); unset is FORGIVENESS_PERIOD_MS, 4 years. A var, never a secret. */
    SANCTION_FORGIVENESS_DAYS?: string;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** The forgiveness period from config: a whole number of days of at least 1, else the default. */
export function forgivenessPeriod(env: Pick<Env, "SANCTION_FORGIVENESS_DAYS">): number {
  const days = Number(env.SANCTION_FORGIVENESS_DAYS);
  return Number.isSafeInteger(days) && days >= 1 ? days * DAY_MS : FORGIVENESS_PERIOD_MS;
}

export function sanctionStoreFor(env: Pick<Env, "DB" | "SANCTION_FORGIVENESS_DAYS">): SanctionStore {
  return new SanctionStore(env.DB as unknown as SqlDatabase, forgivenessPeriod(env));
}
