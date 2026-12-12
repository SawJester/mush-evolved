// The staff page's routes (#352), in the /api chain (auth.ts). Staff act as their signed-in account: each route reads
// the session, then `asStaff` (staff.ts) checks the permission against the account's current grants in D1 and hands
// out the ticket every staff write needs, so the audit row is never skipped.
//
//   GET  /api/staff                         every active staff grant (view_staff)
//   GET  /api/staff/audit                   staff audit log, newest first, keyset paginated (view_audit; writes no audit row)
//   GET  /api/staff/ships                   running multiplayer ships and players aboard (view_ships; audited)
//   GET  /api/staff/ships/retired           retired multiplayer ships, newest first, for moderator replay access (view_ships; audited)
//   POST /api/staff/ships/retire { roomId, reason }  force-end a running multiplayer ship (retire_ship; admin only; audited)
//   POST /api/staff/grant   { name, role, reason? }   grant a role (the role's `grantedWith` permission)
//   POST /api/staff/revoke  { grantId, reason }       revoke one, or vote to (the role's `revokedWith`)
//
// A refusal before the check (signed out, no permission) writes no audit row; everything after it does.

import {
  LOBBY_LANGUAGES,
  MAX_GAMES_PAGE,
  ROLE_TABLE,
  type LobbyLanguage,
  type StaffAuditResponse,
  type StaffGrantResponse,
  type StaffListResponse,
  type StaffPermission,
  type StaffRetiredShipsResponse,
  type StaffRetireShipResponse,
  type StaffRevokeResponse,
  type StaffRole,
  type StaffShipsResponse,
} from "@mush2/shared";
import type { StaffGrantRequestBody, StaffRetireShipRequestBody, StaffRevokeRequestBody } from "./apiSchemas.ts";
import type { CurrentSession } from "./auth.ts";
import { decodeCursor } from "./gameStore.ts";
import { json, type JsonResponse } from "./http.ts";
import {
  asStaff,
  cleanReason,
  grantRole,
  listAudit,
  listRetiredShips,
  listRunningShips,
  listStaff,
  parseAuditQuery,
  type RawAuditQuery,
  retireShipByStaff,
  revokeRole,
  type StaffDeps,
  type StaffRetiredShipsDeps,
  type StaffRetireDeps,
  type StaffShipsDeps,
} from "./staff.ts";

export interface StaffRouteDeps extends StaffDeps {
  session: () => Promise<CurrentSession | null>;
}

export interface StaffShipsRouteDeps extends StaffShipsDeps {
  session: () => Promise<CurrentSession | null>;
  /** This deployment's name (`env.DEPLOYMENT`), shown so an admin can type it to confirm a retire. */
  deployment: string;
}

export interface StaffRetireRouteDeps extends StaffRetireDeps {
  session: () => Promise<CurrentSession | null>;
  /** This deployment's name (`env.DEPLOYMENT`): a retire names it, so one typed for another deployment does nothing. */
  deployment: string;
}

export interface StaffRetiredShipsRouteDeps extends StaffRetiredShipsDeps {
  session: () => Promise<CurrentSession | null>;
}

const cookiesOf = (session: CurrentSession | null) => (session?.renewedCookie ? [session.renewedCookie] : []);

export async function staffListRoute(deps: StaffRouteDeps): Promise<JsonResponse<StaffListResponse, 200 | 401 | 403>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies StaffListResponse, 401);
  const actor = await asStaff(deps, session.accountId, "view_staff");
  if (!actor) return json({ ok: false, reason: "forbidden" } satisfies StaffListResponse, 403, cookiesOf(session));
  return json({ ok: true, grants: await listStaff(deps, actor) } satisfies StaffListResponse, 200, cookiesOf(session));
}

export async function staffAuditRoute(
  rawQuery: RawAuditQuery,
  deps: StaffRouteDeps,
): Promise<JsonResponse<StaffAuditResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffAuditResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_audit");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const query = parseAuditQuery(rawQuery);
  if (!query) return reply({ ok: false, reason: "invalid_cursor" }, 400);
  const page = await listAudit(deps, actor, query);
  return reply({ ok: true, ...page }, 200);
}

const isLobbyLanguage = (value: string): value is LobbyLanguage => (LOBBY_LANGUAGES as readonly string[]).includes(value);

export async function staffShipsRoute(
  rawLanguage: string | undefined,
  deps: StaffShipsRouteDeps,
): Promise<JsonResponse<StaffShipsResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffShipsResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_ships");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const trimmed = rawLanguage?.trim();
  let language: LobbyLanguage | undefined;
  if (trimmed) {
    if (!isLobbyLanguage(trimmed)) return reply({ ok: false, reason: "invalid_language" }, 400);
    language = trimmed;
  }
  const ships = await listRunningShips(deps, actor, language);
  return reply({ ok: true, ships, deployment: deps.deployment }, 200);
}

export async function staffRetiredShipsRoute(
  rawQuery: { before?: string | undefined; limit?: string | undefined },
  deps: StaffRetiredShipsRouteDeps,
): Promise<JsonResponse<StaffRetiredShipsResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffRetiredShipsResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_ships");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const before = rawQuery.before ? decodeCursor(rawQuery.before) : undefined;
  if (rawQuery.before && !before) return reply({ ok: false, reason: "invalid_cursor" }, 400);
  const parsedLimit = Number(rawQuery.limit);
  const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, MAX_GAMES_PAGE) : MAX_GAMES_PAGE;
  const page = await listRetiredShips(deps, actor, { ...(before && { before }), limit });
  return reply({ ok: true, ...page }, 200);
}

export async function staffRetireShipRoute(
  body: StaffRetireShipRequestBody | null,
  deps: StaffRetireRouteDeps,
): Promise<JsonResponse<StaffRetireShipResponse, 200 | 400 | 401 | 403 | 500>> {
  const session = await deps.session();
  const reply = (r: StaffRetireShipResponse, status: 200 | 400 | 401 | 403 | 500) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "retire_ship");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const reason = cleanReason(body?.reason);
  // i18n-ignore: API reason code
  if (!body || !reason) return reply({ ok: false, reason: "invalid" }, 400);
  // i18n-ignore: API reason code
  if (body.deployment.trim() !== deps.deployment) return reply({ ok: false, reason: "wrong_deployment" }, 400);
  const outcome = await retireShipByStaff(deps, actor, body.roomId, reason, body.unreadable === true);
  if (outcome === "retired") return reply({ ok: true }, 200);
  if (outcome === "retired_unread") return reply({ ok: true, withoutReplay: true }, 200);
  return reply({ ok: false, reason: outcome }, outcome === "failed" ? 500 : 400);
}

export async function staffGrantRoute(
  body: StaffGrantRequestBody | null,
  deps: StaffRouteDeps,
): Promise<JsonResponse<StaffGrantResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffGrantResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const role: StaffRole = body.role;
  const permission = ROLE_TABLE[role].grantedWith;
  const actor = permission && (await asStaff(deps, session.accountId, permission));
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const outcome = await grantRole(deps, actor, role, body.name, cleanReason(body.reason));
  if (outcome === "granted") return reply({ ok: true }, 200);
  return reply({ ok: false, reason: outcome }, outcome === "forbidden" ? 403 : 400);
}

export async function staffRevokeRoute(
  body: StaffRevokeRequestBody | null,
  deps: StaffRouteDeps,
): Promise<JsonResponse<StaffRevokeResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffRevokeResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const reason = cleanReason(body?.reason);
  // i18n-ignore: API reason code
  if (!body || !reason) return reply({ ok: false, reason: "invalid" }, 400);
  // The permission depends on the grant's role. A grant that isn't there is checked against view_staff, so someone who
  // isn't staff learns nothing about which grant IDs exist.
  const grant = await deps.staff.findGrant(body.grantId);
  const entry = grant ? ROLE_TABLE[grant.kind as StaffRole] : undefined;
  const permission: StaffPermission = entry ? entry.revokedWith.permission : "view_staff";
  const actor = await asStaff(deps, session.accountId, permission);
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const outcome = await revokeRole(deps, actor, body.grantId, reason);
  if ("refused" in outcome) return reply({ ok: false, reason: outcome.refused }, outcome.refused === "forbidden" ? 403 : 400);
  return reply({ ok: true, ...outcome }, 200);
}
