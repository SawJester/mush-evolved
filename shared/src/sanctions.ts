// Sanctions (#658; docs/plans/sanctions.md, docs/plans/moderation.md): the kinds, forgiveness, an account's standing, and the advisory next step. Pure: the server's SanctionStore
// (server/src/sanctionStore.ts) reads the rows from D1 and asks these functions what they mean.
//
// Nothing here goes in a PlayerView, a game socket, the record or a replay. Which staff member issued, revoked or
// resolved something, and the internal staff note, never reach a player: the player-facing shapes below have no field
// for them.

import type { StaffReportEntry } from "./reportQueue.ts";
import type { CharacterId } from "./characters.ts";
import { maySanction, type StaffRole } from "./staff.ts";
import type { PlayerId } from "./types.ts";

/** Every sanction kind. There is no mute (owner, 2026-12-05). A ban that also kicks is one game_ban/site_ban with a kicked room. */
export const SANCTION_KINDS = ["warning", "inactivity_warning", "name_reset", "game_ban", "site_ban", "kick"] as const;
export type SanctionKind = (typeof SANCTION_KINDS)[number];

export function isSanctionKind(value: unknown): value is SanctionKind {
  return typeof value === "string" && (SANCTION_KINDS as readonly string[]).includes(value);
}

/** Kinds the player must acknowledge before playing again (moderation.md, "Responses"). */
export const WARNING_KINDS: readonly SanctionKind[] = ["warning", "inactivity_warning"];
/** Kinds with a duration (`expiresAt`; null is permanent). */
export const BAN_KINDS: readonly SanctionKind[] = ["game_ban", "site_ban"];

const DAY_MS = 24 * 60 * 60 * 1000;

/** After this long a violation is forgiven: it stays in the history but no longer counts toward the next step. Default 4 years (owner, 2026-12-05). */
export const FORGIVENESS_PERIOD_MS = 4 * 365 * DAY_MS;

/** What the pure functions need from a sanction row. */
export interface SanctionFacts {
  id: number;
  kind: SanctionKind;
  issuedAt: number;
  /** Bans: null is permanent. Other kinds: null. */
  expiresAt: number | null;
  acknowledgedAt: number | null;
  revokedAt: number | null;
  /** The game the violation happened in, if any. */
  roomId: string | null;
}

const isBan = (s: SanctionFacts) => BAN_KINDS.includes(s.kind);

/** Whether a ban is in force at `now`: not revoked, and permanent or not yet expired. */
export function isActiveBan(s: SanctionFacts, now: number): boolean {
  return isBan(s) && s.revokedAt === null && (s.expiresAt === null || s.expiresAt > now);
}

/**
 * Whether the sanction is forgiven at `now`: `period` has passed since it was issued. A ban still in force is never
 * forgiven (so a permanent one never is). The period is read at call time, so changing it applies to every record.
 */
export function isForgiven(s: SanctionFacts, now: number, period = FORGIVENESS_PERIOD_MS): boolean {
  if (isActiveBan(s, now)) return false;
  return now - s.issuedAt >= period;
}

/** An active ban as standing reports it. `until` null: permanent. */
export interface ActiveBan {
  sanctionId: number;
  until: number | null;
}

/**
 * What an account may do now. `status` is the most severe block (site ban, then game ban, then a warning to
 * acknowledge); the three fields are each reported, because each gates different things (sanctions.md, decision 2).
 */
export interface Standing {
  status: "ok" | "unacknowledged_warning" | "game_ban" | "site_ban";
  siteBan: ActiveBan | null;
  gameBan: ActiveBan | null;
  /** The oldest unrevoked, unacknowledged warning. */
  unacknowledgedWarning: { sanctionId: number } | null;
}

/** Of several active bans, the one that lasts longest: a permanent one, else the latest expiry. */
function longest(bans: SanctionFacts[]): ActiveBan | null {
  let best: SanctionFacts | null = null;
  for (const b of bans) {
    if (!best) best = b;
    else if (best.expiresAt !== null && (b.expiresAt === null || b.expiresAt > best.expiresAt)) best = b;
  }
  return best && { sanctionId: best.id, until: best.expiresAt };
}

export function computeStanding(sanctions: readonly SanctionFacts[], now: number): Standing {
  const active = sanctions.filter((s) => isActiveBan(s, now));
  const siteBan = longest(active.filter((s) => s.kind === "site_ban"));
  const gameBan = longest(active.filter((s) => s.kind === "game_ban"));
  const warning = sanctions
    .filter((s) => WARNING_KINDS.includes(s.kind) && s.revokedAt === null && s.acknowledgedAt === null)
    .sort((a, b) => a.issuedAt - b.issuedAt || a.id - b.id)[0];
  const unacknowledgedWarning = warning ? { sanctionId: warning.id } : null;
  const status = siteBan ? "site_ban" : gameBan ? "game_ban" : unacknowledgedWarning ? "unacknowledged_warning" : "ok";
  return { status, siteBan, gameBan, unacknowledgedWarning };
}

/** A step on the advisory ladder. A ban's `durationMs` null is permanent. */
export type SuggestedSanction = { kind: "warning" } | { kind: "game_ban"; durationMs: number | null };

/** The starting ladder (owner, 2026-12-08): warning, 1-day, 7-day and 30-day game bans, then a permanent ban. */
export const ESCALATION_LADDER: readonly SuggestedSanction[] = [
  { kind: "warning" },
  { kind: "game_ban", durationMs: DAY_MS },
  { kind: "game_ban", durationMs: 7 * DAY_MS },
  { kind: "game_ban", durationMs: 30 * DAY_MS },
  { kind: "game_ban", durationMs: null },
];

/** Inactivity-warned games that don't count as a violation; the next one, and each after it, does (moderation.md). */
export const FREE_INACTIVITY_GAMES = 2;

/**
 * How many unforgiven, unrevoked violations the history holds. Warnings and bans count one each (a ban that also kicked
 * is one row, so one violation). A standalone name reset or kick doesn't count. Inactivity warnings count per game:
 * the first FREE_INACTIVITY_GAMES games don't, each later one does.
 */
export function countViolations(sanctions: readonly SanctionFacts[], now: number, period = FORGIVENESS_PERIOD_MS): number {
  const counted = sanctions.filter((s) => s.revokedAt === null && !isForgiven(s, now, period));
  const violations = counted.filter((s) => s.kind === "warning" || isBan(s)).length;
  return violations + Math.max(0, inactivityGames(sanctions, now, period) - FREE_INACTIVITY_GAMES);
}

/**
 * How many distinct games hold an unforgiven, unrevoked inactivity warning (one without a game counts as its own).
 * Above FREE_INACTIVITY_GAMES, each one is a violation: staff see it highlighted (#660).
 */
export function inactivityGames(sanctions: readonly SanctionFacts[], now: number, period = FORGIVENESS_PERIOD_MS): number {
  const counted = sanctions.filter((s) => s.kind === "inactivity_warning" && s.revokedAt === null && !isForgiven(s, now, period));
  return new Set(counted.map((s) => s.roomId ?? `#${s.id}`)).size;
}

/** The advisory next step from the history (moderators may always choose otherwise). */
export function suggestNextSanction(sanctions: readonly SanctionFacts[], now: number, period = FORGIVENESS_PERIOD_MS): SuggestedSanction {
  const n = countViolations(sanctions, now, period);
  return ESCALATION_LADDER[Math.min(n, ESCALATION_LADDER.length - 1)]!;
}

/**
 * Words a name reset picks from (`<Word><number>`). Plain nouns that pass the name filter. Placeholder list until the
 * owner picks one.
 */
export const RESET_NAME_WORDS = ["Comet", "Orbit", "Nova", "Pulsar", "Quasar", "Nebula", "Meteor", "Galaxy", "Planet", "Rocket", "Signal", "Vector", "Beacon", "Anchor", "Harbor", "Falcon", "Heron", "Otter", "Maple", "Cedar"] as const;

/** Numbers after the word: 1000 to 9999, so names look alike in length and rarely collide. */
const RESET_NUMBER_MIN = 1000;
const RESET_NUMBER_SPAN = 9000;

/** A random reset name. `random` returns [0, 1) (Math.random on the server; a fixed one in tests). */
export function pickRandomDisplayName(random: () => number, words: readonly string[] = RESET_NAME_WORDS): string {
  const word = words[Math.floor(random() * words.length)]!;
  return `${word}${RESET_NUMBER_MIN + Math.floor(random() * RESET_NUMBER_SPAN)}`;
}

/** Most a sanction's player-facing reason, internal note, appeal message or resolution note may hold. */
export const MAX_SANCTION_TEXT_LENGTH = 1000;

// ---- Notices (#22). The player sees the rule and reason, never who acted or the staff note.

/** A sanction was issued against the player. */
export interface SanctionNoticeParams {
  sanctionId: number;
  sanctionKind: SanctionKind;
  ruleCode: string;
  reason: string | null;
  /** Bans: when it ends; null is permanent (or not a ban). */
  expiresAt: number | null;
  /** A name reset's new name. */
  resetName: string | null;
  /** Whether the player was kicked from a game. */
  kicked: boolean;
}

/** A sanction against the player was lifted. */
export interface SanctionRevokedParams {
  sanctionId: number;
  sanctionKind: SanctionKind;
  /** Lifted by accepting the player's appeal. */
  viaAppeal: boolean;
}

/** The player's appeal was rejected. */
export interface AppealRejectedParams {
  sanctionId: number;
  sanctionKind: SanctionKind;
}

/** The player was disqualified from a finished game (#663): its stats and glory don't count for them. */
export interface DisqualificationIssuedParams {
  roomId: string;
  ruleCode: string | null;
  reason: string | null;
}

/** The player's disqualification from a game was reversed. */
export interface DisqualificationReversedParams {
  roomId: string;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const hasOnly = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every((k) => keys.includes(k));
const isId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const isTime = (v: unknown): v is number | null => v === null || (typeof v === "number" && Number.isSafeInteger(v));
const isText = (v: unknown): v is string | null => v === null || typeof v === "string";

export function readSanctionNotice(v: unknown): SanctionNoticeParams | null {
  const keys = ["sanctionId", "sanctionKind", "ruleCode", "reason", "expiresAt", "resetName", "kicked"];
  if (!isRecord(v) || !hasOnly(v, keys)) return null;
  const { sanctionId, sanctionKind, ruleCode, reason, expiresAt, resetName, kicked } = v;
  if (!isId(sanctionId) || !isSanctionKind(sanctionKind) || typeof ruleCode !== "string" || !isText(reason) || !isTime(expiresAt) || !isText(resetName) || typeof kicked !== "boolean") return null;
  return { sanctionId, sanctionKind, ruleCode, reason, expiresAt, resetName, kicked };
}

export function readSanctionRevoked(v: unknown): SanctionRevokedParams | null {
  if (!isRecord(v) || !hasOnly(v, ["sanctionId", "sanctionKind", "viaAppeal"])) return null;
  const { sanctionId, sanctionKind, viaAppeal } = v;
  if (!isId(sanctionId) || !isSanctionKind(sanctionKind) || typeof viaAppeal !== "boolean") return null;
  return { sanctionId, sanctionKind, viaAppeal };
}

export function readAppealRejected(v: unknown): AppealRejectedParams | null {
  if (!isRecord(v) || !hasOnly(v, ["sanctionId", "sanctionKind"])) return null;
  const { sanctionId, sanctionKind } = v;
  if (!isId(sanctionId) || !isSanctionKind(sanctionKind)) return null;
  return { sanctionId, sanctionKind };
}

export function readDisqualificationIssued(v: unknown): DisqualificationIssuedParams | null {
  if (!isRecord(v) || !hasOnly(v, ["roomId", "ruleCode", "reason"])) return null;
  const { roomId, ruleCode, reason } = v;
  if (typeof roomId !== "string" || !isText(ruleCode) || !isText(reason)) return null;
  return { roomId, ruleCode, reason };
}

export function readDisqualificationReversed(v: unknown): DisqualificationReversedParams | null {
  if (!isRecord(v) || !hasOnly(v, ["roomId"])) return null;
  const { roomId } = v;
  if (typeof roomId !== "string") return null;
  return { roomId };
}

// ---- Records as the server hands them out.

/** A sanction as its own player sees it: no staff member, no staff note. */
export interface PlayerSanction {
  id: number;
  kind: SanctionKind;
  ruleCode: string;
  reason: string | null;
  issuedAt: number;
  expiresAt: number | null;
  acknowledgedAt: number | null;
  revokedAt: number | null;
  resetName: string | null;
  kicked: boolean;
}

/** A sanction as staff see it. */
export interface StaffSanction extends PlayerSanction {
  accountId: string | null;
  staffNote: string | null;
  roomId: string | null;
  kickedRoomId: string | null;
  /** Null: the operator. */
  issuedBy: string | null;
  revokedBy: string | null;
  revokeReason: string | null;
  revokedViaAppealId: number | null;
  /** Forgiven at the time it was read: still shown, no longer counted. */
  forgiven: boolean;
}

/** `closed`: the sanction was revoked directly while the appeal was open, so there is nothing left to decide. */
export const APPEAL_STATUSES = ["open", "accepted", "rejected", "closed"] as const;
export type AppealStatus = (typeof APPEAL_STATUSES)[number];

/** After a rejected appeal, the player waits this long before appealing the same sanction again (owner, 2026-12-08). */
export const APPEAL_COOLDOWN_MS = 7 * DAY_MS;

/** An appeal as staff see it. */
export interface StaffAppeal {
  id: number;
  sanctionId: number;
  accountId: string | null;
  message: string;
  status: AppealStatus;
  createdAt: number;
  resolvedBy: string | null;
  resolvedAt: number | null;
  resolutionNote: string | null;
}

/** What the pure appeal functions need from an appeal. */
export type AppealFacts = Pick<StaffAppeal, "sanctionId" | "status" | "resolvedAt">;

/**
 * When the player may appeal the sanction again, while a rejected appeal of it still holds them back (owner,
 * 2026-12-08); null once they may, or if none was rejected.
 */
export function appealCooldownUntil(appeals: readonly AppealFacts[], sanctionId: number, now: number): number | null {
  const rejections = appeals.filter((a) => a.sanctionId === sanctionId && a.status === "rejected");
  const lastRejectedAt = Math.max(0, ...rejections.map((a) => a.resolvedAt ?? 0));
  if (lastRejectedAt === 0) return null;
  const until = lastRejectedAt + APPEAL_COOLDOWN_MS;
  return now < until ? until : null;
}

/**
 * Why a staff member may not resolve an appeal. `not_independent`: they issued the sanction, or it is against them.
 * `outranked`: the player ranks at or above them, so they couldn't lift the sanction either (`maySanction`).
 */
export type AppealBlock = "not_independent" | "outranked";

/** `actor` null is the operator, the break-glass fallback (owner, 2026-12-08), who may resolve any appeal. */
export function appealBlock(
  actor: { accountId: string; roles: readonly StaffRole[] } | null,
  sanction: Pick<StaffSanction, "issuedBy" | "accountId">,
  targetRoles: readonly StaffRole[],
): AppealBlock | null {
  if (actor === null) return null;
  if (actor.accountId === sanction.issuedBy || actor.accountId === sanction.accountId) return "not_independent";
  return maySanction(actor.roles, targetRoles) ? null : "outranked";
}

/** A disqualification as staff see it. `seat` null: the whole game. */
export interface StaffDisqualification {
  id: number;
  roomId: string;
  seat: string | null;
  accountId: string | null;
  sanctionId: number | null;
  ruleCode: string | null;
  reason: string | null;
  issuedBy: string | null;
  issuedAt: number;
  reversedAt: number | null;
  reversedBy: string | null;
  reverseReason: string | null;
}

/** Everything staff see about one account's record. */
export interface PlayerDossier {
  sanctions: StaffSanction[];
  appeals: StaffAppeal[];
  disqualifications: StaffDisqualification[];
  standing: Standing;
  suggestion: SuggestedSanction;
  /** `inactivityGames`: above FREE_INACTIVITY_GAMES, inactivity counts toward the suggestion. */
  inactivityGames: number;
}

// ---- Disqualifications (#663): GET /api/staff/games/<id>/disqualifications, POST /api/staff/disqualifications and
// POST /api/staff/disqualifications/<id>/reverse. Only finished multiplayer games.

/** Most players one disqualification command names: a full ship. */
export const MAX_DISQUALIFIED_SEATS = 16;

/** A player of a finished game, as staff pick them. */
export interface StaffGamePlayer {
  seat: PlayerId;
  accountId: string;
  /** The character they ended in. */
  character: CharacterId;
  /** The caller may not disqualify them, or reverse it: they rank at or above the caller (`maySanction`). */
  outranked: boolean;
}

/** A sanction on one of the game's players that a disqualification can be linked to: any that isn't lifted, an ended ban included. */
export interface DisqualificationSanction {
  sanctionId: number;
  accountId: string;
  kind: SanctionKind;
  issuedAt: number;
}

/** What staff see of a finished game's disqualifications, reversed ones included, newest first. `names`: as in the dossier. */
export interface StaffGameRecord {
  roomId: string;
  endedAt: number;
  /** Staff retired the ship (#353): its whole-game disqualification can't be reversed. */
  retired: boolean;
  players: StaffGamePlayer[];
  disqualifications: StaffDisqualification[];
  sanctions: DisqualificationSanction[];
  names: Record<string, string>;
}

/** `not_found`: no finished multiplayer game with that ID (one that just ended may take a moment to be listed). */
export type StaffGameResponse =
  | { ok: true; game: StaffGameRecord }
  | { ok: false; reason: "signed_out" | "forbidden" | "not_found" | "rate_limited" };

/**
 * `POST /api/staff/disqualifications`: the players in `seats`, or the whole game without it. `sanctionId`: a sanction
 * that isn't lifted on one of the game's players, or on the one player named by `seats`; accepting an appeal of it can
 * reverse this.
 * `reason` is shown to a disqualified player; a whole game's is only ever shown to staff.
 */
export interface StaffDisqualifyRequest {
  roomId: string;
  seats?: string[];
  sanctionId?: number;
  ruleCode?: string;
  reason?: string;
}

export const DISQUALIFY_REFUSALS = ["invalid", "not_found", "outranked", "already_disqualified", "invalid_sanction"] as const;
export type DisqualifyRefusal = (typeof DISQUALIFY_REFUSALS)[number];

/** `already_disqualified`: the game, or any player named, is already; nothing was changed. */
export type StaffDisqualifyResponse =
  | { ok: true; ids: number[] }
  | { ok: false; reason: "signed_out" | "forbidden" | "rate_limited" | DisqualifyRefusal };

/** `POST /api/staff/disqualifications/<id>/reverse`. `reason` is staff only. */
export interface StaffReverseDisqualificationRequest {
  reason?: string;
}

export type StaffReverseDisqualificationResponse =
  | { ok: true }
  | {
      ok: false;
      /** `retired_ship`: the whole game of a ship staff retired; it had no real ending, so it stays disqualified. */
      reason: "signed_out" | "forbidden" | "invalid" | "outranked" | "not_found" | "already_reversed" | "retired_ship" | "rate_limited";
    };

// ---- The staff player pages (#660): GET /api/staff/players, GET /api/staff/players/<id>, and the sanction commands.

/** Most matches one player search returns. */
export const MAX_PLAYER_MATCHES = 20;
/** Longest search text accepted. */
export const MAX_PLAYER_QUERY_LENGTH = 64;

/** One account a staff search found. `pastName`: the earlier name that matched, when the current one didn't. */
export interface StaffPlayerMatch {
  accountId: string;
  displayName: string;
  pastName: string | null;
}

/** `GET /api/staff/players?q=`: by account ID, by the start of a current name, or by the start of a past name. */
export type StaffPlayerSearchResponse =
  | { ok: true; players: StaffPlayerMatch[] }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "rate_limited" };

/** One rename in the account's history. */
export interface StaffNameChange {
  oldName: string;
  newName: string;
  at: number;
}

/**
 * Everything the staff dossier page shows about one account. `names` maps every account ID the record mentions (who
 * issued, revoked, resolved or reported) to its current display name.
 */
export interface StaffPlayerRecord extends PlayerDossier {
  accountId: string;
  displayName: string;
  createdAt: number;
  staffRoles: StaffRole[];
  nameHistory: StaffNameChange[];
  /** The multiplayer ship the account is aboard, if any. */
  activeShip: string | null;
  reports: StaffReportEntry[];
  names: Record<string, string>;
}

/** `GET /api/staff/players/<id>`. `not_found`: no account with that ID (only ever told to staff). */
export type StaffPlayerResponse =
  | { ok: true; player: StaffPlayerRecord }
  | { ok: false; reason: "signed_out" | "forbidden" | "not_found" | "rate_limited" };

/**
 * `POST /api/staff/sanctions`. `alsoKick`: a game ban also removes the player from the ship they are aboard. A kick
 * removes them from it; a site ban always does. `durationMs`: bans only, omitted or null for permanent. `roomId`: the
 * game the violation happened in, if any. `reportIds`: reports against the account that this sanction answers (#961):
 * open ones are closed as upheld and linked to it, upheld ones are only linked.
 */
export interface StaffIssueSanctionRequest {
  accountId: string;
  kind: SanctionKind;
  ruleCode: string;
  reason?: string;
  staffNote?: string;
  durationMs?: number | null;
  alsoKick?: boolean;
  roomId?: string;
  reportIds?: number[];
}

/** Why issuing was refused. `outranked`: the account ranks at or above the caller. `not_aboard`: a kick, with no ship to kick from. */
export const ISSUE_REFUSALS = ["invalid", "outranked", "not_aboard", "self_sanction", "no_account", "invalid_rule", "invalid_sanction", "name_unavailable"] as const;

/**
 * `roomActionFailed`: the sanction is recorded, but the running ship didn't do its part (kick, rename); retry it with
 * `POST /api/staff/sanctions/<id>/retry-room`.
 */
export type StaffIssueSanctionResponse =
  | { ok: true; sanction: StaffSanction; roomActionFailed: boolean }
  | { ok: false; reason: "signed_out" | "forbidden" | "rate_limited" | (typeof ISSUE_REFUSALS)[number] };

/** `POST /api/staff/sanctions/<id>/revoke`. */
export interface StaffRevokeSanctionRequest {
  reason?: string;
}

export type StaffRevokeSanctionResponse =
  | { ok: true }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "outranked" | "not_found" | "already_revoked" | "rate_limited" };

/** `POST /api/staff/sanctions/<id>/retry-room`: runs the sanction's part on running ships again. Issues nothing new. */
export type StaffRetryRoomResponse =
  | { ok: true; roomActionFailed: boolean }
  | { ok: false; reason: "signed_out" | "forbidden" | "outranked" | "not_found" | "revoked" | "ended" | "renamed" | "rate_limited" };

/** A Discord user ID: 17 to 20 digits, kept as text because it is too large for a JavaScript number. */
export const DISCORD_USER_ID = /^[0-9]{17,20}$/;

/** `POST /api/staff/players/<id>/check-discord` (#970). */
export interface StaffCheckDiscordRequest {
  discordId: string;
}

/** `not_linked`: the account has no Discord. A mismatch says nothing about whose ID it is. */
export const DISCORD_CHECK_RESULTS = ["match", "mismatch", "not_linked"] as const;
export type DiscordCheckResult = (typeof DISCORD_CHECK_RESULTS)[number];

/** Never holds a Discord ID, neither the entered one nor the account's. */
export type StaffCheckDiscordResponse =
  | { ok: true; result: DiscordCheckResult }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "not_found" | "rate_limited" };

// ---- The staff appeals queue (#662): GET /api/staff/appeals and POST /api/staff/appeals/<id>/resolve.

/** Appeals in one page of the queue. */
export const APPEALS_PAGE = 25;

/** An appeal in the queue, with the sanction it is about. */
export interface StaffAppealEntry extends StaffAppeal {
  sanction: StaffSanction;
  /** Active disqualifications linked to the sanction, which accepting can reverse. */
  activeDisqualifications: number;
  /** Why the reader may not resolve it; null if they may (or it is resolved already). */
  blocked: AppealBlock | null;
}

/**
 * `GET /api/staff/appeals?show=open|resolved&cursor=`: open ones oldest first, resolved ones newest first. `next` is the
 * cursor of the next page, or null. `names` maps every account ID the appeals mention to its current name.
 */
export type StaffAppealsResponse =
  | { ok: true; appeals: StaffAppealEntry[]; names: Record<string, string>; next: number | null }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "rate_limited" };

/**
 * `POST /api/staff/appeals/<id>/resolve`. `note` is shown to the player. `reverseDisqualifications` (default true):
 * accepting also reverses the active disqualifications linked to the sanction.
 */
export interface StaffResolveAppealRequest {
  decision: "accept" | "reject";
  note?: string;
  reverseDisqualifications?: boolean;
}

/** `not_open`: resolved already, or closed because the sanction was lifted. */
export type StaffResolveAppealResponse =
  | { ok: true; status: "accepted" | "rejected" }
  | { ok: false; reason: "signed_out" | "forbidden" | "invalid" | "not_found" | "not_open" | "rate_limited" | AppealBlock };

// ---- The player's own standing and record over the site API (#659). Nothing here names a staff member.

/** An active ban as the player sees it: the rule and reason it cites and when it ends (`until` null: permanent). */
export interface StandingBan {
  sanctionId: number;
  until: number | null;
  ruleCode: string;
  reason: string | null;
}

/** A warning the player hasn't acknowledged yet (`POST /api/sanctions/:id/acknowledge`). */
export interface PendingWarning {
  sanctionId: number;
  kind: SanctionKind;
  ruleCode: string;
  reason: string | null;
  issuedAt: number;
}

/**
 * The signed-in account's standing, on `GET /api/me`: an active site ban (read-only site, no playing), an active game
 * ban (no boarding a new multiplayer ship, no setup voting), and the warnings to acknowledge before boarding or resuming
 * a ship (oldest first).
 */
export interface AccountStanding {
  siteBan: StandingBan | null;
  gameBan: StandingBan | null;
  pendingWarnings: PendingWarning[];
}

/** The player's own appeal: its message, status and the note staff wrote for the player, never who resolved it. */
export interface PlayerAppeal {
  id: number;
  sanctionId: number;
  message: string;
  status: AppealStatus;
  createdAt: number;
  resolvedAt: number | null;
  /** Written for the player when it was accepted or rejected. Null on a `closed` one, whose stored note is staff-only. */
  resolutionNote: string | null;
}

/**
 * The player's own disqualification from a game (#663): no staff member, no reason for reversing it. Whole-game
 * disqualifications aren't here; those are public on the game. No id either: ids count up over every account's, so one
 * would hint at how many others there are.
 */
export interface PlayerDisqualification {
  roomId: string;
  /** The player can open the game's page. False for a ship staff retired, which only staff can. */
  gamePublic: boolean;
  ruleCode: string | null;
  reason: string | null;
  issuedAt: number;
  reversedAt: number | null;
}

/** `GET /api/sanctions/mine`: the caller's own sanctions, appeals and disqualifications, each newest first. */
export type MySanctionsResponse =
  | { ok: true; sanctions: PlayerSanction[]; appeals: PlayerAppeal[]; disqualifications: PlayerDisqualification[] }
  | { ok: false; reason: "signed_out" };

/** `POST /api/sanctions/:id/acknowledge`. `not_found`: not one of the caller's warnings, or already acknowledged or revoked. */
export type AcknowledgeWarningResponse = { ok: true } | { ok: false; reason: "signed_out" | "not_found" };

/** `POST /api/sanctions/:id/appeal`: 1 to MAX_SANCTION_TEXT_LENGTH characters once trimmed; never chat-filtered. */
export interface AppealSanctionRequest {
  message: string;
}

/** `not_found`: not one of the caller's sanctions. `appeal_cooldown`: too soon after a rejection (`appealCooldownUntil`). */
export type AppealSanctionResponse =
  | { ok: true; appealId: number }
  | { ok: false; reason: "signed_out" | "invalid" | "not_found" | "already_revoked" | "already_open" | "appeal_cooldown" | "rate_limited" };

/** Why a site-banned account's request was refused (403): every mutating route outside the allowlist, and staff routes. */
export interface SiteBannedResponse {
  ok: false;
  error: "site_banned";
  reason: "site_banned";
}

/**
 * The account's standing as the player sees it, from their own sanctions: computeStanding's bans with the rule and
 * reason they cite, and every warning still to acknowledge.
 */
export function accountStanding(sanctions: readonly PlayerSanction[], now: number): AccountStanding {
  const standing = computeStanding(
    sanctions.map((s) => ({ id: s.id, kind: s.kind, issuedAt: s.issuedAt, expiresAt: s.expiresAt, acknowledgedAt: s.acknowledgedAt, revokedAt: s.revokedAt, roomId: null })),
    now,
  );
  const ban = (active: ActiveBan | null): StandingBan | null => {
    const s = active && sanctions.find((x) => x.id === active.sanctionId);
    return s ? { sanctionId: s.id, until: s.expiresAt, ruleCode: s.ruleCode, reason: s.reason } : null;
  };
  const pendingWarnings = sanctions
    .filter((s) => WARNING_KINDS.includes(s.kind) && s.revokedAt === null && s.acknowledgedAt === null)
    .sort((a, b) => a.issuedAt - b.issuedAt || a.id - b.id)
    .map((s) => ({ sanctionId: s.id, kind: s.kind, ruleCode: s.ruleCode, reason: s.reason, issuedAt: s.issuedAt }));
  return { siteBan: ban(standing.siteBan), gameBan: ban(standing.gameBan), pendingWarnings };
}

/** Why the Matchmaker refuses an account (#659), sent as its error (or `voteRefused`) message. */
export type StandingRefusal = "site_banned" | "game_banned" | "warning_unacknowledged";

/**
 * Whether the account's standing blocks boarding a new multiplayer ship, resuming the one it is aboard, or voting for
 * the next ship's setup (sanctions.md, decision 2). A site ban blocks all three. A game ban blocks boarding and voting,
 * not resuming. A warning to acknowledge blocks boarding and resuming, not voting. Single player is never blocked.
 */
export function standingRefusal(standing: AccountStanding, what: "board" | "resume" | "vote"): StandingRefusal | null {
  if (standing.siteBan) return "site_banned";
  if (what !== "resume" && standing.gameBan) return "game_banned";
  if (what !== "vote" && standing.pendingWarnings.length > 0) return "warning_unacknowledged";
  return null;
}
