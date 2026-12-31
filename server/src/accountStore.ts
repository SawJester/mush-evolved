// Account storage in D1 (#282): with setupStore.ts, the only places with SQL. The schema is in
// server/migrations/. Nothing here reaches a PlayerView.
//
// The interface is async and batch-shaped like D1's: statements that must be
// atomic go in one `batch()`, never BEGIN/COMMIT (D1 has no transactions).
// Tests run it on node:sqlite through `SqlDatabase`, which D1Database satisfies.

export type SqlValue = string | number | null;

/**
 * A condition checked inside a batch, for a write that should only land if an earlier statement in the same batch
 * did what it meant to (a race lost to another staff member leaves it false). `sql` is fixed SQL from the caller,
 * never player input; `values` fill its `?`s.
 */
export interface SqlGuard {
  sql: string;
  values: SqlValue[];
}

/** What a write reports, as D1's `meta` does: rows changed, and the rowid of the last row inserted. */
export interface SqlRunMeta {
  changes: number;
  last_row_id: number;
}

export interface SqlStatement {
  bind(...values: SqlValue[]): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: SqlRunMeta }>;
}

/**
 * The part of D1Database the store uses. `batch` runs its statements in order, atomically, in one round trip; each
 * result has the rows its statement selected (none for a write).
 */
export interface SqlDatabase {
  prepare(query: string): SqlStatement;
  batch(statements: SqlStatement[]): Promise<{ meta: SqlRunMeta; results?: unknown[] }[]>;
}

export interface Account {
  id: string;
  displayName: string;
  createdAt: number;
  /** Null until the first rename. */
  renamedAt: number | null;
}

/** An account as `getAccount` reads it. */
export interface AccountWithSettings extends Account {
  /** The permanent ID in the public profile link (#805), set by a database trigger when the account is created. */
  publicId: string;
  doubleMushOdds: boolean;
}

/** The account behind a public profile (#806). Only the route reads `id`, to list the games; it never sends it. */
export type PublicAccount = Pick<Account, "id" | "displayName" | "createdAt">;

export interface Session {
  accountId: string;
  expiresAt: number;
}

export interface PendingSignup {
  provider: string;
  providerUserId: string;
  suggestedName: string | null;
}

export type CreateAccountResult =
  | { ok: true; account: Account }
  | { ok: false; reason: "name_taken" | "identity_taken" };

/** `too_soon`: renamed less than RENAME_INTERVAL_MS ago (or no such account). */
export type RenameResult = "ok" | "name_taken" | "too_soon";

/** A player can rename once a day: 24 hours after their last rename (owner, 2026-10-30). */
export const RENAME_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** Names are unique ignoring case. */
export function nameKey(displayName: string): string {
  return displayName.toLowerCase();
}

const ACCOUNT_COLUMNS = "id, display_name AS displayName, created_at AS createdAt, renamed_at AS renamedAt";

/** Which unique index (or primary key) an insert or update violated, if any. */
function uniqueViolation(e: unknown): "name" | "identity" | "provider" | "ship" | null {
  const message = e instanceof Error ? `${e.message} ${String(e.cause ?? "")}` : String(e);
  if (!message.includes("UNIQUE constraint failed")) return null;
  if (message.includes("accounts.name_key")) return "name";
  // identities_account_provider; checked before the primary key, whose message also names identities.provider.
  if (message.includes("identities.account_id")) return "provider";
  if (message.includes("identities.provider")) return "identity";
  if (message.includes("account_ships.account_id")) return "ship";
  return null;
}

/** Hex SHA-256. A session's hash is also its key in a GameRoom (seat tokens per device, #285). */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 32 random bytes, base64url. Only its hash is stored. */
function newSecretId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class AccountStore {
  constructor(private db: SqlDatabase) {}

  // ---- Accounts and identities

  /** A new account with its first sign-in method. The name must already be confirmed and moderated. */
  async createAccount(displayName: string, provider: string, providerUserId: string, now: number): Promise<CreateAccountResult> {
    const id = crypto.randomUUID();
    try {
      await this.db.batch([
        this.db
          .prepare("INSERT INTO accounts (id, display_name, name_key, created_at) VALUES (?, ?, ?, ?)")
          .bind(id, displayName, nameKey(displayName), now),
        this.db
          .prepare("INSERT INTO identities (provider, provider_user_id, account_id, created_at) VALUES (?, ?, ?, ?)")
          .bind(provider, providerUserId, id, now),
      ]);
    } catch (e) {
      const which = uniqueViolation(e);
      if (which === "name") return { ok: false, reason: "name_taken" };
      if (which === "identity") return { ok: false, reason: "identity_taken" };
      throw e;
    }
    return { ok: true, account: { id, displayName, createdAt: now, renamedAt: null } };
  }

  /** Another sign-in method for an existing account. `provider_linked`: the account already has one from this provider. */
  async addIdentity(
    accountId: string,
    provider: string,
    providerUserId: string,
    now: number,
  ): Promise<"ok" | "identity_taken" | "provider_linked"> {
    try {
      await this.db
        .prepare("INSERT INTO identities (provider, provider_user_id, account_id, created_at) VALUES (?, ?, ?, ?)")
        .bind(provider, providerUserId, accountId, now)
        .run();
    } catch (e) {
      const which = uniqueViolation(e);
      if (which === "identity") return "identity_taken";
      // SQLite names only one violated index: the same identity again breaks both, reported as this one.
      if (which === "provider") return (await this.findAccountByIdentity(provider, providerUserId)) ? "identity_taken" : "provider_linked";
      throw e;
    }
    return "ok";
  }

  /** The account, with its public ID (#805) and its private double Mush odds setting (#688) for `/api/me`. */
  async getAccount(id: string): Promise<AccountWithSettings | null> {
    const row = await this.db
      .prepare(`SELECT ${ACCOUNT_COLUMNS}, public_id AS publicId, double_mush_odds AS doubleMushOdds FROM accounts WHERE id = ?`)
      .bind(id)
      .first<Account & { publicId: string; doubleMushOdds: number }>();
    return row && { ...row, doubleMushOdds: row.doubleMushOdds === 1 };
  }

  /** The account with this public ID (#805), for its public profile. */
  findAccountByPublicId(publicId: string): Promise<PublicAccount | null> {
    return this.db
      .prepare("SELECT id, display_name AS displayName, created_at AS createdAt FROM accounts WHERE public_id = ?")
      .bind(publicId)
      .first<PublicAccount>();
  }

  /** The account with this display name, ignoring case. */
  findAccountByName(displayName: string): Promise<Account | null> {
    return this.db.prepare(`SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE name_key = ?`).bind(nameKey(displayName)).first<Account>();
  }

  /**
   * Staff player search (#660): the account with this exact ID, then accounts whose current name starts with `query`,
   * then those with a past name that does (ignoring case), at most `limit`. Both name matches compare JS-computed keys
   * (`nameKey`), since SQLite's lower() folds only A-Z, and read an index (`accounts_name_key`, `name_history_old_key`).
   */
  async searchAccounts(query: string, limit: number): Promise<{ accountId: string; displayName: string; pastName: string | null }[]> {
    const key = nameKey(query);
    // Every key starting with `key` sorts in [key, key + U+10FFFF): SQLite compares UTF-8 bytes, and U+10FFFF is the
    // largest code point (U+FFFF would cut off a prefix followed by an emoji or other non-BMP character).
    const upper = `${key}\u{10FFFF}`;
    const [byId, byName, byPast] = await this.db.batch([
      this.db.prepare("SELECT id, display_name FROM accounts WHERE id = ?").bind(query),
      this.db.prepare("SELECT id, display_name FROM accounts WHERE name_key >= ? AND name_key < ? ORDER BY name_key LIMIT ?").bind(key, upper, limit),
      this.db
        .prepare(
          `SELECT h.account_id AS id, a.display_name, MIN(h.old_name) AS past FROM name_history h JOIN accounts a ON a.id = h.account_id
           WHERE h.old_key >= ? AND h.old_key < ? GROUP BY h.account_id ORDER BY a.name_key LIMIT ?`,
        )
        .bind(key, upper, limit),
    ]);
    type Row = { id: string; display_name: string; past?: string };
    const found = new Map<string, { accountId: string; displayName: string; pastName: string | null }>();
    for (const r of [...((byId!.results ?? []) as Row[]), ...((byName!.results ?? []) as Row[])]) {
      if (!found.has(r.id)) found.set(r.id, { accountId: r.id, displayName: r.display_name, pastName: null });
    }
    for (const r of (byPast!.results ?? []) as Row[]) {
      if (!found.has(r.id)) found.set(r.id, { accountId: r.id, displayName: r.display_name, pastName: r.past ?? null });
    }
    return [...found.values()].slice(0, limit);
  }

  /** The current display names of these accounts, by ID; an ID with no account is left out. */
  async displayNames(ids: readonly string[]): Promise<Record<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return {};
    const { results } = await this.db
      .prepare("SELECT id, display_name FROM accounts WHERE id IN (SELECT value FROM json_each(?))")
      // One JSON value: D1 takes at most 100 bound values, and a player can have more reporters than that.
      .bind(JSON.stringify(unique))
      .all<{ id: string; display_name: string }>();
    return Object.fromEntries(results.map((r) => [r.id, r.display_name]));
  }

  findAccountByIdentity(provider: string, providerUserId: string): Promise<Account | null> {
    return this.db
      .prepare(
        `SELECT ${ACCOUNT_COLUMNS} FROM accounts WHERE id =
           (SELECT account_id FROM identities WHERE provider = ? AND provider_user_id = ?)`,
      )
      .bind(provider, providerUserId)
      .first<Account>();
  }

  async identities(accountId: string): Promise<{ provider: string; providerUserId: string }[]> {
    const { results } = await this.db
      .prepare(
        "SELECT provider, provider_user_id AS providerUserId FROM identities WHERE account_id = ? ORDER BY created_at, provider",
      )
      .bind(accountId)
      .all<{ provider: string; providerUserId: string }>();
    return results;
  }

  /**
   * Renames an account and records it in the name history, unless it was
   * renamed less than RENAME_INTERVAL_MS before `now`. The old name
   * is free the moment this returns.
   */
  async rename(accountId: string, newName: string, now: number): Promise<RenameResult> {
    const notRenamedSince = now - RENAME_INTERVAL_MS;
    // Both statements test the same condition against the same state, so they
    // match or skip together; the history row reads the old name first.
    const allowed = "id = ? AND (renamed_at IS NULL OR renamed_at <= ?)";
    let results: { meta: SqlRunMeta }[];
    try {
      results = await this.db.batch([
        this.db
          .prepare(
            `INSERT INTO name_history (account_id, old_name, old_key, new_name, at)
             SELECT id, display_name, name_key, ?, ? FROM accounts WHERE ${allowed}`,
          )
          .bind(newName, now, accountId, notRenamedSince),
        this.db
          .prepare(`UPDATE accounts SET display_name = ?, name_key = ?, renamed_at = ? WHERE ${allowed}`)
          .bind(newName, nameKey(newName), now, accountId, notRenamedSince),
      ]);
    } catch (e) {
      if (uniqueViolation(e) === "name") return "name_taken";
      throw e;
    }
    return results[1]?.meta.changes === 1 ? "ok" : "too_soon";
  }

  /** Every rename of an account, oldest first. For moderators. */
  async nameHistory(accountId: string): Promise<{ oldName: string; newName: string; at: number }[]> {
    const { results } = await this.db
      .prepare("SELECT old_name AS oldName, new_name AS newName, at FROM name_history WHERE account_id = ? ORDER BY at, id")
      .bind(accountId)
      .all<{ oldName: string; newName: string; at: number }>();
    return results;
  }

  // ---- Settings. Private to the account (#688): never in a view or a public route.

  /** Turns the account's "enter my name twice in the Mush draw" setting on or off. False if there is no such account. */
  async setDoubleMushOdds(accountId: string, on: boolean): Promise<boolean> {
    const { meta } = await this.db.prepare("UPDATE accounts SET double_mush_odds = ? WHERE id = ?").bind(on ? 1 : 0, accountId).run();
    return meta.changes === 1;
  }

  /** Which of these accounts have the setting on, in one query (the room's Mush draw, #690). Unknown IDs count as off. */
  async doubleMushOddsFor(accountIds: readonly string[]): Promise<Set<string>> {
    const unique = [...new Set(accountIds)];
    if (unique.length === 0) return new Set();
    const { results } = await this.db
      .prepare(`SELECT id FROM accounts WHERE double_mush_odds = 1 AND id IN (${unique.map(() => "?").join(", ")})`)
      .bind(...unique)
      .all<{ id: string }>();
    return new Set(results.map((r) => r.id));
  }

  // ---- Sessions. Callers hold the session ID; only its SHA-256 is stored.

  /** Returns the new session ID, for the cookie. */
  async createSession(accountId: string, expiresAt: number): Promise<string> {
    const sessionId = newSecretId();
    await this.db
      .prepare("INSERT INTO sessions (id_hash, account_id, expires_at) VALUES (?, ?, ?)")
      .bind(await sha256Hex(sessionId), accountId, expiresAt)
      .run();
    return sessionId;
  }

  /** The session, if it exists and hasn't expired at `now`. */
  async getSession(sessionId: string, now: number): Promise<Session | null> {
    return this.getSessionByKey(await sha256Hex(sessionId), now);
  }

  /** The same by the session ID's hash (`sha256Hex`), for holders that keep only the hash. */
  getSessionByKey(sessionKey: string, now: number): Promise<Session | null> {
    return this.db
      .prepare("SELECT account_id AS accountId, expires_at AS expiresAt FROM sessions WHERE id_hash = ? AND expires_at > ?")
      .bind(sessionKey, now)
      .first<Session>();
  }

  /**
   * The account of a live session, by the session ID's hash, as one statement (the session joined to its account), for
   * a `batch` with other reads. Selects `{ id, displayName }`, or no row.
   */
  sessionAccountStatement(sessionKey: string, now: number): SqlStatement {
    return this.db
      .prepare("SELECT a.id AS id, a.display_name AS displayName FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.id_hash = ? AND s.expires_at > ?")
      .bind(sessionKey, now);
  }

  /** The same, read on its own. */
  sessionAccount(sessionKey: string, now: number): Promise<{ id: string; displayName: string } | null> {
    return this.sessionAccountStatement(sessionKey, now).first();
  }

  /** Extends a session that hasn't expired at `now`; an expired one stays expired. Returns whether it renewed. */
  async renewSession(sessionId: string, now: number, expiresAt: number): Promise<boolean> {
    const { meta } = await this.db
      .prepare("UPDATE sessions SET expires_at = ? WHERE id_hash = ? AND expires_at > ?")
      .bind(expiresAt, await sha256Hex(sessionId), now)
      .run();
    return meta.changes === 1;
  }

  /** Signs one device out. */
  async deleteSession(sessionId: string): Promise<void> {
    await this.db.prepare("DELETE FROM sessions WHERE id_hash = ?").bind(await sha256Hex(sessionId)).run();
  }


  // ---- Pending sign-ups: an identity waiting for its name to be confirmed. Callers hold the ID; only its hash is stored.

  /** Returns the new sign-up ID, for the cookie. */
  async createSignup(signup: PendingSignup, expiresAt: number): Promise<string> {
    const signupId = newSecretId();
    await this.db
      .prepare("INSERT INTO signups (id_hash, provider, provider_user_id, suggested_name, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(await sha256Hex(signupId), signup.provider, signup.providerUserId, signup.suggestedName, expiresAt)
      .run();
    return signupId;
  }

  /** The sign-up, if it exists and hasn't expired at `now`. */
  async getSignup(signupId: string, now: number): Promise<PendingSignup | null> {
    return this.db
      .prepare(
        `SELECT provider, provider_user_id AS providerUserId, suggested_name AS suggestedName
         FROM signups WHERE id_hash = ? AND expires_at > ?`,
      )
      .bind(await sha256Hex(signupId), now)
      .first<PendingSignup>();
  }

  async deleteSignup(signupId: string): Promise<void> {
    await this.db.prepare("DELETE FROM signups WHERE id_hash = ?").bind(await sha256Hex(signupId)).run();
  }

  /** Whether another account holds this name, ignoring case. */
  async nameTaken(displayName: string, exceptAccountId = ""): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT 1 AS taken FROM accounts WHERE name_key = ? AND id != ?")
      .bind(nameKey(displayName), exceptAccountId)
      .first();
    return row !== null;
  }

  /** Expired sessions and sign-ups, for the daily cron. Returns how many rows went. */
  async deleteExpired(now: number): Promise<number> {
    const [sessions, signups] = await this.db.batch([
      this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
      this.db.prepare("DELETE FROM signups WHERE expires_at <= ?").bind(now),
    ]);
    return (sessions?.meta.changes ?? 0) + (signups?.meta.changes ?? 0);
  }

  // ---- Ships. An account is aboard at most one multiplayer ship (#285).

  /** Records boarding, unless the account is already aboard a ship (any language). */
  async boardShip(accountId: string, roomId: string, now: number): Promise<"ok" | "already_aboard"> {
    try {
      await this.db
        .prepare("INSERT INTO account_ships (account_id, room_id, joined_at) VALUES (?, ?, ?)")
        .bind(accountId, roomId, now)
        .run();
    } catch (e) {
      if (uniqueViolation(e) === "ship") return "already_aboard";
      throw e;
    }
    return "ok";
  }

  /** The ship the account is aboard, if any. */
  async currentShip(accountId: string): Promise<string | null> {
    const row = await this.db
      .prepare("SELECT room_id AS roomId FROM account_ships WHERE account_id = ? AND ended_at IS NULL")
      .bind(accountId)
      .first<{ roomId: string }>();
    return row?.roomId ?? null;
  }

  /** Undoes `boardShip` when the seat was never taken (the join was refused), so no history row is left behind. */
  async unboardShip(accountId: string, roomId: string): Promise<void> {
    await this.db
      .prepare("DELETE FROM account_ships WHERE account_id = ? AND room_id = ? AND ended_at IS NULL")
      .bind(accountId, roomId)
      .run();
  }

  /**
   * Frees one account from a ship (it left, died, or its seat was revoked). With `cooldownUntil`, it also can't board
   * a multiplayer ship until then (#627), set in the same batch so a leave never lands without it. With `joinedBefore`,
   * only rows with `joined_at < joinedBefore` are closed so a delayed leave never closes a newer rejoin row (#611).
   */
  async leaveShip(accountId: string, roomId: string, now: number, cooldownUntil?: number, joinedBefore?: number): Promise<void> {
    const free =
      joinedBefore === undefined
        ? this.db
            .prepare("UPDATE account_ships SET ended_at = ? WHERE account_id = ? AND room_id = ? AND ended_at IS NULL")
            .bind(now, accountId, roomId)
        : this.db
            .prepare("UPDATE account_ships SET ended_at = ? WHERE account_id = ? AND room_id = ? AND ended_at IS NULL AND joined_at < ?")
            .bind(now, accountId, roomId, joinedBefore);
    if (cooldownUntil === undefined) {
      await free.run();
      return;
    }
    await this.db.batch([free, this.db.prepare("UPDATE accounts SET join_cooldown_until = ? WHERE id = ?").bind(cooldownUntil, accountId)]);
  }

  /** When the account may board a multiplayer ship again (#627), or null if it already may. */
  async joinCooldownUntil(accountId: string, now: number): Promise<number | null> {
    const row = await this.db
      .prepare("SELECT join_cooldown_until AS until FROM accounts WHERE id = ? AND join_cooldown_until > ?")
      .bind(accountId, now)
      .first<{ until: number }>();
    return row?.until ?? null;
  }

  /** Frees everyone still aboard a ship that ended. Returns how many. */
  async endShip(roomId: string, now: number): Promise<number> {
    const { meta } = await this.db
      .prepare("UPDATE account_ships SET ended_at = ? WHERE room_id = ? AND ended_at IS NULL")
      .bind(now, roomId)
      .run();
    return meta.changes;
  }

  /** Every open row that boarded before `before`, for the sweep (shipSweep.ts). */
  async openShips(before: number): Promise<{ accountId: string; roomId: string }[]> {
    const { results } = await this.db
      .prepare("SELECT account_id AS accountId, room_id AS roomId FROM account_ships WHERE ended_at IS NULL AND joined_at < ?")
      .bind(before)
      .all<{ accountId: string; roomId: string }>();
    return results;
  }

  /** Every ship the account has been aboard, newest first. */
  async ships(accountId: string): Promise<{ roomId: string; joinedAt: number; endedAt: number | null }[]> {
    const { results } = await this.db
      .prepare(
        "SELECT room_id AS roomId, joined_at AS joinedAt, ended_at AS endedAt FROM account_ships WHERE account_id = ? ORDER BY joined_at DESC, id DESC",
      )
      .bind(accountId)
      .all<{ roomId: string; joinedAt: number; endedAt: number | null }>();
    return results;
  }
}

/** The store over the Worker's D1 binding (typechecks that D1Database fits `SqlDatabase`). */
export function accountStoreFor(env: { DB: D1Database }): AccountStore {
  return new AccountStore(env.DB);
}
