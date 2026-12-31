// The player's own sanctions (#661), at /sanctions: each with its kind, the rule and reason it cites, its date, and
// whether it is in force, ended, lifted or acknowledged (`GET /api/sanctions/mine`). The server's player projection has
// no field for who issued or lifted a sanction or for the staff note, so none can show here. Each card holds
// the sanction's appeals and the form to send one (Appeals.tsx, #662). Below them, the games the player was disqualified
// from (#663), which nobody else but staff is told of.

import { type MySanctionsResponse, type PlayerAppeal, type PlayerDisqualification, type PlayerSanction, WARNING_KINDS } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, throwIfRateLimited, useMe } from "../account/api.ts";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { acknowledgeWarning } from "./WarningGate.tsx";
import { Appeals } from "./Appeals.tsx";
import { formatTime, ruleName, sanctionStatus } from "./text.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";
import "./sanctions.css";

async function fetchMine(signal: AbortSignal): Promise<MySanctionsResponse> {
  const response = await api.api.sanctions.mine.$get(undefined, { init: { signal } });
  throwIfRateLimited(response);
  if (response.status === 401) return { ok: false, reason: "signed_out" };
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as MySanctionsResponse;
}

const isWarning = (s: PlayerSanction) => WARNING_KINDS.includes(s.kind);

export default function SanctionsPage() {
  const { t } = useTranslation();
  const { refresh } = useMe();
  const load = useLoad(fetchMine, []);

  return (
    <main className="sanctions-page">
      <SitePageHeader heading={t(($) => $.sanctions.title)} />
      <LoadedView state={load} loading={t(($) => $.sanctions.loading)} error={t(($) => $.sanctions.error)}>
        {(mine, reload) =>
          !mine.ok ? (
            <p className="sub">{t(($) => $.sanctions.signedOut)}</p>
          ) : mine.sanctions.length === 0 && mine.disqualifications.length === 0 ? (
            <p className="sub">{t(($) => $.sanctions.empty)}</p>
          ) : (
            <>
              {mine.sanctions.length > 0 && (
                <ul className="sanction-list">
                  {mine.sanctions.map((s) => (
                    <SanctionCard
                      key={s.id}
                      sanction={s}
                      appeals={mine.appeals}
                      onAppealed={reload}
                      // After acknowledging here, the list and the account's standing (the lobby's gate) both change.
                      onAcknowledged={async () => {
                        reload();
                        await refresh();
                      }}
                    />
                  ))}
                </ul>
              )}
              {mine.disqualifications.length > 0 && (
                <ul className="sanction-list" aria-label={t(($) => $.sanctions.disqualified.title)}>
                  {mine.disqualifications.map((d) => (
                    <DisqualificationCard key={`${d.roomId}:${d.issuedAt}`} disqualification={d} />
                  ))}
                </ul>
              )}
            </>
          )
        }
      </LoadedView>
    </main>
  );
}

function DisqualificationCard({ disqualification: d }: { disqualification: PlayerDisqualification }) {
  const { t, i18n } = useTranslation();
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const status =
    d.reversedAt === null
      ? t(($) => $.sanctions.disqualified.effect)
      : t(($) => $.sanctions.disqualified.reversed, { time: time(d.reversedAt) });
  return (
    <li className="sanction-card">
      <h2>{t(($) => $.sanctions.disqualified.heading)}</h2>
      <p className="sub">{t(($) => $.sanctions.issued, { time: time(d.issuedAt) })}</p>
      <p className="sanction-status">{status}</p>
      {d.ruleCode && <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, d.ruleCode) })}</p>}
      {d.reason && <p className="standing-reason">{t(($) => $.sanctions.reason, { reason: d.reason })}</p>}
      {d.gamePublic && <Link to={`/games/${encodeURIComponent(d.roomId)}`}>{t(($) => $.sanctions.disqualified.game)}</Link>}
    </li>
  );
}

function SanctionCard({
  sanction: s,
  appeals,
  onAcknowledged,
  onAppealed,
}: {
  sanction: PlayerSanction;
  appeals: readonly PlayerAppeal[];
  onAcknowledged: () => Promise<void>;
  onAppealed: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const status = sanctionStatus(t, i18n.resolvedLanguage, s);
  const pending = isWarning(s) && s.revokedAt === null && s.acknowledgedAt === null;
  return (
    <li className="sanction-card">
      <h2>{t(($) => $.sanctions.kinds[s.kind])}</h2>
      <p className="sub">{t(($) => $.sanctions.issued, { time: time(s.issuedAt) })}</p>
      {status && <p className="sanction-status">{status}</p>}
      <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, s.ruleCode) })}</p>
      {s.reason && <p className="standing-reason">{t(($) => $.sanctions.reason, { reason: s.reason })}</p>}
      {s.resetName !== null && <p>{t(($) => $.sanctions.resetName, { name: s.resetName })}</p>}
      {s.kicked && <p>{t(($) => $.sanctions.kicked)}</p>}
      {pending && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setFailed(false);
            const ok = await acknowledgeWarning(s.id).catch(() => false);
            if (ok) await onAcknowledged();
            else setFailed(true);
            setBusy(false);
          }}
        >
          {t(($) => $.sanctions.gate.acknowledge)}
        </button>
      )}
      {failed && <p role="alert">{t(($) => $.sanctions.gate.failed)}</p>}
      <Appeals sanction={s} appeals={appeals} onChanged={onAppealed} />
    </li>
  );
}
