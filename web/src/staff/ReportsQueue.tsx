// The staff reports queue (#961), at /staff/reports (`GET /api/staff/reports`, audited): open reports grouped by game and
// reported player, or with ?show=closed the closed ones; ?sort= orders the groups. A group's reports, with the reported
// messages in their stored chat context, load when it is opened. The moderator then sanctions the player, links the
// reports to a sanction the player already has, or dismisses them. Closing sends the ids that were on screen, so a report
// filed since stays open. The server checks the permissions again.

import {
  CHAT_CHANNELS,
  characterUsername,
  MAX_REPORT_IDS,
  REPORT_SORTS,
  type LinkableSanction,
  type ReportContextMessage,
  type ReportedWriting,
  type ReportSort,
  type ReportStatus,
  type StaffCloseReportsRequest,
  type StaffCloseReportsResponse,
  type StaffReportDetail,
  type StaffReportGroup,
  type StaffReportGroupResponse,
  type StaffReportsResponse,
} from "@mush2/shared";
import type { TFunction } from "i18next";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useNavigate, useSearchParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { formatTime } from "../sanctions/text.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";
import { ReportClosing, reasonText, SANCTION_FORM_HASH, statusText } from "./reportText.tsx";

type Failure = Extract<StaffCloseReportsResponse, { ok: false }>["reason"] | "network";

/** What the signed-in staff member may do here. */
interface Permissions {
  canClose: boolean;
  canSanction: boolean;
  canViewPlayers: boolean;
}

const RATE_LIMITED = 429;

async function fetchGroups(show: ReportStatus, sort: ReportSort, cursor: string | null, signal: AbortSignal): Promise<StaffReportsResponse> {
  const query = { show, sort, ...(cursor !== null && { cursor }) };
  const response = await api.api.staff.reports.$get({ query }, { init: { signal } });
  throwIfRateLimited(response);
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffReportsResponse;
}

async function fetchGroup(group: StaffReportGroup, show: ReportStatus, signal: AbortSignal): Promise<StaffReportGroupResponse> {
  const query = { room: group.roomId, account: group.accountId, show };
  const response = await api.api.staff.reports.group.$get({ query }, { init: { signal } });
  throwIfRateLimited(response);
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffReportGroupResponse;
}

async function postClose(json: StaffCloseReportsRequest): Promise<StaffCloseReportsResponse> {
  const response = await api.api.staff.reports.close.$post({ json });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffCloseReportsResponse;
}

/** The player's record, its sanction form starting on this game with its reports ticked. */
const recordPath = (g: StaffReportGroup) => `/staff/players/${encodeURIComponent(g.accountId)}?game=${encodeURIComponent(g.roomId)}`;

const pathFor = (show: ReportStatus, sort: ReportSort) => `/staff/reports?${new URLSearchParams({ show, sort })}`;

export function ReportsQueue({ canClose, canSanction, canViewPlayers }: Permissions) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const show: ReportStatus = params.get("show") === "closed" ? "closed" : "open";
  const sort = REPORT_SORTS.find((s) => s === params.get("sort")) ?? "newest";
  const linkClass = (value: ReportStatus) => (value === show ? "staff-section-link active" : "staff-section-link");
  return (
    <section className="staff-reports">
      <nav className="staff-sections" aria-label={t(($) => $.staff.reports.showLabel)}>
        <NavLink to={pathFor("open", sort)} className={linkClass("open")} aria-current={show === "open" ? "page" : false}>
          {t(($) => $.staff.reports.showOpen)}
        </NavLink>
        <NavLink to={pathFor("closed", sort)} className={linkClass("closed")} aria-current={show === "closed" ? "page" : false}>
          {t(($) => $.staff.reports.showClosed)}
        </NavLink>
      </nav>
      <label className="field staff-report-sort">
        <span className="field-label">{t(($) => $.staff.reports.sortLabel)}</span>
        <select value={sort} onChange={(e) => setParams({ show, sort: e.target.value }, { replace: true })}>
          {REPORT_SORTS.map((s) => (
            <option key={s} value={s}>
              {t(($) => $.staff.reports.sorts[s])}
            </option>
          ))}
        </select>
      </label>
      <GroupPages key={`${show}:${sort}`} show={show} sort={sort} canClose={canClose} canSanction={canSanction} canViewPlayers={canViewPlayers} />
    </section>
  );
}

function GroupPages({ show, sort, canClose, canSanction, canViewPlayers }: { show: ReportStatus; sort: ReportSort } & Permissions) {
  const { t } = useTranslation();
  /** The cursor of each page up to this one; the first page's is null. */
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [notice, setNotice] = useState<string | null>(null);
  const cursor = cursors.at(-1) ?? null;
  const load = useLoad((signal) => fetchGroups(show, sort, cursor, signal), [show, sort, cursor]);
  const next = load.status === "ok" && load.value.ok ? load.value.next : null;
  const isEmpty = load.status === "ok" && load.value.ok && load.value.groups.length === 0;
  const isLaterPage = cursors.length > 1;
  const leavesPage = isEmpty && isLaterPage;

  // Closing the last group of a later page empties it, while the pages before it may still have some.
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
      <LoadedView state={load} loading={t(($) => $.staff.reports.loading)} error={t(($) => $.staff.reports.loadError)}>
        {(page, reload) =>
          !page.ok ? (
            <p role="alert">{t(($) => $.staff.reports.errors[page.reason])}</p>
          ) : leavesPage ? null : page.groups.length === 0 ? (
            <p className="sub">{show === "open" ? t(($) => $.staff.reports.noneOpen) : t(($) => $.staff.reports.noneClosed)}</p>
          ) : (
            <ul className="staff-list">
              {page.groups.map((g) => (
                <GroupCard
                  key={`${g.roomId}:${g.accountId}`}
                  group={g}
                  show={show}
                  name={page.names[g.accountId] ?? g.accountId}
                  canClose={canClose}
                  canSanction={canSanction}
                  canViewPlayers={canViewPlayers}
                  onClosed={(closed) => {
                    setNotice(closed === 0 ? t(($) => $.staff.reports.alreadyClosed) : t(($) => $.staff.reports.closed, { count: closed }));
                    reload();
                  }}
                />
              ))}
            </ul>
          )
        }
      </LoadedView>
      {(isLaterPage || next !== null) && (
        <nav className="staff-paging" aria-label={t(($) => $.staff.reports.pagingLabel)}>
          <button type="button" disabled={!isLaterPage} onClick={() => setCursors((c) => c.slice(0, -1))}>
            {t(($) => $.staff.reports.previous)}
          </button>
          <button type="button" disabled={next === null} onClick={() => setCursors((c) => [...c, next])}>
            {t(($) => $.staff.reports.next)}
          </button>
        </nav>
      )}
    </>
  );
}

function GroupCard({
  group: g,
  show,
  name,
  canClose,
  canSanction,
  canViewPlayers,
  onClosed,
}: {
  group: StaffReportGroup;
  show: ReportStatus;
  name: string;
  onClosed: (closed: number) => void;
} & Permissions) {
  const { t, i18n } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  return (
    <li className="staff-card staff-row">
      <div className="staff-who">
        {canViewPlayers ? <Link to={recordPath(g)}>{name}</Link> : <strong>{name}</strong>}
        <strong>{t(($) => $.staff.reports.count, { count: g.count })}</strong>
      </div>
      <p className="sub">
        {g.count === 1
          ? t(($) => $.staff.reports.sentAt, { time: time(g.newestAt) })
          : t(($) => $.staff.reports.sentBetween, { oldest: time(g.oldestAt), newest: time(g.newestAt) })}
      </p>
      <p className="sub">
        {t(($) => $.staff.players.inGame, { roomId: g.roomId })}{" "}
        {g.finished ? <Link to={`/replay/${encodeURIComponent(g.roomId)}`}>{t(($) => $.staff.ships.watchReplay)}</Link> : t(($) => $.staff.reports.unfinished)}
      </p>
      <div className="staff-buttons">
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? t(($) => $.staff.reports.hide) : t(($) => $.staff.reports.view)}
        </button>
      </div>
      {isOpen && <GroupReports group={g} show={show} canClose={canClose && show === "open"} canSanction={canSanction && canViewPlayers} onClosed={onClosed} />}
    </li>
  );
}

function GroupReports({
  group: g,
  show,
  canClose,
  canSanction,
  onClosed,
}: {
  group: StaffReportGroup;
  show: ReportStatus;
  canClose: boolean;
  canSanction: boolean;
  onClosed: (closed: number) => void;
}) {
  const { t } = useTranslation();
  // The count and newest time change when a reload finds the group changed: read its reports again.
  const load = useLoad((signal) => fetchGroup(g, show, signal), [g.roomId, g.accountId, show, g.count, g.newestAt]);
  return (
    <LoadedView state={load} loading={t(($) => $.staff.reports.loading)} error={t(($) => $.staff.reports.loadError)}>
      {(value) => {
        if (!value.ok) return <p role="alert">{t(($) => $.staff.reports.errors[value.reason])}</p>;
        const { reports, names, linkable } = value;
        if (reports.length === 0) return <p>{t(($) => $.staff.reports.alreadyClosed)}</p>;
        return (
          <>
            <ul className="staff-report-list">
              {reports.map((r) => (
                <ReportItem key={r.id} report={r} names={names} finished={g.finished} />
              ))}
            </ul>
            {canClose && <CloseForm group={g} reportIds={reports.map((r) => r.id)} linkable={linkable} canSanction={canSanction} onClosed={onClosed} />}
          </>
        );
      }}
    </LoadedView>
  );
}

function ReportItem({ report: r, names, finished }: { report: StaffReportDetail; names: Record<string, string>; finished: boolean }) {
  const { t, i18n } = useTranslation();
  const nameOf = (id: string | null) => (id === null ? t(($) => $.staff.players.operator) : (names[id] ?? id));
  const time = formatTime(i18n.resolvedLanguage, r.createdAt);
  return (
    <li className="staff-report">
      <div className="staff-who">
        <strong>{reasonText(t, r.reason)}</strong>
        {r.status === "closed" && <span className="staff-role">{statusText(t, r)}</span>}
      </div>
      <p className="sub">{t(($) => $.staff.players.reportedBy, { name: nameOf(r.reporterId), time })}</p>
      {r.cycle !== null && (
        <p>
          {t(($) => $.staff.reports.cycle, { cycle: r.cycle })}{" "}
          {finished && <Link to={`/replay/${encodeURIComponent(r.roomId)}?cycle=${r.cycle}`}>{t(($) => $.staff.reports.replayAtCycle)}</Link>}
        </p>
      )}
      {r.note && <p className="staff-quote">{r.note}</p>}
      <ReportClosing report={r} nameOf={nameOf} />
      {r.context && <Context messages={r.context} />}
      {r.writing && <Writing kind={r.targetKind} writing={r.writing} />}
    </li>
  );
}

/** A channel's name for staff. Private channels, threads, planets and rooms go by their id. */
function channelText(t: TFunction, channel: string): string {
  if (channel === "mush") return t(($) => $.staff.reports.channels.mush);
  if (channel === "graveyard") return t(($) => $.staff.reports.channels.graveyard);
  if (channel === "announcements") return t(($) => $.staff.reports.channels.announcements);
  const feature = CHAT_CHANNELS.find((c) => c === channel);
  if (feature) return t(($) => $.staff.reports.channels[feature]);
  if (channel.startsWith("pc-")) return t(($) => $.staff.reports.channels.private, { id: channel });
  if (channel.startsWith("th-")) return t(($) => $.staff.reports.channels.thread, { id: channel });
  if (channel.startsWith("sp-")) return t(($) => $.staff.reports.channels.planet, { id: channel });
  if (channel.startsWith("room-")) return t(($) => $.staff.reports.channels.room, { id: channel.slice("room-".length) });
  return channel;
}

/** The chat stored with a message report, with the reported message marked. */
function Context({ messages }: { messages: ReportContextMessage[] }) {
  const { t } = useTranslation();
  return (
    <ol className="staff-report-context" aria-label={t(($) => $.staff.reports.contextLabel)}>
      {messages.map((m) => (
        <ContextMessage key={m.id} message={m} />
      ))}
    </ol>
  );
}

/** The reported joke or post-it (#978), as it was. */
function Writing({ kind, writing }: { kind: string; writing: ReportedWriting }) {
  const { t, i18n } = useTranslation();
  const time = formatTime(i18n.resolvedLanguage, writing.at);
  const isJoke = kind === "joke";
  return (
    <div className="staff-report-message staff-highlight">
      <p>{isJoke ? t(($) => $.staff.reports.reportedJoke) : t(($) => $.staff.reports.reportedPostIt)}</p>
      <p className="sub">{t(($) => $.staff.reports.writtenAt, { time })}</p>
      <p className="staff-report-text">{writing.text}</p>
    </div>
  );
}

function ContextMessage({ message: m }: { message: ReportContextMessage }) {
  const { t, i18n } = useTranslation();
  const speaker = m.from === null ? t(($) => $.staff.reports.gameSpeaker) : m.character ? characterUsername(m.character) : m.from;
  const time = m.at === undefined ? null : formatTime(i18n.resolvedLanguage, m.at);
  return (
    <li className={m.cited ? "staff-report-message staff-highlight" : "staff-report-message"}>
      {m.cited && <p>{t(($) => $.staff.reports.reportedMessage)}</p>}
      <p className="sub">
        <strong>{speaker}</strong> · {channelText(t, m.channel)}
        {time !== null && ` · ${time}`}
        {m.viaCamera && ` · ${t(($) => $.staff.reports.viaCamera)}`}
      </p>
      <p className="staff-report-text">{m.system ? t(($) => $.staff.reports.systemMessage) : m.text}</p>
    </li>
  );
}

/**
 * What to do with the reports on screen: sanction the player (the record's form, with this game's reports ticked), link
 * them to a sanction the player already has, or dismiss them. The last two ask for a confirmation.
 */
function CloseForm({
  group: g,
  reportIds,
  linkable,
  canSanction,
  onClosed,
}: {
  group: StaffReportGroup;
  reportIds: number[];
  linkable: LinkableSanction[];
  canSanction: boolean;
  onClosed: (closed: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [step, setStep] = useState<"choose" | "link" | "dismiss">("choose");
  const [chosenId, setChosenId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const ids = reportIds.slice(0, MAX_REPORT_IDS);

  if (step === "choose") {
    return (
      <div className="staff-buttons">
        {canSanction && (
          <button type="button" className="warning" onClick={() => navigate(`${recordPath(g)}${SANCTION_FORM_HASH}`)}>
            {t(($) => $.staff.reports.sanction)}
          </button>
        )}
        {linkable.length > 0 && (
          <button type="button" onClick={() => setStep("link")}>
            {t(($) => $.staff.reports.link)}
          </button>
        )}
        <button type="button" onClick={() => setStep("dismiss")}>
          {t(($) => $.staff.reports.dismiss)}
        </button>
      </div>
    );
  }

  const isLink = step === "link";
  const linkedId = chosenId ?? linkable[0]?.sanctionId ?? null;
  const sanctionId = isLink ? linkedId : null;
  // Without a sanction the reports would be dismissed instead.
  const isMissingSanction = isLink && sanctionId === null;
  const optionText = (s: LinkableSanction) =>
    t(($) => $.staff.reports.linkOption, { id: s.sanctionId, kind: t(($) => $.sanctions.kinds[s.kind]), time: formatTime(i18n.resolvedLanguage, s.issuedAt) });

  const confirm = () => {
    if (busy || isMissingSanction) return;
    setBusy(true);
    setFailure(null);
    postClose({ roomId: g.roomId, accountId: g.accountId, reportIds: ids, sanctionId })
      .then(
        (r) => {
          if (!r.ok) return setFailure(r.reason);
          setStep("choose");
          onClosed(r.closed);
        },
        () => setFailure("network"),
      )
      .finally(() => setBusy(false));
  };
  return (
    <div className="staff-report-close">
      {isLink ? (
        <>
          <p>{t(($) => $.staff.reports.linkHint, { count: ids.length })}</p>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.reports.linkLabel)}</span>
            <select value={linkedId ?? ""} onChange={(e) => setChosenId(Number(e.target.value))}>
              {linkable.map((s) => (
                <option key={s.sanctionId} value={s.sanctionId}>
                  {optionText(s)}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : (
        <p>{t(($) => $.staff.reports.confirmDismiss, { count: ids.length })}</p>
      )}
      <div className="staff-buttons">
        <button type="button" className="warning" disabled={busy || isMissingSanction} onClick={confirm}>
          {isLink ? t(($) => $.staff.reports.link) : t(($) => $.staff.reports.dismiss)}
        </button>
        <button
          type="button"
          onClick={() => {
            setStep("choose");
            setFailure(null);
          }}
        >
          {t(($) => $.staff.cancel)}
        </button>
      </div>
      {failure && <p role="alert">{t(($) => $.staff.reports.errors[failure])}</p>}
    </div>
  );
}
