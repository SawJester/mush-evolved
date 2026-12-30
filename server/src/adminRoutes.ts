// Operator routes under /admin/, called by tools in tools/src/ops/ (docs/ops/config.md, `ADMIN_TOKEN`):
//
//   POST /admin/retire-ships                        `npm run retire-ships`: retires every running ship in the deployment
//                                                   (`GameRoom.retire`) without a deploy or a STATE_VERSION bump
//   GET  /admin/staff                               `npm run staff`: every active staff grant (#352)
//   GET  /admin/staff/audit                         `npm run staff audit`: staff audit log (#77; writes no audit row)
//   POST /admin/staff/grant  { name, role, reason? }  grants a role; the only way an admin is made
//   POST /admin/staff/revoke { name, role, reason }   revokes one at once, with no vote (never the last admin)
//   GET  /admin/staff/appeals?show=&cursor=         `npm run staff appeals`: one page of appeals (#662)
//   POST /admin/staff/appeals/<id>/resolve { decision, note?, reverseDisqualifications? }
//                                                   `npm run staff resolve-appeal`: the break-glass fallback for an appeal no
//                                                   other moderator can resolve (owner, 2026-12-08)
//
//   POST /admin/test-errors  { count?, throw?, level? }  logs `count` (1-20, default 1) `test_error` lines (or
//                                                   `test_warning` lines at warn level with `level: "warn"`), then throws
//                                                   an uncaught exception if `throw` is true: tries the alerts (#432)
//
// The staff routes run the same commands as the staff page (staff.ts), as the operator: audited with a null actor.
//
// A deployment without the `ADMIN_TOKEN` secret has no /admin/ routes at all (404), so setting it is what turns them
// on. `/admin/retire-ships` answers room IDs and counts only; `/admin/staff*` answers staff grants, outcomes and appeals.

import { isStaffRole } from "@mush2/shared";
import { parseStaffResolveAppeal } from "./apiSchemas.ts";
import { readJsonBody } from "./http.ts";
import type { SanctionStore } from "./sanctionStore.ts";
import type { ShipStore } from "./shipStore.ts";
import { asOperator, cleanReason, grantRole, listAudit, listStaff, parseAuditQuery, revokeRole, type StaffDeps } from "./staff.ts";
import { type AppealDeps, listAppeals, resolveAppeal } from "./staffAppealRoutes.ts";
import { failure, logError, logWarn } from "./log.ts";

/**
 * Bearer token for /admin/ routes; a secret, set only where the operator wants them (`npm run retire-ships -- --init`).
 * Not declared on Env: `wrangler types` generates it (as required) from a local .dev.vars when present, like MODEL_API_KEY in model.ts.
 */
type AdminEnv = { ADMIN_TOKEN?: string };

export interface RetireResult {
  retired: string[];
  /** Asked, but not running (ended, never launched, already retired). */
  skipped: string[];
  /** The room couldn't be asked or its D1 writes failed, with the error (as `failure` logs it); running it again tries these again. */
  failed: { roomId: string; errorName: string; message?: string }[];
}

export interface AdminDeps {
  ships: ShipStore;
  /** Each lobby's open ship, which may have no running-ships row yet. */
  openRooms: () => Promise<string[]>;
  retire: (roomId: string) => Promise<boolean>;
  /** Lets each lobby forget a retired open ship at once. */
  recheckLobbies: () => Promise<void>;
  staff: StaffDeps;
  sanctions: SanctionStore;
}

/** Retires every running ship: those with a running-ships row and each lobby's open ship. */
export async function retireShips(deps: AdminDeps): Promise<RetireResult> {
  const rooms = new Set([...(await deps.ships.roomIds()), ...(await deps.openRooms())]);
  const result: RetireResult = { retired: [], skipped: [], failed: [] };
  for (const roomId of rooms) {
    try {
      (await deps.retire(roomId) ? result.retired : result.skipped).push(roomId);
    } catch (e) {
      const why = failure(e);
      logWarn("retire_failed", { roomId, ...why });
      result.failed.push({ roomId, errorName: why.errorName ?? "unknown", ...(why.message !== undefined && { message: why.message }) });
    }
  }
  await deps.recheckLobbies();
  return result;
}

/** Equal in time whatever the inputs: both are hashed first, so length and prefix say nothing. */
async function sameToken(given: string, expected: string): Promise<boolean> {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** Answers /admin/ requests; null for any other path. */
export async function handleAdmin(request: Request, env: AdminEnv, deps: () => AdminDeps): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith("/admin/")) return null;
  const expected = env.ADMIN_TOKEN;
  if (!expected) return new Response("Not found", { status: 404 });
  const given = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!given || !(await sameToken(given, expected))) return new Response("Unauthorized", { status: 401 });
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const appealId = pathname.match(RESOLVE_APPEAL)?.[1];
  const route = appealId === undefined ? ADMIN_ROUTES[pathname] : "POST";
  if (!route) return new Response("Not found", { status: 404 });
  if (request.method !== route) return new Response("Method not allowed", { status: 405, headers: { Allow: route } });
  if (pathname === "/admin/retire-ships") return reply(await retireShips(deps()));
  if (pathname === "/admin/test-errors") return testErrors(request, reply);
  const { staff, sanctions } = deps();
  if (appealId !== undefined) return resolveAppealRoute(appealId, request, { ...staff, sanctions }, reply);
  if (pathname === "/admin/staff/appeals") return appealsRoute(request, { ...staff, sanctions }, reply);
  return staffRoute(pathname, request, staff, reply);
}

const RESOLVE_APPEAL = /^\/admin\/staff\/appeals\/([^/]+)\/resolve$/;
/** A resolution's note, up to 1000 characters of any script. */
const MAX_RESOLVE_BODY = 8192;

async function appealsRoute(request: Request, deps: AppealDeps, reply: (body: unknown, status?: number) => Response): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const page = await listAppeals(deps, asOperator(deps, "appeals"), params.get("show") ?? undefined, params.get("cursor") ?? undefined);
  // i18n-ignore: API error code
  return page ? reply(page) : reply({ error: "invalid" }, 400);
}

/** The operator resolves an appeal: any appeal, audited with a null actor. */
async function resolveAppealRoute(id: string, request: Request, deps: AppealDeps, reply: (body: unknown, status?: number) => Response): Promise<Response> {
  const body = parseStaffResolveAppeal(await readJsonBody(request, MAX_RESOLVE_BODY));
  // i18n-ignore: API error code
  if (!body) return reply({ error: "invalid" }, 400);
  const outcome = await resolveAppeal(deps, asOperator(deps, "resolve_appeal"), id, body);
  return reply({ outcome }, outcome === "accepted" || outcome === "rejected" ? 200 : 400);
}

const ADMIN_ROUTES: Record<string, "GET" | "POST"> = {
  "/admin/retire-ships": "POST",
  "/admin/staff": "GET",
  "/admin/staff/audit": "GET",
  "/admin/staff/appeals": "GET",
  "/admin/staff/grant": "POST",
  "/admin/staff/revoke": "POST",
  "/admin/test-errors": "POST",
};

/** A deliberate error spike for trying the alerts (#432, docs/ops/observability.md): no game, account or room touched. */
async function testErrors(request: Request, reply: (body: unknown, status?: number) => Response): Promise<Response> {
  const body = (await readJsonBody(request, 256)) as { count?: unknown; throw?: unknown; level?: unknown } | undefined;
  const count = body?.count ?? 1;
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 20) return reply({ error: "invalid_count" }, 400);
  const level = body?.level ?? "error";
  if (level !== "error" && level !== "warn") return reply({ error: "invalid_level" }, 400);
  for (let attempt = 1; attempt <= count; attempt++) {
    if (level === "warn") logWarn("test_warning", { attempt });
    else logError("test_error", { attempt });
  }
  // Uncaught on purpose: the Tail Worker forwards its name only.
  if (body?.throw === true) throw new Error("test_exception");
  return reply({ logged: count });
}

/** The operator's staff commands. The body is `{ name, role, reason }`; answers carry display names and outcomes. */
async function staffRoute(pathname: string, request: Request, deps: StaffDeps, reply: (body: unknown, status?: number) => Response): Promise<Response> {
  if (pathname === "/admin/staff") return reply({ grants: await listStaff(deps, asOperator(deps, "list")) });
  if (pathname === "/admin/staff/audit") {
    const params = new URL(request.url).searchParams;
    const query = parseAuditQuery({
      before: params.get("before") ?? undefined,
      limit: params.get("limit") ?? undefined,
      actor: params.get("actor") ?? undefined,
      target: params.get("target") ?? undefined,
      room: params.get("room") ?? undefined,
      action: params.get("action") ?? undefined,
      includeListed: params.get("includeListed") ?? undefined,
    });
    if (!query) return reply({ error: "invalid_cursor" }, 400);
    return reply(await listAudit(deps, asOperator(deps, "audit"), query));
  }
  const body = (await readJsonBody(request, 2048)) as { name?: unknown; role?: unknown; reason?: unknown } | undefined;
  const name = typeof body?.name === "string" ? body.name : null;
  const role = body?.role;
  if (!name || !isStaffRole(role)) return reply({ error: "invalid" }, 400);
  if (pathname === "/admin/staff/grant") {
    const outcome = await grantRole(deps, asOperator(deps, "grant"), role, name, cleanReason(body?.reason));
    return reply({ outcome }, outcome === "granted" ? 200 : 400);
  }
  const reason = cleanReason(body?.reason);
  if (!reason) return reply({ error: "invalid" }, 400);
  const account = await deps.accounts.findAccountByName(name);
  const grant = account && (await deps.staff.findActive(account.id, role));
  const actor = asOperator(deps, "revoke");
  if (!grant) {
    await deps.staff.audit(actor.ticket, { outcome: "not_found", targetAccount: account?.id ?? null, detail: `${role}: ${reason}` });
    return reply({ outcome: "not_found" }, 400);
  }
  const outcome = await revokeRole(deps, actor, grant.id, reason);
  return "refused" in outcome ? reply({ outcome: outcome.refused }, 400) : reply({ outcome: "revoked" });
}
