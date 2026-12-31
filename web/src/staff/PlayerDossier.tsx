// One player's moderation record for staff (#660), at /staff/players/<id> (`GET /api/staff/players/<id>`, audited):
// name and name history, the ship they are aboard, standing, the suggested next step, every sanction (active, ended,
// forgiven or lifted, with who issued it), reports against them, appeals and disqualifications. Staff with `sanction`
// who outrank the player also get the issue form, which lists the reports the sanction answers (#961), and Revoke
// buttons. ?game=<id> (the reports queue's link) starts the form on that game, and #sanction scrolls to it. The server checks every permission and the rank
// again; hiding a control here is only for the layout.

import {
  BAN_KINDS,
  CONDUCT_RULES,
  type ConductRule,
  FREE_INACTIVITY_GAMES,
  MAX_SANCTION_TEXT_LENGTH,
  maySanction,
  SANCTION_KINDS,
  type SanctionKind,
  type StaffIssueSanctionResponse,
  type StaffPlayerRecord,
  type StaffPlayerResponse,
  type StaffReportEntry,
  type StaffRetryRoomResponse,
  type StaffRevokeSanctionResponse,
  type StaffRole,
  type StaffSanction,
  type SuggestedSanction,
} from "@mush2/shared";
import type { TFunction } from "i18next";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { formatTime, ruleName, sanctionStatus } from "../sanctions/text.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";
import { DiscordCheck } from "./DiscordCheck.tsx";
import { ReportClosing, reasonText, SANCTION_FORM_HASH, statusText } from "./reportText.tsx";

const DAY_MS = 24 * 60 * 60 * 1000;
const RATE_LIMITED = 429;

/** Every refusal the dossier's commands can show (`staff.players.errors.*`). */
type Failure =
  | Extract<StaffIssueSanctionResponse | StaffRevokeSanctionResponse | StaffRetryRoomResponse | StaffPlayerResponse, { ok: false }>["reason"]
  | "network";

async function fetchPlayer(id: string, signal: AbortSignal): Promise<StaffPlayerResponse> {
  const response = await api.api.staff.players[":id"].$get({ param: { id } }, { init: { signal } });
  throwIfRateLimited(response);
  if ((response.status as number) >= 500) throw new Error(String(response.status));
  return (await response.json()) as StaffPlayerResponse;
}

async function postIssue(json: Parameters<typeof api.api.staff.sanctions.$post>[0]["json"]): Promise<StaffIssueSanctionResponse> {
  const response = await api.api.staff.sanctions.$post({ json });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffIssueSanctionResponse;
}

async function postRevoke(id: number, reason: string): Promise<StaffRevokeSanctionResponse> {
  const response = await api.api.staff.sanctions[":id"].revoke.$post({ param: { id: String(id) }, json: reason ? { reason } : {} });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffRevokeSanctionResponse;
}

async function postRetry(id: number): Promise<StaffRetryRoomResponse> {
  const response = await api.api.staff.sanctions[":id"]["retry-room"].$post({ param: { id: String(id) } });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return (await response.json()) as StaffRetryRoomResponse;
}

const failureText = (t: TFunction, reason: Failure) => t(($) => $.staff.players.errors[reason]);

/** The advisory next step as a sentence. */
function suggestionText(t: TFunction, s: SuggestedSanction): string {
  if (s.kind === "warning") return t(($) => $.staff.players.suggestWarning);
  if (s.durationMs === null) return t(($) => $.staff.players.suggestPermanentBan);
  return t(($) => $.staff.players.suggestBan, { count: Math.round(s.durationMs / DAY_MS) });
}

/** An account ID as its current name, or "the operator" for null. */
function nameOf(t: TFunction, player: StaffPlayerRecord, id: string | null): string {
  if (id === null) return t(($) => $.staff.players.operator);
  return player.names[id] ?? id;
}

/** The game a report, sanction or disqualification is about, with a link to its disqualifications (#663) for staff who may act on them. */
function GameLine({ roomId, linked }: { roomId: string; linked: boolean }) {
  const { t } = useTranslation();
  return (
    <p className="sub">
      {t(($) => $.staff.players.inGame, { roomId })}{" "}
      {linked && <Link to={`/staff/games/${encodeURIComponent(roomId)}`}>{t(($) => $.staff.games.record)}</Link>}
    </p>
  );
}

interface PlayerDossierProps {
  roles: StaffRole[];
  myId: string | null;
  canSanction: boolean;
  canDisqualify?: boolean;
}

export function PlayerDossier({ roles, myId, canSanction, canDisqualify = false }: PlayerDossierProps) {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
  const [search] = useSearchParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  // Moving quickly between players, an earlier answer that arrives late never replaces a newer one (`useLoad`).
  const load = useLoad((signal) => fetchPlayer(id, signal), [id]);
  const [notice, setNotice] = useState<string | null>(null);
  /** A sanction whose kick or rename didn't reach the running ship, in this visit (not stored anywhere). */
  const [retryId, setRetryId] = useState<number | null>(null);
  const [retrying, setRetrying] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `id` is a trigger: another player starts without notices.
  useEffect(() => {
    setNotice(null);
    setRetryId(null);
  }, [id]);

  const failed = useCallback((reason: Failure) => setNotice(failureText(t, reason)), [t]);

  if (load.status !== "ok") {
    return (
      <LoadedView state={load} loading={t(($) => $.staff.players.loading)} error={t(($) => $.staff.players.loadError)}>
        {() => null}
      </LoadedView>
    );
  }
  if (!load.value.ok) {
    return (
      <p role="alert">
        {failureText(t, load.value.reason)} <Link to="/staff/players">{t(($) => $.staff.players.backToSearch)}</Link>
      </p>
    );
  }

  const p = load.value.player;
  const { reload } = load;
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const mayAct = canSanction && p.accountId !== myId && maySanction(roles, p.staffRoles);

  const retry = () => {
    if (retryId === null || retrying) return;
    setRetrying(true);
    postRetry(retryId)
      .then(
        (r) => {
          if (!r.ok) {
            setRetryId(null);
            return failed(r.reason);
          }
          if (r.roomActionFailed) return setNotice(t(($) => $.staff.players.roomActionFailed));
          setRetryId(null);
          setNotice(t(($) => $.staff.players.retried));
        },
        () => failed("network"),
      )
      .finally(() => setRetrying(false));
  };

  return (
    <div className="staff-dossier">
      <p>
        <Link to="/staff/players">{t(($) => $.staff.players.backToSearch)}</Link>
      </p>
      {notice && (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      )}
      {retryId !== null && (
        <p className="staff-notice">
          <button type="button" onClick={retry} disabled={retrying}>
            {t(($) => $.staff.players.retryRoom)}
          </button>
        </p>
      )}

      <section className="staff-card" aria-labelledby="dossier-name">
        <div className="staff-who">
          <h2 id="dossier-name">{p.displayName}</h2>
          {p.staffRoles.map((role) => (
            <span key={role} className="staff-role">
              {t(($) => $.staff.roles[role])}
            </span>
          ))}
        </div>
        <p className="sub">{t(($) => $.staff.players.accountId, { id: p.accountId })}</p>
        <p className="sub">{t(($) => $.staff.players.created, { time: time(p.createdAt) })}</p>
        <p>{p.activeShip === null ? t(($) => $.staff.players.notAboard) : t(($) => $.staff.players.aboard, { roomId: p.activeShip })}</p>
        {p.nameHistory.length > 0 && (
          <>
            <h3>{t(($) => $.staff.players.nameHistory)}</h3>
            <ul className="staff-dossier-list">
              {[...p.nameHistory].reverse().map((n, i) => (
                <li key={i}>{t(($) => $.staff.players.renamed, { oldName: n.oldName, newName: n.newName, time: time(n.at) })}</li>
              ))}
            </ul>
          </>
        )}
      </section>

      <DiscordCheck key={p.accountId} accountId={p.accountId} />

      <section className="staff-card" aria-labelledby="dossier-standing">
        <h2 id="dossier-standing">{t(($) => $.staff.players.standingTitle)}</h2>
        {p.standing.status === "ok" && <p>{t(($) => $.staff.players.standingOk)}</p>}
        {p.standing.siteBan && (
          <p>{p.standing.siteBan.until === null ? t(($) => $.staff.players.siteBanPermanent) : t(($) => $.staff.players.siteBanUntil, { time: time(p.standing.siteBan.until) })}</p>
        )}
        {p.standing.gameBan && (
          <p>{p.standing.gameBan.until === null ? t(($) => $.staff.players.gameBanPermanent) : t(($) => $.staff.players.gameBanUntil, { time: time(p.standing.gameBan.until) })}</p>
        )}
        {p.standing.unacknowledgedWarning && <p>{t(($) => $.staff.players.warningPending)}</p>}
        <p>
          <strong>{suggestionText(t, p.suggestion)}</strong>
        </p>
        {p.inactivityGames > FREE_INACTIVITY_GAMES && (
          <p className="staff-highlight">{t(($) => $.staff.players.inactivityCounts, { count: p.inactivityGames, free: FREE_INACTIVITY_GAMES })}</p>
        )}
      </section>

      {mayAct && (
        <IssueForm
          // The form starts from the suggested next step, which changes when a sanction is issued or lifted: rebuild it
          // then, so a second warning isn't issued by mistake when the suggestion has moved on to a ban.
          key={`${p.sanctions.length}:${p.sanctions.filter((s) => s.revokedAt !== null).length}`}
          player={p}
          startRoomId={search.get("game") ?? ""}
          scrollsToForm={hash === SANCTION_FORM_HASH}
          onIssued={(r) => {
            // Without the hash, the form rebuilt after this doesn't scroll away from the notice.
            void navigate({ search: search.toString() }, { replace: true });
            window.scrollTo(0, 0);
            setNotice(r.roomActionFailed ? t(($) => $.staff.players.roomActionFailed) : t(($) => $.staff.players.issued));
            setRetryId(r.roomActionFailed ? r.sanction.id : null);
            reload();
          }}
          onFailed={failed}
        />
      )}

      <section aria-labelledby="dossier-sanctions">
        <h2 id="dossier-sanctions">{t(($) => $.staff.players.sanctionsTitle)}</h2>
        {p.sanctions.length === 0 ? (
          <p className="sub">{t(($) => $.staff.players.noSanctions)}</p>
        ) : (
          <ul className="staff-list">
            {[...p.sanctions].reverse().map((s) => (
              <SanctionRow
                key={s.id}
                sanction={s}
                player={p}
                canRevoke={mayAct && s.revokedAt === null}
                canDisqualify={canDisqualify}
                onRevoked={() => {
                  setNotice(t(($) => $.staff.players.revoked));
                  if (retryId === s.id) setRetryId(null);
                  reload();
                }}
                onFailed={failed}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="dossier-reports">
        <h2 id="dossier-reports">{t(($) => $.staff.players.reportsTitle)}</h2>
        {p.reports.length === 0 ? (
          <p className="sub">{t(($) => $.staff.players.noReports)}</p>
        ) : (
          <ul className="staff-list">
            {p.reports.map((r) => (
              <li key={r.id} className="staff-card staff-row">
                <div className="staff-who">
                  <strong>{reasonText(t, r.reason)}</strong>
                  <span className="staff-role">{statusText(t, r)}</span>
                </div>
                <p className="sub">{t(($) => $.staff.players.reportedBy, { name: nameOf(t, p, r.reporterId), time: time(r.createdAt) })}</p>
                <GameLine roomId={r.roomId} linked={canDisqualify} />
                {r.note && <p className="staff-quote">{r.note}</p>}
                <ReportClosing report={r} nameOf={(closer) => nameOf(t, p, closer)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="dossier-appeals">
        <h2 id="dossier-appeals">{t(($) => $.staff.players.appealsTitle)}</h2>
        {p.appeals.length === 0 ? (
          <p className="sub">{t(($) => $.staff.players.noAppeals)}</p>
        ) : (
          <ul className="staff-list">
            {[...p.appeals].reverse().map((a) => (
              <li key={a.id} className="staff-card staff-row">
                <div className="staff-who">
                  <strong>{t(($) => $.staff.players.appealOf, { id: a.sanctionId })}</strong>
                  <span className="staff-role">{t(($) => $.staff.players.appealStatus[a.status])}</span>
                </div>
                <p className="sub">{t(($) => $.staff.players.appealed, { time: time(a.createdAt) })}</p>
                <p className="staff-quote">{a.message}</p>
                {a.resolvedAt !== null && <p className="sub">{t(($) => $.staff.players.resolvedBy, { name: nameOf(t, p, a.resolvedBy), time: time(a.resolvedAt) })}</p>}
                {a.resolutionNote && <p>{t(($) => $.staff.players.note, { note: a.resolutionNote })}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {p.disqualifications.length > 0 && (
        <section aria-labelledby="dossier-dqs">
          <h2 id="dossier-dqs">{t(($) => $.staff.players.disqualificationsTitle)}</h2>
          <ul className="staff-list">
            {[...p.disqualifications].reverse().map((d) => (
              <li key={d.id} className="staff-card staff-row">
                <GameLine roomId={d.roomId} linked={canDisqualify} />
                <p className="sub">{t(($) => $.staff.players.issuedBy, { name: nameOf(t, p, d.issuedBy), time: time(d.issuedAt) })}</p>
                {d.ruleCode && <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, d.ruleCode) })}</p>}
                {d.reason && <p>{t(($) => $.sanctions.reason, { reason: d.reason })}</p>}
                {d.reversedAt !== null && <p>{t(($) => $.staff.players.reversedBy, { name: nameOf(t, p, d.reversedBy), time: time(d.reversedAt) })}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function SanctionRow({
  sanction: s,
  player,
  canRevoke,
  canDisqualify,
  onRevoked,
  onFailed,
}: {
  sanction: StaffSanction;
  player: StaffPlayerRecord;
  canRevoke: boolean;
  canDisqualify: boolean;
  onRevoked: () => void;
  onFailed: (reason: Failure) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const answeredReports = player.reports.filter((r) => r.sanctions.some((link) => link.sanctionId === s.id));
  const liftedText = (at: number) =>
    s.revokedViaAppealId !== null
      ? t(($) => $.staff.players.liftedOnAppeal, { time: time(at) })
      : t(($) => $.staff.players.liftedBy, { name: nameOf(t, player, s.revokedBy), time: time(at) });
  const status = s.revokedAt !== null ? liftedText(s.revokedAt) : sanctionStatus(t, i18n.resolvedLanguage, s);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    postRevoke(s.id, reason.trim())
      .then(
        (r) => {
          if (!r.ok) return onFailed(r.reason);
          setOpen(false);
          setReason("");
          onRevoked();
        },
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };
  return (
    <li className={s.revokedAt !== null || s.forgiven ? "staff-card staff-row staff-sanction-inactive" : "staff-card staff-row"}>
      <div className="staff-who">
        <strong>{t(($) => $.sanctions.kinds[s.kind])}</strong>
        {s.forgiven && <span className="staff-role">{t(($) => $.staff.players.forgiven)}</span>}
        {s.revokedAt !== null && <span className="staff-role">{t(($) => $.staff.players.lifted)}</span>}
      </div>
      <p className="sub">{t(($) => $.staff.players.issuedBy, { name: nameOf(t, player, s.issuedBy), time: time(s.issuedAt) })}</p>
      {status && <p>{status}</p>}
      <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, s.ruleCode) })}</p>
      {s.reason && <p>{t(($) => $.sanctions.reason, { reason: s.reason })}</p>}
      {s.staffNote && <p className="staff-quote">{t(($) => $.staff.players.staffNote, { note: s.staffNote })}</p>}
      {s.roomId && <GameLine roomId={s.roomId} linked={canDisqualify} />}
      {s.kickedRoomId && <p className="sub">{t(($) => $.staff.players.kickedFrom, { roomId: s.kickedRoomId })}</p>}
      {s.resetName && <p>{t(($) => $.staff.players.resetTo, { name: s.resetName })}</p>}
      {s.revokeReason && <p>{t(($) => $.staff.players.revokeReasonLine, { reason: s.revokeReason })}</p>}
      {answeredReports.length > 0 && (
        <>
          <p>{t(($) => $.staff.players.reportsBehind)}</p>
          <ul className="staff-dossier-list">
            {answeredReports.map((r) => (
              <li key={r.id}>{reportLine(t, i18n.resolvedLanguage, player, r)}</li>
            ))}
          </ul>
        </>
      )}
      {canRevoke && !open && (
        <button type="button" className="warning staff-revoke" onClick={() => setOpen(true)}>
          {t(($) => $.staff.players.revoke)}
        </button>
      )}
      {canRevoke && open && (
        <form className="staff-revoke-form" onSubmit={submit}>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.reasonOptional)}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} autoComplete="off" />
          </label>
          <div className="staff-buttons">
            <button type="submit" className="warning" disabled={busy}>
              {t(($) => $.staff.players.revoke)}
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              {t(($) => $.staff.cancel)}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}

/** A report in one line: its reason, reporter, time and game. */
function reportLine(t: TFunction, language: string | undefined, player: StaffPlayerRecord, r: StaffReportEntry): string {
  const reason = reasonText(t, r.reason);
  const reported = t(($) => $.staff.players.reportedBy, { name: nameOf(t, player, r.reporterId), time: formatTime(language, r.createdAt) });
  const game = t(($) => $.staff.players.inGame, { roomId: r.roomId });
  return [reason, reported, game].join(" · ");
}

/** The form's starting kind and length: the suggested next step. */
function fromSuggestion(s: SuggestedSanction): { kind: SanctionKind; days: string; permanent: boolean } {
  if (s.kind === "warning") return { kind: "warning", days: "1", permanent: false };
  return { kind: "game_ban", days: s.durationMs === null ? "1" : String(Math.round(s.durationMs / DAY_MS)), permanent: s.durationMs === null };
}

function IssueForm({
  player,
  startRoomId,
  scrollsToForm,
  onIssued,
  onFailed,
}: {
  player: StaffPlayerRecord;
  startRoomId: string;
  /** Opened from the queue's Sanction button: start at the form. */
  scrollsToForm: boolean;
  onIssued: (r: Extract<StaffIssueSanctionResponse, { ok: true }>) => void;
  onFailed: (reason: Failure) => void;
}) {
  const { t, i18n } = useTranslation();
  const start = fromSuggestion(player.suggestion);
  const [kind, setKind] = useState<SanctionKind>(start.kind);
  const [rule, setRule] = useState<ConductRule>(CONDUCT_RULES[0]!);
  const [days, setDays] = useState(start.days);
  const [permanent, setPermanent] = useState(start.permanent);
  const [alsoKick, setAlsoKick] = useState(false);
  const [roomId, setRoomId] = useState(startRoomId);
  /** The reports the moderator ticked or unticked, by id; the others follow the game typed above them. */
  const [ticks, setTicks] = useState<Record<number, boolean>>({});
  const [reason, setReason] = useState("");
  const [staffNote, setStaffNote] = useState("");
  const [busy, setBusy] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const isBan = BAN_KINDS.includes(kind);
  const dayCount = Number(days);
  const validDays = Number.isInteger(dayCount) && dayCount > 0;
  const blocked = (kind === "kick" && player.activeShip === null) || (isBan && !permanent && !validDays);

  useEffect(() => {
    if (scrollsToForm) formRef.current?.scrollIntoView();
  }, [scrollsToForm]);

  const offered = player.reports.filter((r) => r.status === "open" || r.outcome === "upheld");
  const isTicked = (r: StaffReportEntry) => ticks[r.id] ?? (r.status === "open" && r.roomId === roomId.trim());
  const reportIds = offered.filter(isTicked).map((r) => r.id);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy || blocked) return;
    setBusy(true);
    postIssue({
      accountId: player.accountId,
      kind,
      ruleCode: rule,
      ...(reason.trim() && { reason: reason.trim() }),
      ...(staffNote.trim() && { staffNote: staffNote.trim() }),
      ...(isBan && { durationMs: permanent ? null : dayCount * DAY_MS }),
      ...(kind === "game_ban" && alsoKick && { alsoKick: true }),
      ...(roomId.trim() && { roomId: roomId.trim() }),
      ...(reportIds.length > 0 && { reportIds }),
    })
      .then(
        (r) => {
          if (!r.ok) return onFailed(r.reason);
          setReason("");
          setStaffNote("");
          setRoomId("");
          setTicks({});
          onIssued(r);
        },
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };

  return (
    <form ref={formRef} className="staff-card staff-issue" onSubmit={submit}>
      <h2>{t(($) => $.staff.players.issueTitle)}</h2>
      <div className="staff-audit-grid">
        <label className="field">
          <span className="field-label">{t(($) => $.staff.players.kind)}</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as SanctionKind)}>
            {SANCTION_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(($) => $.sanctions.kinds[k])}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t(($) => $.staff.players.rule)}</span>
          <select value={rule} onChange={(e) => setRule(e.target.value as ConductRule)}>
            {CONDUCT_RULES.map((r) => (
              <option key={r} value={r}>
                {ruleName(i18n.resolvedLanguage, r)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {isBan && (
        <div className="staff-issue-duration">
          <label className="staff-audit-check">
            <input type="checkbox" checked={permanent} onChange={(e) => setPermanent(e.target.checked)} />
            {t(($) => $.staff.players.permanent)}
          </label>
          {!permanent && (
            <label className="field">
              <span className="field-label">{t(($) => $.staff.players.days)}</span>
              <input type="number" inputMode="numeric" min={1} step={1} value={days} onChange={(e) => setDays(e.target.value)} required />
            </label>
          )}
        </div>
      )}
      {kind === "game_ban" && (
        <label className="staff-audit-check">
          <input type="checkbox" checked={alsoKick} onChange={(e) => setAlsoKick(e.target.checked)} />
          {t(($) => $.staff.players.alsoKick)}
        </label>
      )}
      {kind === "game_ban" && alsoKick && player.activeShip === null && <p className="sub">{t(($) => $.staff.players.alsoKickNoShip)}</p>}
      {kind === "site_ban" && <p className="sub">{t(($) => $.staff.players.siteBanKicks)}</p>}
      {kind === "kick" && player.activeShip === null && <p className="sub">{t(($) => $.staff.players.kickNoShip)}</p>}
      {kind === "name_reset" && <p className="sub">{t(($) => $.staff.players.nameResetHint)}</p>}
      <label className="field">
        <span className="field-label">{t(($) => $.staff.players.gameOptional)}</span>
        <input value={roomId} onChange={(e) => setRoomId(e.target.value)} maxLength={64} autoComplete="off" />
      </label>
      {offered.length > 0 && (
        <fieldset className="field staff-issue-reports">
          <legend className="field-label">{t(($) => $.staff.players.reportsAnswered)}</legend>
          <p className="sub">{t(($) => $.staff.players.reportsAnsweredHint)}</p>
          {offered.map((r) => (
            <label key={r.id} className="staff-audit-check">
              <input type="checkbox" checked={isTicked(r)} onChange={(e) => setTicks({ ...ticks, [r.id]: e.target.checked })} />
              <span>
                {reportLine(t, i18n.resolvedLanguage, player, r)}
                {r.status === "closed" && ` · ${statusText(t, r)}`}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="field">
        <span className="field-label">{t(($) => $.staff.players.reasonForPlayer)}</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} rows={3} />
      </label>
      <label className="field">
        <span className="field-label">{t(($) => $.staff.players.staffNoteLabel)}</span>
        <textarea value={staffNote} onChange={(e) => setStaffNote(e.target.value)} maxLength={MAX_SANCTION_TEXT_LENGTH} rows={3} />
      </label>
      <button type="submit" className="warning" disabled={busy || blocked}>
        {t(($) => $.staff.players.issue)}
      </button>
    </form>
  );
}
