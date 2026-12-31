// The warnings a player must acknowledge before boarding or resuming a ship (#661; sanctions.md, decision 2). The
// lobby shows this in place of its ships while any are pending; acknowledging the last asks /api/me again, which
// clears the gate. The Matchmaker checks the same thing itself, so this only spares the player a refusal.

import type { PendingWarning } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api } from "../account/api.ts";
import { formatTime, ruleName } from "./text.ts";
import "./sanctions.css";

/** `POST /api/sanctions/:id/acknowledge`. A `not_found` means it was acknowledged or lifted already: also done. */
export async function acknowledgeWarning(id: number): Promise<boolean> {
  const response = await api.api.sanctions[":id"].acknowledge.$post({ param: { id: String(id) } });
  return response.ok || response.status === 404;
}

export function WarningGate({ warnings, onAcknowledged }: { warnings: readonly PendingWarning[]; onAcknowledged: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <section className="warning-gate" aria-labelledby="warning-gate-heading">
      <h2 id="warning-gate-heading">{t(($) => $.sanctions.gate.heading)}</h2>
      <p>{t(($) => $.sanctions.gate.intro)}</p>
      <ul className="sanction-list">
        {warnings.map((w) => (
          <li key={w.sanctionId} className="sanction-card">
            <h3>{t(($) => $.sanctions.kinds[w.kind])}</h3>
            <p className="sub">{t(($) => $.sanctions.issued, { time: formatTime(i18n.resolvedLanguage, w.issuedAt) })}</p>
            <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, w.ruleCode) })}</p>
            {w.reason && <p className="standing-reason">{t(($) => $.sanctions.reason, { reason: w.reason })}</p>}
            <button
              type="button"
              disabled={busy !== null}
              onClick={async () => {
                setBusy(w.sanctionId);
                setFailed(false);
                const ok = await acknowledgeWarning(w.sanctionId).catch(() => false);
                if (ok) await onAcknowledged();
                else setFailed(true);
                setBusy(null);
              }}
            >
              {t(($) => $.sanctions.gate.acknowledge)}
            </button>
          </li>
        ))}
      </ul>
      {failed && <p role="alert">{t(($) => $.sanctions.gate.failed)}</p>}
      <Link to="/sanctions">{t(($) => $.sanctions.link)}</Link>
    </section>
  );
}
