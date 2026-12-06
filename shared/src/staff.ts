// Staff roles and permissions (#352). Commands ask whether the actor has a permission, never which role it holds:
// ROLE_TABLE below is the one place that says which role has which permission, so adding a role or moving a
// permission is an edit here, with no schema change and no change to the commands.
//
// The two roles (owner, 2026-12-06):
// - admin: the highest access the site gives an account; only operator commands (ADMIN_TOKEN, tools/src/ops/) go
//   further. Grants and revokes moderators. Admins are granted only by the operator, never by another admin; an admin
//   is revoked by the operator or by two other admins agreeing (ADMIN_REVOKE_VOTES).
// - moderator: issues violations and resolves conflicts between players. No site maintenance.
//
// Permissions for commands that don't exist yet (streamer status #350, force-ending a game #353, reading a live game's
// hidden state, retiring ships, sanctions #77) are added here with their command, by that line.
//
// Streamer status (#350) will be a grant too, but not a staff role: it must never count as staff.

/** Staff roles. The server stores them in the `grants` table's `kind` column. */
export const STAFF_ROLES = ["admin", "moderator"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

/** Everything a staff command can be allowed to do. Each is checked, and audited, by the server's `asStaff`. */
export const STAFF_PERMISSIONS = ["view_staff", "grant_moderator", "revoke_moderator", "vote_revoke_admin"] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

/** Other admins who must agree to revoke an admin from the site (owner, 2026-12-06). The operator needs no vote. */
export const ADMIN_REVOKE_VOTES = 2;

export interface RoleEntry {
  /** Higher outranks lower. Nobody grants a role at or above their own rank. */
  rank: number;
  permissions: readonly StaffPermission[];
  /** The permission that grants this role from the site; null: only the operator grants it. */
  grantedWith: StaffPermission | null;
  /** The permission that revokes it from the site, and how many holders of it must agree. */
  revokedWith: { permission: StaffPermission; votes: number };
}

export const ROLE_TABLE: Record<StaffRole, RoleEntry> = {
  admin: {
    rank: 2,
    permissions: ["view_staff", "grant_moderator", "revoke_moderator", "vote_revoke_admin"],
    grantedWith: null,
    revokedWith: { permission: "vote_revoke_admin", votes: ADMIN_REVOKE_VOTES },
  },
  moderator: {
    rank: 1,
    permissions: ["view_staff"],
    grantedWith: "grant_moderator",
    revokedWith: { permission: "revoke_moderator", votes: 1 },
  },
};

/** Every permission the roles give together. */
export function permissionsOf(roles: readonly StaffRole[]): Set<StaffPermission> {
  return new Set(roles.flatMap((r) => ROLE_TABLE[r].permissions));
}

export function hasPermission(roles: readonly StaffRole[], permission: StaffPermission): boolean {
  return roles.some((r) => ROLE_TABLE[r].permissions.includes(permission));
}

/** The highest rank among the roles; 0 for none. */
export function rankOf(roles: readonly StaffRole[]): number {
  return Math.max(0, ...roles.map((r) => ROLE_TABLE[r].rank));
}

/** Whether an account holding `roles` may grant `role` from the site: the role's permission, and a lower rank than its own. */
export function mayGrant(roles: readonly StaffRole[], role: StaffRole): boolean {
  const entry = ROLE_TABLE[role];
  return entry.grantedWith !== null && hasPermission(roles, entry.grantedWith) && entry.rank < rankOf(roles);
}

/** Longest reason a grant or revocation may carry. Staff-only text, never shown to players. */
export const MAX_STAFF_REASON_LENGTH = 300;

// ---- The staff API (server/src/staffRoutes.ts)

/** One active grant, as the staff page lists it. */
export interface StaffGrant {
  grantId: number;
  role: StaffRole;
  accountId: string;
  displayName: string;
  grantedAt: number;
  /** Who granted it; null: the operator. */
  grantedBy: string | null;
  /** For a role revoked by vote: the names of those who voted to revoke it so far. */
  revokeVotes: string[];
}

/** `GET /api/staff`: every active staff grant, highest role first. */
export type StaffListResponse =
  | { ok: true; grants: StaffGrant[] }
  | { ok: false; reason: "signed_out" | "forbidden" | "rate_limited" };

/** `POST /api/staff/grant`. */
export interface StaffGrantRequest {
  name: string;
  role: StaffRole;
  reason?: string;
}

/**
 * `forbidden`: the account may not grant this role. `no_account`: no account has that name. `self`: an account never
 * grants itself anything. `already_granted`: it holds the role already.
 */
export type StaffGrantResponse =
  | { ok: true }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "no_account" | "self" | "already_granted" | "rate_limited" };

/** `POST /api/staff/revoke`. `reason` is required. */
export interface StaffRevokeRequest {
  grantId: number;
  reason: string;
}

/**
 * `revoked`: the grant ended. Otherwise a vote was recorded and `votes` of `needed` have agreed. `not_found`: no active
 * grant with that ID. `self`: nobody revokes, or votes on, their own grant. `last_admin`: the last admin can't be
 * revoked. `already_voted`: this account voted on this grant already.
 */
export type StaffRevokeResponse =
  | { ok: true; revoked: true }
  | { ok: true; revoked: false; votes: number; needed: number }
  | {
      ok: false;
      reason: "signed_out" | "forbidden" | "invalid" | "not_found" | "self" | "last_admin" | "already_voted" | "rate_limited";
    };
