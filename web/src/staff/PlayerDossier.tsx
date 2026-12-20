// One player's moderation record for staff (#660), at /staff/players/<id> (`GET /api/staff/players/<id>`, audited):
// name and name history, the ship they are aboard, standing, the suggested next step, every sanction (active, ended,
// forgiven or lifted, with who issued it), reports against them, appeals and disqualifications. Staff with `sanction`
// who outrank the player also get the issue form and Revoke buttons. The server checks every permission and the rank
// again; hiding a control here is only for the layout.

import {
  BAN_KINDS,
  CONDUCT_RULES,
  type ConductRule,
  FREE_INACTIVITY_GAMES,
  MAX_SANCTION_TEXT_LENGTH,
  maySanction,
  REPORT_REASONS,
  SANCTION_KINDS,
  type SanctionKind,
  type StaffIssueSanctionResponse,
  type StaffPlayerRecord,
  type StaffPlayerResponse,
  type StaffRetryRoomResponse,
  type StaffRevokeSanctionResponse,
  type StaffRole,
  type StaffSanction,
  type SuggestedSanction,
  WARNING_KINDS,
} from "@mush2/shared";
import type { TFunction } from "i18next";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { formatTime, ruleName } from "../sanctions/text.ts";
import { LoadedView, useLoad } from "../useLoad.tsx";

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

export function PlayerDossier({ roles, myId, canSanction }: { roles: StaffRole[]; myId: string | null; canSanction: boolean }) {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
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
          onIssued={(r) => {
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
                  <strong>{(REPORT_REASONS as readonly string[]).includes(r.reason) ? t(($) => $.report.reasons[r.reason as (typeof REPORT_REASONS)[number]]) : r.reason}</strong>
                  <span className="staff-role">{r.status === "open" ? t(($) => $.staff.players.reportOpen) : t(($) => $.staff.players.reportClosed)}</span>
                </div>
                <p className="sub">{t(($) => $.staff.players.reportedBy, { name: nameOf(t, p, r.reporterId), time: time(r.createdAt) })}</p>
                <p className="sub">{t(($) => $.staff.players.inGame, { roomId: r.roomId })}</p>
                {r.note && <p className="staff-quote">{r.note}</p>}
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
                <p>{t(($) => $.staff.players.inGame, { roomId: d.roomId })}</p>
                <p className="sub">{t(($) => $.staff.players.issuedBy, { name: nameOf(t, p, d.issuedBy), time: time(d.issuedAt) })}</p>
                {d.ruleCode && <p>{t(($) => $.sanctions.rule, { rule: ruleName(t, d.ruleCode) })}</p>}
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
  onRevoked,
  onFailed,
}: {
  sanction: StaffSanction;
  player: StaffPlayerRecord;
  canRevoke: boolean;
  onRevoked: () => void;
  onFailed: (reason: Failure) => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const time = (ms: number) => formatTime(i18n.resolvedLanguage, ms);
  const isBan = BAN_KINDS.includes(s.kind);
  const isWarning = WARNING_KINDS.includes(s.kind);
  const status =
    s.revokedAt !== null
      ? s.revokedViaAppealId !== null
        ? t(($) => $.staff.players.liftedOnAppeal, { time: time(s.revokedAt) })
        : t(($) => $.staff.players.liftedBy, { name: nameOf(t, player, s.revokedBy), time: time(s.revokedAt) })
      : isBan
        ? s.expiresAt === null
          ? t(($) => $.sanctions.status.permanent)
          : s.expiresAt > Date.now()
            ? t(($) => $.sanctions.status.active, { time: time(s.expiresAt) })
            : t(($) => $.sanctions.status.ended, { time: time(s.expiresAt) })
        : isWarning
          ? s.acknowledgedAt !== null
            ? t(($) => $.sanctions.status.acknowledged, { time: time(s.acknowledgedAt) })
            : t(($) => $.sanctions.status.unacknowledged)
          : null;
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
      <p>{t(($) => $.sanctions.rule, { rule: ruleName(t, s.ruleCode) })}</p>
      {s.reason && <p>{t(($) => $.sanctions.reason, { reason: s.reason })}</p>}
      {s.staffNote && <p className="staff-quote">{t(($) => $.staff.players.staffNote, { note: s.staffNote })}</p>}
      {s.roomId && <p className="sub">{t(($) => $.staff.players.inGame, { roomId: s.roomId })}</p>}
      {s.kickedRoomId && <p className="sub">{t(($) => $.staff.players.kickedFrom, { roomId: s.kickedRoomId })}</p>}
      {s.resetName && <p>{t(($) => $.staff.players.resetTo, { name: s.resetName })}</p>}
      {s.revokeReason && <p>{t(($) => $.staff.players.revokeReasonLine, { reason: s.revokeReason })}</p>}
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

/** The form's starting kind and length: the suggested next step. */
function fromSuggestion(s: SuggestedSanction): { kind: SanctionKind; days: string; permanent: boolean } {
  if (s.kind === "warning") return { kind: "warning", days: "1", permanent: false };
  return { kind: "game_ban", days: s.durationMs === null ? "1" : String(Math.round(s.durationMs / DAY_MS)), permanent: s.durationMs === null };
}

function IssueForm({
  player,
  onIssued,
  onFailed,
}: {
  player: StaffPlayerRecord;
  onIssued: (r: Extract<StaffIssueSanctionResponse, { ok: true }>) => void;
  onFailed: (reason: Failure) => void;
}) {
  const { t } = useTranslation();
  const start = fromSuggestion(player.suggestion);
  const [kind, setKind] = useState<SanctionKind>(start.kind);
  const [rule, setRule] = useState<ConductRule>(CONDUCT_RULES[0]);
  const [days, setDays] = useState(start.days);
  const [permanent, setPermanent] = useState(start.permanent);
  const [alsoKick, setAlsoKick] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [reason, setReason] = useState("");
  const [staffNote, setStaffNote] = useState("");
  const [busy, setBusy] = useState(false);
  const isBan = BAN_KINDS.includes(kind);
  const dayCount = Number(days);
  const validDays = Number.isInteger(dayCount) && dayCount > 0;
  const blocked = (kind === "kick" && player.activeShip === null) || (isBan && !permanent && !validDays);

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
    })
      .then(
        (r) => {
          if (!r.ok) return onFailed(r.reason);
          setReason("");
          setStaffNote("");
          setRoomId("");
          onIssued(r);
        },
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };

  return (
    <form className="staff-card staff-issue" onSubmit={submit}>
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
                {t(($) => $.sanctions.rules[r])}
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
