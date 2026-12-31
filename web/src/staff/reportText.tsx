// Shared wording for reports on the staff pages (#961): a report's reason, its status and outcome, and the sanctions it
// led to; and the link to the sanction form. Used by the queue (ReportsQueue.tsx) and the player's record (PlayerDossier.tsx).

import { REPORT_REASONS, type ReportReason, type StaffReportEntry } from "@mush2/shared";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { formatTime } from "../sanctions/text.ts";

/** The hash that opens a player's record at its sanction form (the queue's Sanction button). */
export const SANCTION_FORM_HASH = "#sanction";

const isReason = (reason: string): reason is ReportReason => (REPORT_REASONS as readonly string[]).includes(reason);

/** The report's reason; one this client doesn't know (a newer or retired one) shows as stored. */
export function reasonText(t: TFunction, reason: string): string {
  return isReason(reason) ? t(($) => $.report.reasons[reason]) : reason;
}

/** Open, upheld or dismissed. */
export function statusText(t: TFunction, r: StaffReportEntry): string {
  if (r.outcome !== null) return t(($) => $.staff.reports.outcomes[r.outcome!]);
  return r.status === "open" ? t(($) => $.staff.players.reportOpen) : t(($) => $.staff.players.reportClosed);
}

/** Who closed a report and when, then each sanction it led to, saying which were lifted. Nothing for an open one. */
export function ReportClosing({ report: r, nameOf }: { report: StaffReportEntry; nameOf: (id: string | null) => string }) {
  const { t, i18n } = useTranslation();
  if (r.closedAt === null) return null;
  const time = formatTime(i18n.resolvedLanguage, r.closedAt);
  return (
    <>
      <p className="sub">{t(($) => $.staff.reports.closedBy, { name: nameOf(r.closedBy), time })}</p>
      {r.sanctions.map((s) => {
        const params = { id: s.sanctionId, kind: t(($) => $.sanctions.kinds[s.kind]) };
        const isLifted = s.revokedAt !== null;
        return <p key={s.sanctionId}>{isLifted ? t(($) => $.staff.reports.ledToLifted, params) : t(($) => $.staff.reports.ledTo, params)}</p>;
      })}
    </>
  );
}
