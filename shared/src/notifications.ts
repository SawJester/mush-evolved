// Site notifications (#22): notices about the player's standing on the site, kept per account in D1
// (server/migrations/0011_notifications.sql), outside any game. The list and badge are #665.
//
// Decisions (owner, 2026-11-13): delivery is pull only (no socket, no Durable Object); notices are kept and marked
// read, never dismissed; a banned account can still sign in and read them. A notice is stored as a kind and typed
// parameters, never text: the client renders `notifications.<kind>` in the player's language.
//
// A notice must not reveal anything about a running game (no reporter, no roles). Notices never go in a PlayerView,
// a game socket message, the record or a replay.

import {
  type AppealRejectedParams,
  type DisqualificationIssuedParams,
  type DisqualificationReversedParams,
  readAppealRejected,
  readDisqualificationIssued,
  readDisqualificationReversed,
  readSanctionNotice,
  readSanctionRevoked,
  type SanctionNoticeParams,
  type SanctionRevokedParams,
} from "./sanctions.ts";

/** Every kind of notice. Sanctions (#76) and setup takedowns (#289) add theirs. */
export const NOTIFICATION_KINDS = ["test", "sanction", "sanction_revoked", "appeal_rejected", "disqualification_issued", "disqualification_reversed", "inactive_kick"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** The parameters each kind carries. */
export interface NotificationParams {
  /** The cheats-only test notice (`POST /api/notifications/test`). */
  test: Record<string, never>;
  /** A sanction was issued (#658). */
  sanction: SanctionNoticeParams;
  /** A sanction was lifted, by staff or by an accepted appeal. */
  sanction_revoked: SanctionRevokedParams;
  /** An appeal was rejected. */
  appeal_rejected: AppealRejectedParams;
  /** The player was disqualified from a finished game (#663). Never sent for a whole-game disqualification. */
  disqualification_issued: DisqualificationIssuedParams;
  /** That was reversed, by staff or by an accepted appeal. */
  disqualification_reversed: DisqualificationReversedParams;
  /** Taken off a ship in pre-selection for being inactive a whole cycle (#714). Not a sanction; names no ship. */
  inactive_kick: Record<string, never>;
}

/** A notice to write: a kind with its own parameters, so a producer can't store the wrong shape. */
export type NewNotification = { [K in NotificationKind]: { kind: K; params: NotificationParams[K] } }[NotificationKind];

/** A stored notice whose kind or parameters this server can't read (an old shape, or a bad write). */
export interface UnknownNotification {
  kind: "unknown";
  params: Record<string, never>;
}

/** A notice as the API sends it. `kind: "unknown"` is shown as a generic line, as is any kind the client doesn't know. */
export type SiteNotification = (NewNotification | UnknownNotification) & {
  id: number;
  /** Unix ms. */
  createdAt: number;
  read: boolean;
};

/** Most notices `GET /api/notifications` returns, newest first. */
export const NOTIFICATIONS_PAGE = 50;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Each kind's parameter check: the typed parameters, or null when `value` isn't that kind's shape. */
const noParams = (value: unknown): Record<string, never> | null => (isPlainObject(value) && Object.keys(value).length === 0 ? {} : null);

const PARAM_READERS: { [K in NotificationKind]: (value: unknown) => NotificationParams[K] | null } = {
  test: noParams,
  sanction: readSanctionNotice,
  sanction_revoked: readSanctionRevoked,
  appeal_rejected: readAppealRejected,
  disqualification_issued: readDisqualificationIssued,
  disqualification_reversed: readDisqualificationReversed,
  inactive_kick: noParams,
};

const isNotificationKind = (kind: string): kind is NotificationKind => (NOTIFICATION_KINDS as readonly string[]).includes(kind);

/**
 * A stored row's kind and parameters (JSON) as a notice, or the unknown notice when either can't be read. Checked on
 * read, not only on write, so one bad row can't break the list.
 */
export function readNotification(kind: string, paramsJson: string): NewNotification | UnknownNotification {
  const unknown: UnknownNotification = { kind: "unknown", params: {} };
  if (!isNotificationKind(kind)) return unknown;
  let value: unknown;
  try {
    value = JSON.parse(paramsJson);
  } catch {
    return unknown;
  }
  const params = PARAM_READERS[kind](value);
  return params === null ? unknown : ({ kind, params } as NewNotification);
}

/** `GET /api/notifications`. */
export type NotificationsResponse =
  | { ok: true; notifications: SiteNotification[]; unread: number }
  | { ok: false; reason: "signed_out" | "rate_limited" };

/** `POST /api/notifications/read`: marks the account's unread notices with `id <= upTo` read. */
export interface MarkNotificationsReadRequest {
  upTo: number;
  /** Only notices of this kind (the lobby's inactivity banner, #714); every kind when absent. */
  kind?: NotificationKind;
}

/** What is still unread afterwards (notices newer than `upTo`). */
export type MarkNotificationsReadResponse = { ok: true; unread: number } | { ok: false; reason: "signed_out" | "invalid" | "rate_limited" };

/** `POST /api/notifications/test` (cheats only): writes a test notice to the caller's own account. */
export type TestNotificationResponse = { ok: true } | { ok: false; reason: "signed_out" | "rate_limited" };
