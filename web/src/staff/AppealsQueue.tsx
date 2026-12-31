// The staff appeals queue (#662), at /staff/appeals (`GET /api/staff/appeals`, audited): open appeals oldest first, or
// with ?show=resolved the resolved ones newest first. Each shows the player's message and the sanction it is about, with
// links to the player's record and the game's replay. Whoever issued the sanction, or doesn't outrank the player, sees
// the controls disabled with the reason (`blocked`, from the server, which checks again on resolving).

import { MAX_SANCTION_TEXT_LENGTH, type StaffAppealEntry, type StaffAppealsResponse, type StaffResolveAppealResponse } from "@mush2/shared";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useSearchParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { formatTime, ruleName, sanctionStatus } from "../sanctions/text.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";

type Show = "open" | "resolved";
type Decision = "accept" | "reject";
type Failure = Extract<StaffResolveAppealResponse, { ok: false }>["reason"] | "network";

const RATE_LIMITED = 429;

async function fetchAppeals(show: Show, cursor: number | null, signal: AbortSignal): Promise<StaffAppealsResponse> {
  const query = { show, ...(cursor !== null && { cursor: String(cursor) }) };
  const response = await api.api.staff.appeals.$get({ query }, { init: { signal } });
  throwIfRateLimited(response);
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffAppealsResponse;
}

async function postResolve(id: number, decision: Decision, note: string, reverseDisqualifications: boolean): Promise<StaffResolveAppealResponse> {
  const response = await api.api.staff.appeals[":id"].resolve.$post({
    param: { id: String(id) },
    json: { decision, reverseDisqualifications, ...(note && { note }) },
  });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffResolveAppealResponse;
}

export function AppealsQueue({ canResolve }: { canResolve: boolean }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const show: Show = params.get("show") === "resolved" ? "resolved" : "open";
  const linkClass = (value: Show) => (value === show ? "staff-section-link active" : "staff-section-link");
  return (
    <section className="staff-appeals">
      <nav className="staff-sections" aria-label={t(($) => $.staff.appeals.showLabel)}>
        <NavLink to="/staff/appeals" className={linkClass("open")} aria-current={show === "open" ? "page" : false}>
          {t(($) => $.staff.appeals.showOpen)}
        </NavLink>
        <NavLink to="/staff/appeals?show=resolved" className={linkClass("resolved")} aria-current={show === "resolved" ? "page" : false}>
          {t(($) => $.staff.appeals.showResolved)}
        </NavLink>
      </nav>
      <AppealPages key={show} show={show} canResolve={canResolve} />
    </section>
  );
}

function AppealPages({ show, canResolve }: { show: Show; canResolve: boolean }) {
  const { t } = useTranslation();
  /** The cursor of each page up to this one; the first page's is null. */
  const [cursors, setCursors] = useState<(number | null)[]>([null]);
  const [notice, setNotice] = useState<string | null>(null);
  const cursor = cursors.at(-1) ?? null;
  const load = useLoad((signal) => fetchAppeals(show, cursor, signal), [show, cursor]);
  const next = load.status === "ok" && load.value.ok ? load.value.next : null;
  const isEmpty = load.status === "ok" && load.value.ok && load.value.appeals.length === 0;
  const isLaterPage = cursors.length > 1;
  const leavesPage = isEmpty && isLaterPage;

  // Resolving the last appeal of a later page empties it, while the pages before it may still have some.
  useEffect(() => {
    if (leavesPage) setCursors((c) => c.slice(0, -1));
  }, [leavesPage]);

  return (
    <>
      {notice && (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      )}
      <LoadedView state={load} loading={t(($) => $.staff.appeals.loading)} error={t(($) => $.staff.appeals.loadError)}>
        {(page, reload) =>
          !page.ok ? (
            <p role="alert">{t(($) => $.staff.appeals.errors[page.reason])}</p>
          ) : leavesPage ? null : page.appeals.length === 0 ? (
            <p className="sub">{show === "open" ? t(($) => $.staff.appeals.noneOpen) : t(($) => $.staff.appeals.noneResolved)}</p>
          ) : (
            <ul className="staff-list">
              {page.appeals.map((a) => (
                <AppealRow
                  key={a.id}
                  appeal={a}
                  names={page.names}
                  canResolve={canResolve}
                  onResolved={(status) => {
                    setNotice(status === "accepted" ? t(($) => $.staff.appeals.accepted) : t(($) => $.staff.appeals.rejected));
                    reload();
                  }}
                  // The reload takes its card away, so this one is said above the list.
                  onNotOpen={() => {
                    setNotice(t(($) => $.staff.appeals.errors.not_open));
                    reload();
                  }}
                />
              ))}
            </ul>
          )
        }
      </LoadedView>
      {(isLaterPage || next !== null) && (
        <nav className="staff-paging" aria-label={t(($) => $.staff.appeals.pagingLabel)}>
          <button type="button" disabled={!isLaterPage} onClick={() => setCursors((c) => c.slice(0, -1))}>
            {t(($) => $.staff.appeals.previous)}
          </button>
          <button type="button" disabled={next === null} onClick={() => setCursors((c) => [...c, next])}>
            {t(($) => $.staff.appeals.next)}
          </button>
        </nav>
      )}
    </>
  );
}

function AppealRow({
  appeal: a,
  names,
  canResolve,
  onResolved,
  onNotOpen,
}: {
  appeal: StaffAppealEntry;
  names: Record<string, string>;
  canResolve: boolean;
  onResolved: (status: "accepted" | "rejected") => void;
  onNotOpen: () => void;
}) {
  const { t, i18n } = useTranslation();
  const s = a.sanction;
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const staffName = (id: string | null) => (id === null ? t(($) => $.staff.players.operator) : (names[id] ?? id));
  const status = sanctionStatus(t, i18n.resolvedLanguage, s);
  return (
    <li className="staff-card staff-row">
      <div className="staff-who">
        {a.accountId === null ? (
          <strong>{t(($) => $.staff.appeals.deletedAccount)}</strong>
        ) : (
          <Link to={`/staff/players/${encodeURIComponent(a.accountId)}`}>{names[a.accountId] ?? a.accountId}</Link>
        )}
        <span className="staff-role">{t(($) => $.staff.players.appealStatus[a.status])}</span>
      </div>
      <p className="sub">{t(($) => $.staff.players.appealed, { time: time(a.createdAt) })}</p>
      <p className="staff-quote">{a.message}</p>

      <strong>{t(($) => $.sanctions.kinds[s.kind])}</strong>
      <p className="sub">{t(($) => $.staff.players.issuedBy, { name: staffName(s.issuedBy), time: time(s.issuedAt) })}</p>
      {status && <p>{status}</p>}
      <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, s.ruleCode) })}</p>
      {s.reason && <p>{t(($) => $.sanctions.reason, { reason: s.reason })}</p>}
      {s.staffNote && <p className="staff-quote">{t(($) => $.staff.players.staffNote, { note: s.staffNote })}</p>}
      {s.roomId && (
        <p className="sub">
          {t(($) => $.staff.players.inGame, { roomId: s.roomId })}{" "}
          <Link to={`/replay/${encodeURIComponent(s.roomId)}`}>{t(($) => $.staff.ships.watchReplay)}</Link>
        </p>
      )}

      {a.resolvedAt !== null && <p className="sub">{t(($) => $.staff.players.resolvedBy, { name: staffName(a.resolvedBy), time: time(a.resolvedAt) })}</p>}
      {a.resolutionNote && <p>{t(($) => $.staff.players.note, { note: a.resolutionNote })}</p>}
      {a.status === "open" && canResolve && <ResolveForm appeal={a} onResolved={onResolved} onNotOpen={onNotOpen} />}
    </li>
  );
}

/**
 * Accept and Reject, then a form for the note, with why it failed under it. A blocked reader sees the buttons disabled
 * with the reason.
 */
function ResolveForm({
  appeal: a,
  onResolved,
  onNotOpen,
}: {
  appeal: StaffAppealEntry;
  onResolved: (status: "accepted" | "rejected") => void;
  onNotOpen: () => void;
}) {
  const { t } = useTranslation();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [reverse, setReverse] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const { blocked } = a;

  if (decision === null || blocked !== null) {
    return (
      <>
        <div className="staff-buttons">
          <button type="button" disabled={blocked !== null} onClick={() => setDecision("accept")}>
            {t(($) => $.staff.appeals.accept)}
          </button>
          <button type="button" disabled={blocked !== null} onClick={() => setDecision("reject")}>
            {t(($) => $.staff.appeals.reject)}
          </button>
        </div>
        {blocked !== null && <p>{t(($) => $.staff.appeals.errors[blocked])}</p>}
      </>
    );
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(null);
    postResolve(a.id, decision, note.trim(), reverse)
      .then(
        (r) => {
          if (r.ok) onResolved(r.status);
          else if (r.reason === "not_open") onNotOpen();
          else setFailure(r.reason);
        },
        () => setFailure("network"),
      )
      .finally(() => setBusy(false));
  };
  return (
    <form className="staff-revoke-form staff-resolve" onSubmit={submit}>
      <p>{decision === "accept" ? t(($) => $.staff.appeals.acceptHint) : t(($) => $.staff.appeals.rejectHint)}</p>
      {decision === "accept" && a.activeDisqualifications > 0 && (
        <label className="staff-audit-check">
          <input type="checkbox" checked={reverse} onChange={(e) => setReverse(e.target.checked)} />
          {t(($) => $.staff.appeals.reverseDisqualifications, { count: a.activeDisqualifications })}
        </label>
      )}
      <label className="field">
        <span className="field-label">{t(($) => $.staff.appeals.note)}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} rows={3} />
      </label>
      <div className="staff-buttons">
        <button type="submit" className="warning" disabled={busy}>
          {decision === "accept" ? t(($) => $.staff.appeals.accept) : t(($) => $.staff.appeals.reject)}
        </button>
        <button
          type="button"
          onClick={() => {
            setDecision(null);
            setFailure(null);
          }}
        >
          {t(($) => $.staff.cancel)}
        </button>
      </div>
      {failure && <p role="alert">{t(($) => $.staff.appeals.errors[failure])}</p>}
    </form>
  );
}
