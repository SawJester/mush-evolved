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
  hasPermission,
  mayGrant,
  MAX_STAFF_REASON_LENGTH,
  ROLE_TABLE,
  type StaffGrant,
  type StaffPermission,
  type StaffRole,
} from "@mush2/shared";
import type { AccountStore } from "./accountStore.ts";
import { type AuditTicket, issueTicket, type StaffStore } from "./staffStore.ts";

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
