// The player's own sanctions (#661), at /sanctions: each with its kind, the rule and reason it cites, its date, and
// whether it is in force, ended, lifted or acknowledged (`GET /api/sanctions/mine`). The server's player projection has
// no field for who issued or lifted a sanction or for the staff note, so none can show here. Appeals are #662.

import { BAN_KINDS, type MySanctionsResponse, type PlayerSanction, WARNING_KINDS } from "@mush2/shared";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, useMe } from "../account/api.ts";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { acknowledgeWarning } from "./WarningGate.tsx";
import { formatTime, ruleName } from "./text.ts";
import "./sanctions.css";

type Load = { status: "loading" } | { status: "error" } | { status: "signed_out" } | { status: "ok"; sanctions: PlayerSanction[] };

async function fetchMine(): Promise<MySanctionsResponse> {
  const response = await api.api.sanctions.mine.$get();
  if (response.status === 401) return { ok: false, reason: "signed_out" };
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as MySanctionsResponse;
}

const isWarning = (s: PlayerSanction) => WARNING_KINDS.includes(s.kind);
const isBan = (s: PlayerSanction) => BAN_KINDS.includes(s.kind);

export default function SanctionsPage() {
  const { t } = useTranslation();
  const { refresh } = useMe();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void attempt;
    fetchMine().then(
      (r) => live && setLoad(r.ok ? { status: "ok", sanctions: r.sanctions } : { status: "signed_out" }),
      () => live && setLoad({ status: "error" }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);

  // After acknowledging here, the list and the account's standing (the lobby's gate) both change.
  const reload = useCallback(async () => {
    setAttempt((n) => n + 1);
    await refresh();
  }, [refresh]);

  return (
    <main className="sanctions-page">
      <SitePageHeader heading={t("sanctions.title")} />
      {load.status === "loading" && <p className="sub loading">{t("sanctions.loading")}</p>}
      {load.status === "signed_out" && <p className="sub">{t("sanctions.signedOut")}</p>}
      {load.status === "error" && (
        <p role="alert">
          {t("sanctions.error")}{" "}
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            {t("sanctions.retry")}
          </button>
        </p>
      )}
      {load.status === "ok" &&
        (load.sanctions.length === 0 ? (
          <p className="sub">{t("sanctions.empty")}</p>
        ) : (
          <ul className="sanction-list">
            {load.sanctions.map((s) => (
              <SanctionCard key={s.id} sanction={s} onAcknowledged={reload} />
            ))}
          </ul>
        ))}
    </main>
  );
}

function SanctionCard({ sanction: s, onAcknowledged }: { sanction: PlayerSanction; onAcknowledged: () => Promise<void> }) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const status =
    s.revokedAt !== null
      ? t("sanctions.status.revoked", { time: time(s.revokedAt) })
      : isWarning(s)
        ? s.acknowledgedAt !== null
          ? t("sanctions.status.acknowledged", { time: time(s.acknowledgedAt) })
          : t("sanctions.status.unacknowledged")
        : isBan(s)
          ? s.expiresAt === null
            ? t("sanctions.status.permanent")
            : s.expiresAt > Date.now()
              ? t("sanctions.status.active", { time: time(s.expiresAt) })
              : t("sanctions.status.ended", { time: time(s.expiresAt) })
          : null;
  const pending = isWarning(s) && s.revokedAt === null && s.acknowledgedAt === null;
  return (
    <li className="sanction-card">
      <h2>{t(`sanctions.kinds.${s.kind}`)}</h2>
      <p className="sub">{t("sanctions.issued", { time: time(s.issuedAt) })}</p>
      {status && <p className="sanction-status">{status}</p>}
      <p>{t("sanctions.rule", { rule: ruleName(t, s.ruleCode) })}</p>
      {s.reason && <p className="standing-reason">{t("sanctions.reason", { reason: s.reason })}</p>}
      {s.resetName !== null && <p>{t("sanctions.resetName", { name: s.resetName })}</p>}
      {s.kicked && <p>{t("sanctions.kicked")}</p>}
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
          {t("sanctions.gate.acknowledge")}
        </button>
      )}
      {failed && <p role="alert">{t("sanctions.gate.failed")}</p>}
    </li>
  );
}
