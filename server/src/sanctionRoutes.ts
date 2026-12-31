// The player's own sanctions over the site API (#659), routed by auth.ts after its rate limits and site-ban guard.
//
//   GET  /api/sanctions/mine                  MySanctionsResponse: the caller's own sanctions, appeals and disqualifications
//   POST /api/sanctions/<id>/acknowledge       acknowledges one of the caller's own warnings
//   POST /api/sanctions/<id>/appeal { message }  appeals one of the caller's own sanctions (#662)
//
// All stay open to a site-banned account (the guard's allowlist): a banned player can read why, acknowledge and appeal.
// Nothing here names a staff member or carries a staff note (sanctionStore.ts builds the player's projection).
//
// The site-ban guard is here too: which requests a site-banned account is refused (`siteBanGuarded`).

import {
  type AcknowledgeWarningResponse,
  type AppealSanctionResponse,
  MAX_SANCTION_TEXT_LENGTH,
  type MySanctionsResponse,
  type SiteBannedResponse,
} from "@mush2/shared";
import type { AppealSanctionRequestBody } from "./apiSchemas.ts";
import type { currentSession } from "./auth.ts";
import { json, type JsonResponse } from "./http.ts";
import type { SanctionStore } from "./sanctionStore.ts";

export interface SanctionRouteDeps {
  sanctions: SanctionStore;
  now: number;
  session: () => ReturnType<typeof currentSession>;
}

const cookiesOf = (session: { renewedCookie: string | null }) => (session.renewedCookie ? [session.renewedCookie] : []);

/** `GET /api/sanctions/mine`. Only ever the caller's own: the route takes no account from the request. */
export async function mySanctionsRoute(deps: SanctionRouteDeps): Promise<JsonResponse<MySanctionsResponse, 200 | 401>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies MySanctionsResponse, 401);
  const { accountId } = session;
  const [sanctions, appeals, disqualifications] = await Promise.all([
    deps.sanctions.forPlayer(accountId),
    deps.sanctions.appealsForPlayer(accountId),
    deps.sanctions.disqualificationsForPlayer(accountId),
  ]);
  return json({ ok: true, sanctions, appeals, disqualifications } satisfies MySanctionsResponse, 200, cookiesOf(session));
}

/** A sanction id in a path: a positive whole number, else null (answered as not found). */
export function parseId(raw: string): number | null {
  if (!/^[1-9]\d{0,14}$/.test(raw)) return null;
  return Number(raw);
}

/**
 * `POST /api/sanctions/<id>/acknowledge`: `not_found` for an id that isn't one of the caller's warnings, or one already
 * acknowledged or revoked, so another account's sanction ids tell nothing.
 */
export async function acknowledgeWarningRoute(rawId: string, deps: SanctionRouteDeps): Promise<JsonResponse<AcknowledgeWarningResponse, 200 | 401 | 404>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies AcknowledgeWarningResponse, 401);
  const cookies = cookiesOf(session);
  const id = parseId(rawId);
  if (id === null || !(await deps.sanctions.acknowledgeWarning(session.accountId, id, deps.now))) {
    return json({ ok: false, reason: "not_found" } satisfies AcknowledgeWarningResponse, 404, cookies);
  }
  return json({ ok: true } satisfies AcknowledgeWarningResponse, 200, cookies);
}

/**
 * `POST /api/sanctions/<id>/appeal`: `not_found` for an id that isn't one of the caller's sanctions, so another account's
 * ids tell nothing. The message is stored as written, not chat-filtered: it may quote what the sanction is about.
 */
export async function appealSanctionRoute(
  rawId: string,
  body: AppealSanctionRequestBody | null,
  deps: SanctionRouteDeps,
): Promise<JsonResponse<AppealSanctionResponse, 200 | 400 | 401 | 404 | 409>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies AppealSanctionResponse, 401);
  const reply = (r: AppealSanctionResponse, status: 200 | 400 | 404 | 409) => json(r, status, cookiesOf(session));
  const message = body?.message.trim() ?? "";
  // i18n-ignore: API reason code
  if (!message || message.length > MAX_SANCTION_TEXT_LENGTH) return reply({ ok: false, reason: "invalid" }, 400);
  const id = parseId(rawId);
  if (id === null) return reply({ ok: false, reason: "not_found" }, 404);
  const result = await deps.sanctions.createAppeal(session.accountId, id, message, deps.now);
  if (result.ok) return reply(result, 200);
  return reply(result, result.reason === "not_found" ? 404 : 409);
}

/**
 * Mutating /api routes a site-banned account may still use (sanctions.md, "Site-ban guard"): its notices and its own
 * sanctions (acknowledging, appealing). Sign-in and logout are /auth/*, which the guard never covers. The account
 * routes of #310 (unlink, delete) join this list when they exist.
 */
const SITE_BAN_ALLOWED: readonly RegExp[] = [/^\/api\/notifications(\/|$)/, /^\/api\/sanctions(\/|$)/];

/**
 * Whether a site-banned account is refused this request (default deny): every staff route, and every other /api
 * request that isn't a read (GET or HEAD) unless allowlisted. Reads (`/api/me`, finished games, setups, replays) stay open.
 */
export function siteBanGuarded(method: string, path: string): boolean {
  if (!path.startsWith("/api/")) return false;
  if (path === "/api/staff" || path.startsWith("/api/staff/")) return true;
  if (method === "GET" || method === "HEAD") return false;
  return !SITE_BAN_ALLOWED.some((allowed) => allowed.test(path));
}

export const SITE_BANNED: SiteBannedResponse = { ok: false, error: "site_banned", reason: "site_banned" };
