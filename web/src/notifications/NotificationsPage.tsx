// The account's site notifications (#665), at /notifications: newest first, unread ones marked. Opening the page marks
// every listed notice read (`upTo` the newest listed id), so one that arrives after the list was fetched stays unread,
// then asks `/api/me` again so the site nav's badge updates. Notices are kind and parameters only; the text is ours.

import type { NotificationsResponse, SiteNotification } from "@mush2/shared";
import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { fetchNotifications, markNotificationsRead, useMe } from "../account/api.ts";
import { formatTime } from "../sanctions/text.ts";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { LoadedView, useLoad } from "../useLoad.tsx";
import "./notifications.css";

export default function NotificationsPage() {
  const { t } = useTranslation();
  const load = useLoad(fetchNotifications, []);
  return (
    <main className="notifications-page">
      <SitePageHeader heading={t(($) => $.notifications.title)} />
      <LoadedView state={load} loading={t(($) => $.notifications.loading)} error={t(($) => $.notifications.error)}>
        {(answer) => <NotificationList answer={answer} />}
      </LoadedView>
    </main>
  );
}

function NotificationList({ answer }: { answer: NotificationsResponse }) {
  const { t } = useTranslation();
  const { refresh } = useMe();
  const newest = answer.ok ? answer.notifications[0] : undefined;
  const anyUnread = answer.ok && answer.notifications.some((n) => !n.read);
  // Once per list: mark what it shows read, then update the badge. A failure leaves them unread for next time.
  useEffect(() => {
    if (!newest || !anyUnread) return;
    void markNotificationsRead(newest.id)
      .then(() => refresh())
      .catch(() => undefined);
  }, [newest, anyUnread, refresh]);

  if (!answer.ok) return <p className="sub">{t(($) => $.notifications.signedOut)}</p>;
  if (answer.notifications.length === 0) return <p className="sub">{t(($) => $.notifications.empty)}</p>;
  return (
    <ul className="notification-list">
      {answer.notifications.map((n) => (
        <NotificationRow key={n.id} notice={n} />
      ))}
    </ul>
  );
}

/** Notices about something on the /sanctions page. */
const SANCTION_NOTICES: readonly SiteNotification["kind"][] = ["sanction", "sanction_revoked", "appeal_rejected", "disqualification_issued", "disqualification_reversed"];

function NotificationRow({ notice }: { notice: SiteNotification }) {
  const { t, i18n } = useTranslation();
  const sanctionLink = SANCTION_NOTICES.includes(notice.kind);
  return (
    <li className={notice.read ? "notification" : "notification unread"}>
      <p className="sub">
        {formatTime(i18n.resolvedLanguage, notice.createdAt)}
        {!notice.read && <span className="notification-new">{t(($) => $.notifications.unread)}</span>}
      </p>
      <p>{noticeText(t, notice)}</p>
      {sanctionLink && <Link to="/sanctions">{t(($) => $.sanctions.link)}</Link>}
    </li>
  );
}

/** A notice's line in the player's language; a kind this client doesn't know (a newer server) shows the generic line. */
export function noticeText(t: TFunction, notice: SiteNotification): string {
  switch (notice.kind) {
    case "test":
      return t(($) => $.notifications.test);
    case "sanction":
      return t(($) => $.notifications.sanction, { kind: t(($) => $.sanctions.kinds[notice.params.sanctionKind]) });
    case "sanction_revoked":
      return t(($) => (notice.params.viaAppeal ? $.notifications.sanction_revoked_appeal : $.notifications.sanction_revoked), {
        kind: t(($) => $.sanctions.kinds[notice.params.sanctionKind]),
      });
    case "appeal_rejected":
      return t(($) => $.notifications.appeal_rejected, { kind: t(($) => $.sanctions.kinds[notice.params.sanctionKind]) });
    case "disqualification_issued":
      return t(($) => $.notifications.disqualification_issued);
    case "disqualification_reversed":
      return t(($) => $.notifications.disqualification_reversed);
    default:
      return t(($) => $.notifications.unknown);
  }
}
