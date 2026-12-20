// The staff audit log section (#77), at /staff/audit: newest-first keyset-paginated audit entries, filterable by
// actor (name or operator), target account (name or ID), room ID, action, and whether to include read-only `listed`
// entries (hidden by default). Reading or paging this view never writes an audit row.

import { DEFAULT_AUDIT_PAGE, type StaffAuditEntry } from "@mush2/shared";
import { type FormEvent, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";

interface AuditFilters {
  actor: string;
  target: string;
  room: string;
  action: string;
  includeListed: boolean;
}

const EMPTY_FILTERS: AuditFilters = { actor: "", target: "", room: "", action: "", includeListed: false };

type AuditPage = { entries: StaffAuditEntry[]; next: string | null } | "forbidden";

async function fetchAudit(filters: AuditFilters, before: string | undefined, signal: AbortSignal): Promise<AuditPage> {
  const query: Record<string, string> = { limit: String(DEFAULT_AUDIT_PAGE) };
  if (before !== undefined) query.before = before;
  if (filters.actor.trim()) query.actor = filters.actor.trim();
  if (filters.target.trim()) query.target = filters.target.trim();
  if (filters.room.trim()) query.room = filters.room.trim();
  if (filters.action.trim()) query.action = filters.action.trim();
  if (filters.includeListed) query.includeListed = "1";
  const response = await api.api.staff.audit.$get({ query }, { init: { signal } });
  throwIfRateLimited(response);
  if (response.status === 401 || response.status === 403) return "forbidden";
  if (!response.ok) throw new Error(String(response.status));
  const body = await response.json();
  if (!body.ok) throw new Error("not ok"); // i18n-ignore: never shown
  return { entries: body.entries, next: body.next };
}

const hasActiveFilters = (f: AuditFilters) => Boolean(f.actor.trim() || f.target.trim() || f.room.trim() || f.action.trim() || f.includeListed);

export function AuditLog() {
  const { t, i18n } = useTranslation();
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }), [i18n.resolvedLanguage]);
  const [draft, setDraft] = useState<AuditFilters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<AuditFilters>(EMPTY_FILTERS);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const load = useLoad((signal) => fetchAudit(applied, cursor, signal), [applied, cursor]);

  const applyFilters = (e: FormEvent) => {
    e.preventDefault();
    setApplied({ ...draft });
    setCursors([undefined]);
  };

  const clearFilters = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setCursors([undefined]);
  };

  const older = useCallback((next: string) => {
    setCursors((c) => [...c, next]);
    window.scrollTo?.({ top: 0 });
  }, []);

  const newer = useCallback(() => {
    setCursors((c) => (c.length > 1 ? c.slice(0, -1) : c));
    window.scrollTo?.({ top: 0 });
  }, []);

  const next = load.status === "ok" && load.value !== "forbidden" ? load.value.next : null;

  return (
    <section className="staff-audit">
      <form className="staff-card staff-audit-filters" onSubmit={applyFilters}>
        <div className="staff-audit-grid">
          <label className="field">
            <span className="field-label">{t(($) => $.staff.audit.actor)}</span>
            <input
              value={draft.actor}
              onChange={(e) => setDraft((d) => ({ ...d, actor: e.target.value }))}
              placeholder={t(($) => $.staff.audit.actorPlaceholder)}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.audit.target)}</span>
            <input
              value={draft.target}
              onChange={(e) => setDraft((d) => ({ ...d, target: e.target.value }))}
              placeholder={t(($) => $.staff.audit.targetPlaceholder)}
              autoComplete="off"
            />
          </label>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.audit.room)}</span>
            <input value={draft.room} onChange={(e) => setDraft((d) => ({ ...d, room: e.target.value }))} autoComplete="off" />
          </label>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.audit.action)}</span>
            <input value={draft.action} onChange={(e) => setDraft((d) => ({ ...d, action: e.target.value }))} autoComplete="off" />
          </label>
        </div>
        <label className="staff-audit-check">
          <input
            type="checkbox"
            checked={draft.includeListed}
            onChange={(e) => {
              const includeListed = e.target.checked;
              setDraft((d) => ({ ...d, includeListed }));
              setApplied((a) => ({ ...a, includeListed }));
              setCursors([undefined]);
            }}
          />
          <span>{t(($) => $.staff.audit.includeListed)}</span>
        </label>
        <div className="staff-buttons">
          <button type="submit">{t(($) => $.staff.audit.filter)}</button>
          {(hasActiveFilters(draft) || hasActiveFilters(applied)) && (
            <button type="button" onClick={clearFilters}>
              {t(($) => $.staff.audit.clear)}
            </button>
          )}
        </div>
      </form>

      <LoadedView state={load} loading={t(($) => $.staff.audit.loading)} error={t(($) => $.staff.audit.error)}>
        {(page) =>
          page === "forbidden" ? (
            <p className="sub">{t(($) => $.staff.notStaff)}</p>
          ) : page.entries.length === 0 ? (
            <p className="sub">{t(($) => $.staff.audit.empty)}</p>
          ) : (
            <ol className="staff-list">
              {page.entries.map((entry) => (
                <AuditRow key={entry.id} entry={entry} dateFormat={dateFormat} />
              ))}
            </ol>
          )
        }
      </LoadedView>
      {(cursors.length > 1 || next) && (
        <nav className="staff-paging" aria-label={t(($) => $.staff.audit.pagingLabel)}>
          <button type="button" disabled={cursors.length <= 1} onClick={newer}>
            {t(($) => $.staff.audit.newer)}
          </button>
          <button type="button" disabled={!next} onClick={() => next && older(next)}>
            {t(($) => $.staff.audit.older)}
          </button>
        </nav>
      )}
    </section>
  );
}

function AuditRow({ entry, dateFormat }: { entry: StaffAuditEntry; dateFormat: Intl.DateTimeFormat }) {
  const { t } = useTranslation();
  const date = dateFormat.format(entry.at);
  const actor = entry.actorId === null ? t(($) => $.staff.audit.operator) : (entry.actorName ?? entry.actorId);
  const target = entry.targetAccountName ?? entry.targetAccount;
  return (
    <li className="staff-card staff-audit-row">
      <div className="staff-audit-head">
        <strong>{actor}</strong>
        <code className="staff-audit-code">{entry.action}</code>
        <span className="staff-audit-outcome">{entry.outcome}</span>
        <time className="staff-audit-time" dateTime={new Date(entry.at).toISOString()}>
          {date}
        </time>
      </div>
      {target && <p className="sub">{t(($) => $.staff.audit.targetLine, { target })}</p>}
      {entry.targetRoom && (
        <p className="sub">
          {t(($) => $.staff.audit.roomLine, { room: entry.targetRoom })}
          {entry.action === "retire_ship" && entry.outcome === "retired" && (
            <>
              {" "}
              <Link to={`/replay/${encodeURIComponent(entry.targetRoom)}`}>{t(($) => $.staff.ships.watchReplay)}</Link>
            </>
          )}
        </p>
      )}
      {entry.detail && <p className="sub">{t(($) => $.staff.audit.detailLine, { detail: entry.detail })}</p>}
    </li>
  );
}
