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

import type { FinishedGame } from "./finishedGames.ts";
import type { LobbyLanguage } from "./lobby.ts";

/** Staff roles. The server stores them in the `grants` table's `kind` column. */
export const STAFF_ROLES = ["admin", "moderator"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === "string" && (STAFF_ROLES as readonly string[]).includes(value);
}

/** Everything a staff command can be allowed to do. Each is checked, and audited, by the server's `asStaff`. */
export const STAFF_PERMISSIONS = [
  "view_staff",
  "view_audit",
  "view_ships",
  "retire_ship",
  "grant_moderator",
  "revoke_moderator",
  "vote_revoke_admin",
  // Sanctions (#658): issuing and revoking them, resolving appeals, disqualifying games and players.
  "sanction",
  // Sanctions (#660): finding players and reading their moderation record (the dossier).
  "view_sanctions",
  "resolve_appeal",
  "disqualify",
  // The reports queue (#961): reading reports with their chat context, and closing them.
  "view_reports",
  "close_reports",
] as const;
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
    permissions: ["view_staff", "view_audit", "view_ships", "retire_ship", "grant_moderator", "revoke_moderator", "vote_revoke_admin", "sanction", "view_sanctions", "resolve_appeal", "disqualify", "view_reports", "close_reports"],
    grantedWith: null,
    revokedWith: { permission: "vote_revoke_admin", votes: ADMIN_REVOKE_VOTES },
  },
  moderator: {
    rank: 1,
    permissions: ["view_staff", "view_audit", "view_ships", "sanction", "view_sanctions", "resolve_appeal", "disqualify", "view_reports", "close_reports"],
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

/**
 * Whether staff holding `actorRoles` may sanction, or lift a sanction on, an account holding `targetRoles`: only
 * someone of a lower rank (owner, 2026-12-09), so a moderator can't act on another moderator or an admin, an admin can't
 * act on another admin, and nobody on themselves. `actorRoles` null is the operator, who may act on anyone.
 */
export function maySanction(actorRoles: readonly StaffRole[] | null, targetRoles: readonly StaffRole[]): boolean {
  return actorRoles === null || rankOf(targetRoles) < rankOf(actorRoles);
}

/** Longest reason a grant or revocation may carry. Staff-only text, never shown to players. */
export const MAX_STAFF_REASON_LENGTH = 300;

/** Default and maximum entries returned by one page of the staff audit log (#77). */
export const DEFAULT_AUDIT_PAGE = 50;
export const MAX_AUDIT_PAGE = 100;
/** Longest valid audit keyset cursor (`<at>:<id>`). */
export const MAX_AUDIT_CURSOR_LENGTH = 40;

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

/** One row of the staff audit log (#77). Never sent in a PlayerView or public route. */
export interface StaffAuditEntry {
  id: number;
  /** Actor account ID, or null when the operator acted. */
  actorId: string | null;
  /** Actor's current display name, or null for the operator. */
  actorName: string | null;
  /** The permission checked (e.g. `grant_moderator`), or `operator:<command>`. */
  action: string;
  /** Target account ID, if any. */
  targetAccount: string | null;
  /** Target account's current display name, if any. */
  targetAccountName: string | null;
  /** Target room ID, if any. */
  targetRoom: string | null;
  /** Related grant ID, if any. */
  grantId: number | null;
  outcome: string;
  detail: string | null;
  /** Unix ms. */
  at: number;
}

/** `GET /api/staff/audit`: newest-first page of audit entries. `next` is the `before` cursor for older entries, or null. */
export type StaffAuditResponse =
  | { ok: true; entries: StaffAuditEntry[]; next: string | null }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid_cursor" | "rate_limited" };

/** One player currently aboard a running ship (#433). Display name only: never role, character or seat state. */
export interface StaffRunningShipPlayer {
  accountId: string;
  displayName: string;
}

/** One running multiplayer ship, for moderators (#433). Never holds roles, character state, chat or logs. */
export interface StaffRunningShip {
  roomId: string;
  language: LobbyLanguage | null;
  /** Unix ms. */
  launchedAt: number;
  seats: number;
  /** Whether the ship is still boarding in its lobby's pre-selection phase. */
  boarding: boolean;
  /** Signed-in players currently aboard, ordered by display name. */
  players: StaffRunningShipPlayer[];
}

/** `GET /api/staff/ships`: running multiplayer ships, newest first. */
export type StaffShipsResponse =
  | { ok: true; ships: StaffRunningShip[]; deployment: string }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid_language" | "rate_limited" };

/** `POST /api/staff/ships/retire` (#353): admin-only control to force-end a running multiplayer ship. `reason` is required. */
export interface StaffRetireShipRequest {
  roomId: string;
  reason: string;
  /** The deployment's name as the admin typed it (the list's `deployment`). */
  deployment: string;
  /** Confirms retiring a ship this build can't load, with no record or replay (after `unreadable`). */
  unreadable?: true;
}

/**
 * `not_found`: no running multiplayer ship with that ID (ended, already retired, never launched, or single player).
 * `wrong_deployment`: `deployment` isn't this deployment's name (the list's `deployment`).
 * `unreadable`: the ship was saved by a build this one can't read; resent with `unreadable: true`, it is retired with
 * no record or replay (`withoutReplay`, #384).
 * `failed`: the room could not be reached or failed to persist; safe to retry.
 */
export type StaffRetireShipResponse =
  | { ok: true; withoutReplay?: true }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "wrong_deployment" | "not_found" | "unreadable" | "failed" | "rate_limited" };

/** `GET /api/staff/ships/retired` (#353): retired multiplayer ships, newest first, for staff to view their replays. */
export type StaffRetiredShipsResponse =
  | { ok: true; games: FinishedGame[]; next: string | null }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid_cursor" | "rate_limited" };
