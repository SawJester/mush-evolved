// The fields of a disqualification (#663): the rule broken (or none), a sanction to link it to when any can be, and the
// reason. Used by the end screen's dialog (DisqualifyGame.tsx) and the staff game page (StaffGame.tsx).

import {
  CONDUCT_RULES,
  type DisqualificationSanction,
  MAX_SANCTION_TEXT_LENGTH,
  type StaffDisqualifyRequest,
  type StaffDisqualifyResponse,
  type StaffReverseDisqualificationResponse,
} from "@mush2/shared";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../account/api.ts";
import { formatTime, ruleName } from "../sanctions/text.ts";

/** A 429 from the rate limit isn't in the routes' types (it comes from middleware), so it is read from the status. */
const RATE_LIMITED = 429;

export type DisqualifyFailure =
  | Extract<StaffDisqualifyResponse | StaffReverseDisqualificationResponse, { ok: false }>["reason"]
  | "network";

export async function postDisqualify(json: StaffDisqualifyRequest): Promise<StaffDisqualifyResponse> {
  const response = await api.api.staff.disqualifications.$post({ json });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffDisqualifyResponse;
}

export function DisqualifyForm({
  roomId,
  seats,
  sanctions = [],
  blocked = false,
  onDone,
  onCancel,
}: {
  roomId: string;
  /** The players to disqualify; absent for the whole game. */
  seats?: string[] | undefined;
  /** What it can be linked to; the picker shows only when there is any. */
  sanctions?: (DisqualificationSanction & { name: string })[];
  /** Nothing to disqualify yet: the button is disabled. */
  blocked?: boolean;
  onDone: () => void;
  onCancel?: (() => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const [rule, setRule] = useState("");
  const [sanction, setSanction] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<DisqualifyFailure | null>(null);
  // A sanction picked before the players changed may not be offered any more.
  const linked = sanctions.find((s) => String(s.sanctionId) === sanction);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || blocked) return;
    setBusy(true);
    setFailure(null);
    postDisqualify({
      roomId,
      ...(seats && { seats }),
      ...(linked && { sanctionId: linked.sanctionId }),
      ...(rule && { ruleCode: rule }),
      ...(reason.trim() && { reason: reason.trim() }),
    })
      .then(
        (r) => {
          if (r.ok) onDone();
          else setFailure(r.reason);
        },
        () => setFailure("network"),
      )
      .finally(() => setBusy(false));
  };

  return (
    <form className="disqualify-form" onSubmit={submit}>
      <label className="field">
        <span className="field-label">{t(($) => $.staff.games.rule)}</span>
        <select value={rule} onChange={(e) => setRule(e.target.value)}>
          <option value="">{t(($) => $.staff.games.noRule)}</option>
          {CONDUCT_RULES.map((r) => (
            <option key={r} value={r}>
              {ruleName(i18n.resolvedLanguage, r)}
            </option>
          ))}
        </select>
      </label>
      {sanctions.length > 0 && (
        <label className="field">
          <span className="field-label">{t(($) => $.staff.games.sanction)}</span>
          <select value={linked ? sanction : ""} onChange={(e) => setSanction(e.target.value)}>
            <option value="">{t(($) => $.staff.games.noSanction)}</option>
            {sanctions.map((s) => (
              <option key={s.sanctionId} value={s.sanctionId}>
                {`${s.name} · ${t(($) => $.sanctions.kinds[s.kind])} · ${formatTime(i18n.resolvedLanguage, s.issuedAt)}`}
              </option>
            ))}
          </select>
          <span className="sub">{t(($) => $.staff.games.sanctionHint)}</span>
        </label>
      )}
      <label className="field">
        <span className="field-label">{t(($) => (seats ? $.staff.games.reasonForPlayers : $.staff.games.reasonForStaff))}</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} rows={3} />
      </label>
      {failure && (
        <p className="form-error" role="alert">
          {t(($) => $.staff.games.errors[failure])}
        </p>
      )}
      <div className="disqualify-buttons">
        <button type="submit" className="warning" disabled={busy || blocked}>
          {t(($) => $.staff.games.disqualify)}
        </button>
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel}>
            {t(($) => $.staff.cancel)}
          </button>
        )}
      </div>
    </form>
  );
}
