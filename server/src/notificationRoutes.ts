// Site notification routes (#22), routed by auth.ts after its rate limits.
//
//   GET  /api/notifications            NotificationsResponse: the account's newest notices and its unread count
//   POST /api/notifications/read       { upTo, kind? }: marks unread notices with id <= upTo (of `kind`, if given) read; answers what stays unread
//   POST /api/notifications/test       cheats only (ALLOW_CHEATS; 404 elsewhere): a test notice to the caller's own account
//
// Each route checks only for a session, never the account's standing: a banned account can still read its notices
// (owner, 2026-11-13). Delivery is pull only; the badge count rides on /api/me.

import type { MarkNotificationsReadRequest, MarkNotificationsReadResponse, NotificationsResponse, TestNotificationResponse } from "@mush2/shared";
import type { currentSession } from "./auth.ts";
import { json, type JsonResponse } from "./http.ts";
import type { NotificationStore } from "./notificationStore.ts";

export interface NotificationRouteDeps {
  notifications: NotificationStore;
  now: number;
  session: () => ReturnType<typeof currentSession>;
  /** Whether the test route is served (`ALLOW_CHEATS`). */
  cheats: boolean;
}

/** The API reason code for a malformed body (an id the client turns into text). */
const INVALID = "invalid" as const;

const cookiesOf = (session: { renewedCookie: string | null }) => (session.renewedCookie ? [session.renewedCookie] : []);

/** `GET /api/notifications`. */
export async function listNotificationsRoute(deps: NotificationRouteDeps): Promise<JsonResponse<NotificationsResponse, 200 | 401>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies NotificationsResponse, 401);
  const [notifications, unread] = await Promise.all([deps.notifications.list(session.accountId), deps.notifications.unreadCount(session.accountId)]);
  return json({ ok: true, notifications, unread } satisfies NotificationsResponse, 200, cookiesOf(session));
}

/** `POST /api/notifications/read`. `body` is null when it isn't `{ upTo }`. */
export async function markNotificationsReadRoute(
  body: MarkNotificationsReadRequest | null,
  deps: NotificationRouteDeps,
): Promise<JsonResponse<MarkNotificationsReadResponse, 200 | 400 | 401>> {
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies MarkNotificationsReadResponse, 401);
  const cookies = cookiesOf(session);
  if (!body) return json({ ok: false, reason: INVALID } satisfies MarkNotificationsReadResponse, 400, cookies);
  const unread = await deps.notifications.markRead(session.accountId, body.upTo, deps.now, body.kind);
  return json({ ok: true, unread } satisfies MarkNotificationsReadResponse, 200, cookies);
}

/** `POST /api/notifications/test`: 404 like an unknown path unless cheats are on. */
export async function testNotificationRoute(
  deps: NotificationRouteDeps,
): Promise<JsonResponse<TestNotificationResponse, 200 | 401> | JsonResponse<{ error: "not_found" }, 404>> {
  if (!deps.cheats) return json({ error: "not_found" as const }, 404);
  const session = await deps.session();
  if (!session) return json({ ok: false, reason: "signed_out" } satisfies TestNotificationResponse, 401);
  // Only ever the caller's own account: the route takes no account from the request.
  await deps.notifications.notify(session.accountId, { kind: "test", params: {} }, deps.now);
  return json({ ok: true } satisfies TestNotificationResponse, 200, cookiesOf(session));
}
