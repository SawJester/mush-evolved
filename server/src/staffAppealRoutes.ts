// The staff appeals queue (#662), in the /api chain (auth.ts), and the same commands for the operator (adminRoutes.ts).
//
//   GET  /api/staff/appeals?show=open|resolved&cursor=   one page of appeals (view_sanctions; audited)
//   POST /api/staff/appeals/<id>/resolve                 accept or reject one (resolve_appeal; audited)
//
// Who may resolve is shared's `appealBlock`: not whoever issued the sanction, not the player it is against, and only
// someone who outranks that player (owner, 2026-12-09: lifting a sanction needs that). `SanctionStore.resolveAppeal`
// checks independence again itself. The operator may resolve any appeal (owner, 2026-12-08).

import {
  appealBlock,
  type StaffAppealEntry,
  type StaffAppealsResponse,
  type StaffResolveAppealResponse,
  type StaffRole,
} from "@mush2/shared";
import type { StaffResolveAppealRequestBody } from "./apiSchemas.ts";
import type { CurrentSession } from "./auth.ts";
import { json, type JsonResponse } from "./http.ts";
import { parseId } from "./sanctionRoutes.ts";
import type { QueuedAppeal, SanctionStore } from "./sanctionStore.ts";
import { type Authorized, asStaff, type StaffDeps } from "./staff.ts";
import { cleanText } from "./staffSanctionRoutes.ts";

export interface AppealDeps extends StaffDeps {
  sanctions: SanctionStore;
}

export interface StaffAppealRouteDeps extends AppealDeps {
  session: () => Promise<CurrentSession | null>;
}

const cookiesOf = (session: CurrentSession | null) => (session?.renewedCookie ? [session.renewedCookie] : []);

/** The actor as `appealBlock` takes it: null for the operator. */
function resolverOf(actor: Authorized): { accountId: string; roles: StaffRole[] } | null {
  const { actorId } = actor.ticket;
  if (actorId === null || actor.roles === null) return null;
  return { accountId: actorId, roles: actor.roles };
}

/** The staff roles of every account the appeals are from. */
async function rolesByAccount(deps: AppealDeps, appeals: readonly QueuedAppeal[]): Promise<Map<string, StaffRole[]>> {
  const ids = new Set(appeals.map((a) => a.sanction.accountId).filter((id): id is string => id !== null));
  const entries = [...ids].map(async (id): Promise<[string, StaffRole[]]> => [id, await deps.staff.roles(id)]);
  return new Map(await Promise.all(entries));
}

export type AppealsPage = Omit<Extract<StaffAppealsResponse, { ok: true }>, "ok">;

/** One page of the queue, or null for a `show` or `cursor` that isn't valid. */
export async function listAppeals(deps: AppealDeps, actor: Authorized, rawShow: string | undefined, rawCursor: string | undefined): Promise<AppealsPage | null> {
  const show = rawShow || "open";
  if (show !== "open" && show !== "resolved") return null;
  const cursor = rawCursor ? parseId(rawCursor) : null;
  if (rawCursor && cursor === null) return null;
  const page = await deps.sanctions.listAppeals(actor.ticket, show, cursor);
  const roles = await rolesByAccount(deps, page.appeals);
  const resolver = resolverOf(actor);
  const appeals = page.appeals.map((a): StaffAppealEntry => {
    const targetRoles = roles.get(a.sanction.accountId ?? "") ?? [];
    return { ...a, blocked: a.status === "open" ? appealBlock(resolver, a.sanction, targetRoles) : null };
  });
  const mentioned = appeals.flatMap((a) => [a.accountId, a.resolvedBy, a.sanction.issuedBy]);
  const names = await deps.accounts.displayNames(mentioned.filter((id): id is string => id !== null));
  return { appeals, names, next: page.next };
}

export type ResolveAppealOutcome = "accepted" | "rejected" | "not_found" | "not_open" | "not_independent" | "outranked";

/** Resolves an appeal as `actor`. Every outcome is audited. */
export async function resolveAppeal(deps: AppealDeps, actor: Authorized, rawId: string, body: StaffResolveAppealRequestBody): Promise<ResolveAppealOutcome> {
  const id = parseId(rawId);
  const appeal = id === null ? null : await deps.sanctions.staffAppeal(id);
  const sanction = appeal && (await deps.sanctions.staffSanction(appeal.sanctionId, deps.now));
  if (id === null || !sanction) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:not_found", detail: `appeal ${rawId.slice(0, 32)}` });
    return "not_found";
  }
  const targetRoles = sanction.accountId === null ? [] : await deps.staff.roles(sanction.accountId);
  if (appealBlock(resolverOf(actor), sanction, targetRoles) === "outranked") {
    await deps.staff.audit(actor.ticket, { outcome: "refused:outranked", targetAccount: sanction.accountId, detail: `appeal ${id}` });
    return "outranked";
  }
  return deps.sanctions.resolveAppeal(actor.ticket, id, body.decision === "accept", cleanText(body.note), body.reverseDisqualifications ?? true);
}

/** `GET /api/staff/appeals`. */
export async function staffAppealsRoute(
  query: { show: string | undefined; cursor: string | undefined },
  deps: StaffAppealRouteDeps,
): Promise<JsonResponse<StaffAppealsResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffAppealsResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_sanctions");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const page = await listAppeals(deps, actor, query.show, query.cursor);
  // i18n-ignore: API reason code
  if (!page) return reply({ ok: false, reason: "invalid" }, 400);
  return reply({ ok: true, ...page }, 200);
}

const REFUSAL_STATUS = { not_found: 404, not_open: 409, not_independent: 403, outranked: 403 } as const;

/** `POST /api/staff/appeals/<id>/resolve`. */
export async function staffResolveAppealRoute(
  rawId: string,
  body: StaffResolveAppealRequestBody | null,
  deps: StaffAppealRouteDeps,
): Promise<JsonResponse<StaffResolveAppealResponse, 200 | 400 | 401 | 403 | 404 | 409>> {
  const session = await deps.session();
  const reply = (r: StaffResolveAppealResponse, status: 200 | 400 | 401 | 403 | 404 | 409) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "resolve_appeal");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const outcome = await resolveAppeal(deps, actor, rawId, body);
  if (outcome === "accepted" || outcome === "rejected") return reply({ ok: true, status: outcome }, 200);
  return reply({ ok: false, reason: outcome }, REFUSAL_STATUS[outcome]);
}
