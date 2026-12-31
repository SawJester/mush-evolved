// Staff commands (#352): granting and revoking staff roles, for the staff page (staffRoutes.ts, as the signed-in
// account) and for the operator (adminRoutes.ts, behind ADMIN_TOKEN). The role table is shared/src/staff.ts.
//
// `asStaff` is the only way a signed-in account gets an AuditTicket: it reads the account's roles from D1 (never from
// the session, so a revocation takes effect on the next command) and checks the permission. Every StaffStore method
// that takes the ticket writes its audit row, so checking and logging can't be separated.
//
// Durable Objects never check roles: a staff command that reaches a room is checked here first and then calls the
// room's internal method, as retireShips does.

import {
  DEFAULT_AUDIT_PAGE,
  hasPermission,
  mayGrant,
  MAX_STAFF_REASON_LENGTH,
  ROLE_TABLE,
  type FinishedGame,
  type LobbyLanguage,
  type StaffAuditEntry,
  type StaffGrant,
  type StaffPermission,
  type StaffRole,
  type StaffRunningShip,
} from "@mush2/shared";
import type { AccountStore } from "./accountStore.ts";
import { encodeCursor, type GamesCursor, type GameStore } from "./gameStore.ts";
import { failure, logWarn } from "./log.ts";
import type { SanctionStore } from "./sanctionStore.ts";
import type { ShipStore } from "./shipStore.ts";
import { type AuditCursor, type AuditQuery, type AuditTicket, decodeAuditCursor, encodeAuditCursor, issueTicket, type StaffStore } from "./staffStore.ts";

export interface StaffDeps {
  accounts: AccountStore;
  staff: StaffStore;
  now: number;
}

/** Someone allowed to run a command: their ticket, and their roles (null for the operator). */
export interface Authorized {
  ticket: AuditTicket;
  roles: StaffRole[] | null;
}

/** The account's ticket for `permission`, or null if its current roles don't give it. A refusal writes no row. */
export async function asStaff(deps: StaffDeps, accountId: string, permission: StaffPermission): Promise<Authorized | null> {
  const roles = await deps.staff.roles(accountId);
  if (!hasPermission(roles, permission)) return null;
  return { ticket: issueTicket(accountId, permission, deps.now), roles };
}

/** The operator's ticket: only for routes behind ADMIN_TOKEN. */
export function asOperator(deps: StaffDeps, command: string): Authorized {
  return { ticket: issueTicket(null, `operator:${command}`, deps.now), roles: null };
}

/** Folded whitespace, trimmed, capped; null when empty. */
export function cleanReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const reason = raw.replace(/\s+/g, " ").trim().slice(0, MAX_STAFF_REASON_LENGTH);
  return reason || null;
}

export type GrantOutcome = "granted" | "forbidden" | "no_account" | "self" | "already_granted";

/**
 * Grants `role` to the account named `name`. From the site, `actor` must hold the role's granting permission and
 * outrank the role (so admins are granted only by the operator); nobody grants themselves anything.
 */
export async function grantRole(deps: StaffDeps, actor: Authorized, role: StaffRole, name: string, reason: string | null): Promise<GrantOutcome> {
  const { ticket } = actor;
  if (actor.roles !== null && !(ROLE_TABLE[role].grantedWith === ticket.action && mayGrant(actor.roles, role))) {
    await deps.staff.audit(ticket, { outcome: "forbidden", detail: role });
    return "forbidden";
  }
  const target = await deps.accounts.findAccountByName(name);
  if (!target) {
    await deps.staff.audit(ticket, { outcome: "no_account", detail: role });
    return "no_account";
  }
  if (target.id === ticket.actorId) {
    await deps.staff.audit(ticket, { outcome: "self", targetAccount: target.id, detail: role });
    return "self";
  }
  return deps.staff.grant(ticket, target.id, role, reason);
}

export type RevokeOutcome =
  | { revoked: true }
  | { revoked: false; votes: number; needed: number }
  | { refused: "forbidden" | "not_found" | "self" | "last_admin" | "already_voted" };

/**
 * Revokes a staff grant. From the site, `actor` must hold the role's revoking permission, and a role that takes
 * several votes (an admin) is revoked once that many other holders have voted. The operator revokes at once. Either
 * way the last admin stays, and nobody revokes or votes on their own grant.
 */
export async function revokeRole(deps: StaffDeps, actor: Authorized, grantId: number, reason: string): Promise<RevokeOutcome> {
  const { ticket } = actor;
  const grant = await deps.staff.findGrant(grantId);
  const role = grant ? ROLE_TABLE[grant.kind as StaffRole] : undefined;
  if (!grant || !role) {
    await deps.staff.audit(ticket, { outcome: "not_found", grantId, detail: reason });
    return { refused: "not_found" };
  }
  if (grant.accountId === ticket.actorId) {
    await deps.staff.audit(ticket, { outcome: "self", targetAccount: grant.accountId, grantId, detail: reason });
    return { refused: "self" };
  }
  if (actor.roles === null) return outcomeOf(await deps.staff.revoke(ticket, grantId, reason));
  if (role.revokedWith.permission !== ticket.action) {
    await deps.staff.audit(ticket, { outcome: "forbidden", targetAccount: grant.accountId, grantId, detail: reason });
    return { refused: "forbidden" };
  }
  const needed = role.revokedWith.votes;
  if (needed <= 1) return outcomeOf(await deps.staff.revoke(ticket, grantId, reason));
  const votes = await deps.staff.vote(ticket, grant, reason);
  if (votes === "already_voted") return { refused: "already_voted" };
  if (votes < needed) return { revoked: false, votes, needed };
  return outcomeOf(await deps.staff.revoke(ticket, grantId, reason));
}

const outcomeOf = (o: "revoked" | "not_found" | "last_admin"): RevokeOutcome => (o === "revoked" ? { revoked: true } : { refused: o });

/** Every active staff grant. */
export function listStaff(deps: StaffDeps, actor: Authorized): Promise<StaffGrant[]> {
  return deps.staff.list(actor.ticket);
}

/** Raw query parameters for GET /api/staff/audit and GET /admin/staff/audit. */
export interface RawAuditQuery {
  before?: string | undefined;
  limit?: string | undefined;
  actor?: string | undefined;
  target?: string | undefined;
  room?: string | undefined;
  action?: string | undefined;
  includeListed?: string | undefined;
}

export interface AuditFilterInput {
  before?: AuditCursor;
  limit: number;
  actor?: string;
  target?: string;
  room?: string;
  action?: string;
  includeListed: boolean;
}

/** Parses audit log query params, or returns null when `before` is not a valid cursor. */
export function parseAuditQuery(raw: RawAuditQuery): AuditFilterInput | null {
  const before = raw.before === undefined || raw.before === "" ? undefined : decodeAuditCursor(raw.before);
  if (before === null) return null;
  const parsedLimit = Number(raw.limit);
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? parsedLimit : DEFAULT_AUDIT_PAGE;
  const trim = (s: string | undefined) => {
    const t = s?.trim();
    return t ? t : undefined;
  };
  const includeListed = raw.includeListed === "1" || raw.includeListed === "true";
  return {
    ...(before !== undefined && { before }),
    limit,
    ...(trim(raw.actor) !== undefined && { actor: trim(raw.actor) }),
    ...(trim(raw.target) !== undefined && { target: trim(raw.target) }),
    ...(trim(raw.room) !== undefined && { room: trim(raw.room) }),
    ...(trim(raw.action) !== undefined && { action: trim(raw.action) }),
    includeListed,
  };
}

/**
 * Queries the staff audit log (#77), newest first, without writing an audit row. `actor` accepts `"operator"` or a
 * display name (or account ID); `target` accepts a display name or an account ID.
 */
export async function listAudit(
  deps: StaffDeps,
  actor: Authorized,
  input: AuditFilterInput,
): Promise<{ entries: StaffAuditEntry[]; next: string | null }> {
  const query: AuditQuery = {
    ...(input.before !== undefined && { before: input.before }),
    limit: input.limit,
    includeListed: input.includeListed,
    ...(input.room !== undefined && { targetRoom: input.room }),
    ...(input.action !== undefined && { action: input.action }),
  };
  if (input.actor !== undefined) {
    if (input.actor.toLowerCase() === "operator") {
      query.actor = "operator";
    } else {
      const account = (await deps.accounts.findAccountByName(input.actor)) ?? (await deps.accounts.getAccount(input.actor));
      if (!account) return { entries: [], next: null };
      query.actor = { accountId: account.id };
    }
  }
  if (input.target !== undefined) {
    const account = await deps.accounts.findAccountByName(input.target);
    query.targetAccount = account ? account.id : input.target;
  }
  const page = await deps.staff.listAudit(actor.ticket, query);
  return { entries: page.entries, next: page.next ? encodeAuditCursor(page.next) : null };
}

export interface StaffShipsDeps extends StaffDeps {
  ships: ShipStore;
  /** Room IDs currently boarding in any lobby's pre-selection phase. */
  boardingRooms: () => Promise<ReadonlySet<string>>;
}

/**
 * Running multiplayer ships, newest first (#433). Audited under `view_ships` (`outcome: "listed"`).
 * Reads only `ships`, `account_ships`, `accounts`, and lobby boarding state — never `GameState`.
 */
export async function listRunningShips(deps: StaffShipsDeps, actor: Authorized, language?: LobbyLanguage): Promise<StaffRunningShip[]> {
  await deps.staff.audit(actor.ticket, { outcome: "listed", detail: language ?? null });
  const [ships, boarding] = await Promise.all([deps.ships.listMultiplayer(language), deps.boardingRooms()]);
  return ships.map((s) => ({
    roomId: s.roomId,
    language: s.language,
    launchedAt: s.launchedAt,
    seats: s.seats,
    boarding: boarding.has(s.roomId),
    players: s.players,
  }));
}

/** What `GameRoom.staffRetire` answers; `retired_unread` and `unreadable` are for a room this build can't load. */
export type RoomRetireOutcome = "retired" | "retired_unread" | "unreadable" | "not_found";

export interface StaffRetireDeps extends StaffDeps {
  /** Force-ends a running multiplayer ship (`GameRoom.staffRetire`). */
  retireShip: (roomId: string, unreadable: boolean) => Promise<RoomRetireOutcome>;
  /** Lets each lobby forget a retired open ship at once. */
  recheckLobbies: () => Promise<void>;
  /** Disqualifies the retired ship's game (`SanctionStore.disqualify`). */
  sanctions: Pick<SanctionStore, "disqualify">;
}

/**
 * Force-ends a running multiplayer ship (#353). Admin-only (`retire_ship`). Every outcome is audited with `targetRoom`
 * and `detail: reason`. On success the game is disqualified (moderation.md: always, #663) and the lobbies are rechecked
 * so a boarding ship is replaced immediately. Neither can undo the retire, so a failure in them is only logged.
 */
export async function retireShipByStaff(
  deps: StaffRetireDeps,
  actor: Authorized,
  roomId: string,
  reason: string,
  unreadable = false,
): Promise<RoomRetireOutcome | "failed"> {
  let outcome: RoomRetireOutcome;
  try {
    outcome = await deps.retireShip(roomId, unreadable);
  } catch (e) {
    logWarn("retire_failed", { roomId, ...failure(e) });
    await deps.staff.audit(actor.ticket, { outcome: "failed", targetRoom: roomId, detail: reason });
    return "failed";
  }
  await deps.staff.audit(actor.ticket, { outcome, targetRoom: roomId, detail: reason });
  if (outcome === "retired" || outcome === "retired_unread") {
    try {
      await deps.sanctions.disqualify(actor.ticket, { roomId, players: null, reason });
    } catch (e) {
      logWarn("retire_disqualify_failed", { roomId, ...failure(e) });
    }
    try {
      await deps.recheckLobbies();
    } catch (e) {
      logWarn("retire_failed", { roomId, ...failure(e) });
    }
  }
  return outcome;
}

export interface StaffRetiredShipsDeps extends StaffDeps {
  games: GameStore;
}

/**
 * Staff-retired multiplayer ships (#353), newest first, for moderators to view their replays. Audited under
 * `view_ships` (`outcome: "listed"`).
 */
export async function listRetiredShips(
  deps: StaffRetiredShipsDeps,
  actor: Authorized,
  options: { before?: GamesCursor; limit?: number } = {},
): Promise<{ games: FinishedGame[]; next: string | null }> {
  await deps.staff.audit(actor.ticket, { outcome: "listed", detail: "retired" });
  const page = await deps.games.listRetired(options);
  return { games: page.games, next: page.next ? encodeCursor(page.next) : null };
}
