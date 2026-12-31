// The appeals of one of the player's own sanctions (#662), in its card on /sanctions: each earlier appeal with its
// status and the note staff wrote for the player, then a form for a new one. A sanction can be appealed any time until
// it is lifted, one appeal at a time, and again 7 days after a rejection. The server checks all of it again. Who
// resolved an appeal is never sent.

import {
  appealCooldownUntil,
  type AppealSanctionResponse,
  MAX_SANCTION_TEXT_LENGTH,
  type PlayerAppeal,
  type PlayerSanction,
} from "@mush2/shared";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../account/api.ts";
import { formatTime } from "./text.ts";

type Failure = Extract<AppealSanctionResponse, { ok: false }>["reason"] | "network";

const RATE_LIMITED = 429;

async function postAppeal(sanctionId: number, message: string): Promise<AppealSanctionResponse> {
  const response = await api.api.sanctions[":id"].appeal.$post({ param: { id: String(sanctionId) }, json: { message } });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as AppealSanctionResponse;
}

export function Appeals({ sanction, appeals, onChanged }: { sanction: PlayerSanction; appeals: readonly PlayerAppeal[]; onChanged: () => void }) {
  const { t, i18n } = useTranslation();
  const [failure, setFailure] = useState<Failure | null>(null);
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const mine = appeals.filter((a) => a.sanctionId === sanction.id);
  const isOpen = mine.some((a) => a.status === "open");
  const cooldownUntil = appealCooldownUntil(mine, sanction.id, Date.now());
  const mayAppeal = sanction.revokedAt === null && !isOpen;
  return (
    <>
      {mine.length > 0 && (
        <ul className="appeal-list" aria-label={t(($) => $.sanctions.appeal.listLabel)}>
          {mine.map((a) => (
            <li key={a.id} className="appeal">
              <p>{t(($) => $.sanctions.appeal.status[a.status])}</p>
              <p className="sub">{t(($) => $.sanctions.appeal.sent, { time: time(a.createdAt) })}</p>
              {a.resolvedAt !== null && <p className="sub">{t(($) => $.sanctions.appeal.answered, { time: time(a.resolvedAt) })}</p>}
              <p className="appeal-message">{a.message}</p>
              {a.resolutionNote && <p className="standing-reason">{t(($) => $.sanctions.appeal.note, { note: a.resolutionNote })}</p>}
            </li>
          ))}
        </ul>
      )}
      {mayAppeal && cooldownUntil !== null && (
        <>
          <button type="button" disabled>
            {t(($) => $.sanctions.appeal.start)}
          </button>
          <p className="sub">{t(($) => $.sanctions.appeal.cooldown, { time: time(cooldownUntil) })}</p>
        </>
      )}
      {mayAppeal && cooldownUntil === null && (
        <AppealForm
          sanctionId={sanction.id}
          onSent={() => {
            setFailure(null);
            onChanged();
          }}
          onFailed={(reason) => {
            setFailure(reason);
            // The sanction or its appeals changed since the page loaded: show them as they are now.
            if (reason === "already_revoked" || reason === "already_open" || reason === "appeal_cooldown") onChanged();
          }}
        />
      )}
      {failure && <p role="alert">{t(($) => $.sanctions.appeal.errors[failure])}</p>}
    </>
  );
}

function AppealForm({ sanctionId, onSent, onFailed }: { sanctionId: number; onSent: () => void; onFailed: (reason: Failure) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || !message.trim()) return;
    setBusy(true);
    postAppeal(sanctionId, message.trim())
      .then(
        (r) => (r.ok ? onSent() : onFailed(r.reason)),
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        {t(($) => $.sanctions.appeal.start)}
      </button>
    );
  }
  return (
    <form className="appeal-form" onSubmit={submit}>
      <label className="field">
        <span className="field-label">{t(($) => $.sanctions.appeal.message)}</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} rows={5} required />
      </label>
      <p className="sub">{t(($) => $.sanctions.appeal.hint)}</p>
      <div className="appeal-buttons">
        <button type="submit" disabled={busy || !message.trim()}>
          {t(($) => $.sanctions.appeal.send)}
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          {t(($) => $.sanctions.appeal.cancel)}
        </button>
      </div>
    </form>
  );
}
