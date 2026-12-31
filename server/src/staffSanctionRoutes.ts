// The staff player pages' routes (#660), in the /api chain (auth.ts). Like staffRoutes.ts: each route reads the
// session, then `asStaff` (staff.ts) checks the permission against the account's current grants in D1. A refusal before
// that check (signed out, no permission, a body that doesn't parse) writes no audit row; everything after it does.
//
//   GET  /api/staff/players?q=                      find accounts by ID, current name or past name (view_sanctions; audited)
//   GET  /api/staff/players/<id>                    one account's moderation record, the dossier (view_sanctions; audited)
//   POST /api/staff/players/<id>/check-discord      whether a Discord user ID is the account's (#970; view_sanctions; audited)
//   POST /api/staff/sanctions                       issue a sanction (sanction)
//   POST /api/staff/sanctions/<id>/revoke { reason? }  lift one (sanction)
//   POST /api/staff/sanctions/<id>/retry-room       run its kick or rename on the running ship again (sanction);
//                                                    a name reset only while the account still has the reset name
//
// Rank (owner, 2026-12-09): staff issue, revoke and retry only on accounts of a lower rank than their own (`maySanction`), so
// a moderator can't act on another moderator, an admin or themselves. Refused as `outranked` (403, audited). Issuing on
// yourself is left to the store, which answers `self_sanction`.

import {
  BAN_KINDS,
  type DiscordCheckResult,
  hasPermission,
  MAX_PLAYER_MATCHES,
  MAX_PLAYER_QUERY_LENGTH,
  MAX_SANCTION_TEXT_LENGTH,
  maySanction,
  type StaffCheckDiscordResponse,
  type StaffIssueSanctionResponse,
  type StaffPlayerRecord,
  type StaffPlayerResponse,
  type StaffPlayerSearchResponse,
  type StaffRetryRoomResponse,
  type StaffRevokeSanctionResponse,
  type StaffSanction,
} from "@mush2/shared";
import type { StaffCheckDiscordRequestBody, StaffIssueSanctionRequestBody, StaffRevokeSanctionRequestBody } from "./apiSchemas.ts";
import type { CurrentSession } from "./auth.ts";
import { json, type JsonResponse } from "./http.ts";
import type { ReportStore } from "./reportStore.ts";
import { parseId } from "./sanctionRoutes.ts";
import { enforceLive, type LiveRoomDeps } from "./sanctionEnforcement.ts";
import type { SanctionStore } from "./sanctionStore.ts";
import { type Authorized, asStaff, type StaffDeps } from "./staff.ts";

export interface StaffSanctionRouteDeps extends StaffDeps {
  session: () => Promise<CurrentSession | null>;
  sanctions: SanctionStore;
  reports: ReportStore;
  live: LiveRoomDeps;
}

const cookiesOf = (session: CurrentSession | null) => (session?.renewedCookie ? [session.renewedCookie] : []);

/** A sanction's player-facing reason or staff note, or an appeal's note: trimmed and capped; null when empty. Line breaks are kept. */
export function cleanText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return raw.trim().slice(0, MAX_SANCTION_TEXT_LENGTH).trim() || null;
}

/** Whether `actor` outranks the account (`maySanction`). */
async function outranks(deps: StaffSanctionRouteDeps, actor: Authorized, accountId: string): Promise<boolean> {
  return maySanction(actor.roles, await deps.staff.roles(accountId));
}

/** `GET /api/staff/players?q=`. The search text is audited, so the log shows who looked for whom. */
export async function staffPlayerSearchRoute(
  rawQuery: string | undefined,
  deps: StaffSanctionRouteDeps,
): Promise<JsonResponse<StaffPlayerSearchResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffPlayerSearchResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_sanctions");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const query = rawQuery?.trim() ?? "";
  // i18n-ignore: API reason code
  if (!query || query.length > MAX_PLAYER_QUERY_LENGTH) return reply({ ok: false, reason: "invalid" }, 400);
  const players = await deps.accounts.searchAccounts(query, MAX_PLAYER_MATCHES);
  await deps.staff.audit(actor.ticket, { outcome: "listed", detail: `players: ${query}` });
  return reply({ ok: true, players }, 200);
}

/** Every account ID the record names (staff who issued, revoked or resolved; reporters), for the `names` map. */
function mentionedIds(record: Omit<StaffPlayerRecord, "names">): string[] {
  const ids: (string | null)[] = [];
  for (const s of record.sanctions) ids.push(s.issuedBy, s.revokedBy);
  for (const a of record.appeals) ids.push(a.resolvedBy);
  for (const d of record.disqualifications) ids.push(d.issuedBy, d.reversedBy);
  for (const r of record.reports) ids.push(r.reporterId, r.closedBy);
  return ids.filter((id): id is string => id !== null);
}

/** `GET /api/staff/players/<id>`. Reading the dossier is audited (`SanctionStore.playerDossier`). */
export async function staffPlayerRoute(rawId: string, deps: StaffSanctionRouteDeps): Promise<JsonResponse<StaffPlayerResponse, 200 | 401 | 403 | 404>> {
  const session = await deps.session();
  const reply = (r: StaffPlayerResponse, status: 200 | 401 | 403 | 404) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_sanctions");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const account = await deps.accounts.getAccount(rawId);
  if (!account) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:not_found", detail: "dossier" });
    return reply({ ok: false, reason: "not_found" }, 404);
  }
  const [staffRoles, nameHistory, activeShip, reports, dossier] = await Promise.all([
    deps.staff.roles(account.id),
    deps.accounts.nameHistory(account.id),
    deps.accounts.currentShip(account.id),
    deps.reports.againstAccount(account.id),
    deps.sanctions.playerDossier(actor.ticket, account.id),
  ]);
  const record = { ...dossier, accountId: account.id, displayName: account.displayName, createdAt: account.createdAt, staffRoles, nameHistory, activeShip, reports };
  const names = await deps.accounts.displayNames(mentionedIds(record));
  return reply({ ok: true, player: { ...record, names } }, 200);
}

/** Whether `discordId` is the Discord user ID the account signs in with. */
async function checkDiscord(deps: StaffSanctionRouteDeps, accountId: string, discordId: string): Promise<DiscordCheckResult> {
  const identities = await deps.accounts.identities(accountId);
  const discord = identities.find((identity) => identity.provider === "discord");
  if (!discord) return "not_linked";
  return discord.providerUserId === discordId ? "match" : "mismatch";
}

/**
 * `POST /api/staff/players/<id>/check-discord` (#970). Answers and audits only the result: never the account's Discord
 * ID, the entered one, or whether the entered one belongs to another account.
 */
export async function staffCheckDiscordRoute(
  accountId: string,
  body: StaffCheckDiscordRequestBody | null,
  deps: StaffSanctionRouteDeps,
): Promise<JsonResponse<StaffCheckDiscordResponse, 200 | 400 | 401 | 403 | 404>> {
  const session = await deps.session();
  const reply = (r: StaffCheckDiscordResponse, status: 200 | 400 | 401 | 403 | 404) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "view_sanctions");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const account = await deps.accounts.getAccount(accountId);
  if (!account) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:not_found", detail: "check-discord" });
    return reply({ ok: false, reason: "not_found" }, 404);
  }
  const result = await checkDiscord(deps, account.id, body.discordId);
  await deps.staff.audit(actor.ticket, { outcome: result, targetAccount: account.id, detail: "check-discord" });
  return reply({ ok: true, result }, 200);
}

/**
 * `POST /api/staff/sanctions`. A kick, a game ban with `alsoKick` and a site ban remove the player from the ship D1 says
 * they are aboard now. A kick with no ship is refused (`not_aboard`); a game ban with `alsoKick` and no ship is issued
 * without a kick. Then the running ship does its part (`enforceLive`); if it fails, the sanction stands and the answer
 * says `roomActionFailed`, for the retry route. `reportIds` are closed as upheld and linked to it (#961).
 */
export async function staffIssueSanctionRoute(
  body: StaffIssueSanctionRequestBody | null,
  deps: StaffSanctionRouteDeps,
): Promise<JsonResponse<StaffIssueSanctionResponse, 200 | 400 | 401 | 403>> {
  const session = await deps.session();
  const reply = (r: StaffIssueSanctionResponse, status: 200 | 400 | 401 | 403) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "sanction");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const { accountId, kind } = body;
  const reportIds = body.reportIds ?? [];
  // i18n-ignore: API reason code
  if (reportIds.length > 0 && !hasPermission(actor.roles ?? [], "close_reports")) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  const refuse = async (reason: "outranked" | "not_aboard" | "invalid") => {
    await deps.staff.audit(actor.ticket, { outcome: `refused:${reason}`, targetAccount: accountId, detail: kind });
    // i18n-ignore: API reason code
    return reply({ ok: false, reason }, reason === "outranked" ? 403 : 400);
  };
  if (accountId !== session.accountId && !(await outranks(deps, actor, accountId))) return refuse("outranked");
  // "Also kick" means something only for a ban; a site ban always kicks.
  if (body.alsoKick && !BAN_KINDS.includes(kind)) return refuse("invalid");
  const kicks = kind === "kick" || kind === "site_ban" || (kind === "game_ban" && body.alsoKick === true);
  const kickedRoomId = kicks ? await deps.accounts.currentShip(accountId) : null;
  if (kind === "kick" && kickedRoomId === null) return refuse("not_aboard");
  const issued = await deps.sanctions.issueSanction(actor.ticket, {
    accountId,
    kind,
    ruleCode: body.ruleCode,
    reason: cleanText(body.reason),
    staffNote: cleanText(body.staffNote),
    roomId: body.roomId?.trim() || null,
    kickedRoomId,
    durationMs: body.durationMs ?? null,
    reportIds,
  });
  if (!issued.ok) return reply({ ok: false, reason: issued.reason }, 400);
  const roomActionFailed = !(await applyLive(deps, actor, issued.sanction));
  return reply({ ok: true, sanction: issued.sanction, roomActionFailed }, 200);
}

/** Runs the sanction's part on running ships; a failure is audited. True when every room did its part. */
async function applyLive(deps: StaffSanctionRouteDeps, actor: Authorized, s: StaffSanction): Promise<boolean> {
  if (s.accountId === null) return true;
  const done = await enforceLive({ accountId: s.accountId, kind: s.kind, kickedRoomId: s.kickedRoomId, resetName: s.resetName }, deps.live);
  if (!done) await deps.staff.audit(actor.ticket, { outcome: "room_action_failed", targetAccount: s.accountId, targetRoom: s.kickedRoomId, detail: String(s.id) });
  return done;
}

/** `POST /api/staff/sanctions/<id>/revoke`. The same rank check as issuing, on the sanctioned account. */
export async function staffRevokeSanctionRoute(
  rawId: string,
  body: StaffRevokeSanctionRequestBody | null,
  deps: StaffSanctionRouteDeps,
): Promise<JsonResponse<StaffRevokeSanctionResponse, 200 | 400 | 401 | 403 | 404>> {
  const session = await deps.session();
  const reply = (r: StaffRevokeSanctionResponse, status: 200 | 400 | 401 | 403 | 404) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "sanction");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  // i18n-ignore: API reason code
  if (!body) return reply({ ok: false, reason: "invalid" }, 400);
  const id = parseId(rawId);
  const sanction = id === null ? null : await deps.sanctions.staffSanction(id, deps.now);
  if (id === null || !sanction) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:not_found", detail: rawId.slice(0, 32) });
    return reply({ ok: false, reason: "not_found" }, 404);
  }
  if (sanction.accountId !== null && !(await outranks(deps, actor, sanction.accountId))) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:outranked", targetAccount: sanction.accountId, detail: String(id) });
    // i18n-ignore: API reason code
    return reply({ ok: false, reason: "outranked" }, 403);
  }
  const outcome = await deps.sanctions.revokeSanction(actor.ticket, id, cleanText(body.reason));
  if (outcome === "revoked") return reply({ ok: true }, 200);
  return reply({ ok: false, reason: outcome }, outcome === "not_found" ? 404 : 400);
}

/**
 * `POST /api/staff/sanctions/<id>/retry-room`. Issues nothing: runs `enforceLive` again, which is safe to repeat.
 * Refused for a revoked sanction (`revoked`) and for a ban that has run out (`ended`; owner, 2026-12-09).
 */
export async function staffRetryRoomRoute(rawId: string, deps: StaffSanctionRouteDeps): Promise<JsonResponse<StaffRetryRoomResponse, 200 | 400 | 401 | 403 | 404>> {
  const session = await deps.session();
  const reply = (r: StaffRetryRoomResponse, status: 200 | 400 | 401 | 403 | 404) => json(r, status, cookiesOf(session));
  if (!session) return reply({ ok: false, reason: "signed_out" }, 401);
  const actor = await asStaff(deps, session.accountId, "sanction");
  // i18n-ignore: API reason code
  if (!actor) return reply({ ok: false, reason: "forbidden" }, 403);
  const id = parseId(rawId);
  const sanction = id === null ? null : await deps.sanctions.staffSanction(id, deps.now);
  const refusal = !sanction || sanction.accountId === null ? "not_found" : sanction.revokedAt !== null ? "revoked" : sanction.expiresAt !== null && sanction.expiresAt <= deps.now ? "ended" : null;
  if (refusal) {
    await deps.staff.audit(actor.ticket, { outcome: `refused:${refusal}`, targetAccount: sanction?.accountId ?? null, detail: `retry ${rawId.slice(0, 32)}` });
    return reply({ ok: false, reason: refusal }, refusal === "not_found" ? 404 : 400);
  }
  if (!(await outranks(deps, actor, sanction!.accountId!))) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:outranked", targetAccount: sanction!.accountId, detail: `retry ${id}` });
    // i18n-ignore: API reason code
    return reply({ ok: false, reason: "outranked" }, 403);
  }
  // A name reset never ends, so without this a retry could put the reset name back on the seat after the player
  // picked a new one. The reset itself sets the account's name, so any other current name means a rename since.
  if (sanction!.kind === "name_reset" && sanction!.resetName !== null && (await deps.accounts.getAccount(sanction!.accountId!))?.displayName !== sanction!.resetName) {
    await deps.staff.audit(actor.ticket, { outcome: "refused:renamed", targetAccount: sanction!.accountId, detail: `retry ${id}` });
    // i18n-ignore: API reason code
    return reply({ ok: false, reason: "renamed" }, 400);
  }
  const done = await applyLive(deps, actor, sanction!);
  if (done) await deps.staff.audit(actor.ticket, { outcome: "room_action_retried", targetAccount: sanction!.accountId, targetRoom: sanction!.kickedRoomId, detail: String(id) });
  return reply({ ok: true, roomActionFailed: !done }, 200);
}
