// The central staff page (#352, #77), at /staff/*: URL-addressable sections filtered by the signed-in account's
// permissions in shared's role table (Staff at /staff, Running ships, Players with each player's record at
// /staff/players/<id> (#660), Games with each game's disqualifications at /staff/games/<id> (#663), Reports at /staff/reports (#961), Appeals at /staff/appeals (#662), and Audit log at /staff/audit). Showing a section
// or control here is only for the layout: the server checks the permission on every call (server/src/staff.ts).

import {
  hasPermission,
  MAX_STAFF_REASON_LENGTH,
  type MeResponse,
  ROLE_TABLE,
  type StaffGrant,
  type StaffGrantResponse,
  type StaffPermission,
  type StaffRevokeResponse,
  type StaffRole,
} from "@mush2/shared";
import { type FormEvent, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, NavLink, Route, Routes } from "react-router";
import { api, throwIfRateLimited, useMe } from "../account/api.ts";
import { AppealsQueue } from "./AppealsQueue.tsx";
import { AuditLog } from "./AuditLog.tsx";
import { PlayerDossier } from "./PlayerDossier.tsx";
import { PlayerLookup } from "./PlayerLookup.tsx";
import { ReportsQueue } from "./ReportsQueue.tsx";
import { StaffGame } from "./StaffGame.tsx";
import { RunningShips } from "./RunningShips.tsx";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { LoadedView, useLoad } from "../useLoad.tsx";
import "./staff.css";

interface StaffSection {
  id: "roster" | "ships" | "players" | "games" | "reports" | "appeals" | "audit";
  /** Path relative to /staff: "" for /staff, "ships" for /staff/ships, "audit" for /staff/audit. */
  path: string;
  permission: StaffPermission;
}

const STAFF_SECTIONS: readonly StaffSection[] = [
  { id: "roster", path: "", permission: "view_staff" },
  { id: "ships", path: "ships", permission: "view_ships" },
  { id: "players", path: "players", permission: "view_sanctions" },
  { id: "games", path: "games", permission: "disqualify" },
  { id: "reports", path: "reports", permission: "view_reports" },
  { id: "appeals", path: "appeals", permission: "view_sanctions" },
  { id: "audit", path: "audit", permission: "view_audit" },
];

type Failure = Extract<StaffGrantResponse | StaffRevokeResponse, { ok: false }>["reason"];

/** A 429 from the rate limit isn't in the routes' types (it comes from middleware), so it is read from the status. */
const RATE_LIMITED = 429;

/** The staff list, or "forbidden" when the account isn't staff (any more). */
async function fetchStaff(signal: AbortSignal): Promise<StaffGrant[] | "forbidden"> {
  const response = await api.api.staff.$get(undefined, { init: { signal } });
  throwIfRateLimited(response);
  if (response.status === 401 || response.status === 403) return "forbidden";
  if (!response.ok) throw new Error(String(response.status));
  const body = await response.json();
  return body.ok ? body.grants : "forbidden";
}

async function postGrant(name: string, reason: string): Promise<StaffGrantResponse> {
  const response = await api.api.staff.grant.$post({ json: { name, role: "moderator", ...(reason && { reason }) } });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return response.json();
}

async function postRevoke(grantId: number, reason: string): Promise<StaffRevokeResponse> {
  const response = await api.api.staff.revoke.$post({ json: { grantId, reason } });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return response.json();
}

const rolesOf = (me: MeResponse | null): StaffRole[] => (me?.status === "signed_in" ? me.account.staffRoles : []);

export default function StaffPage() {
  const { t } = useTranslation();
  const { me } = useMe();
  const roles = rolesOf(me);
  const myId = me?.status === "signed_in" ? me.account.id : null;
  const visible = STAFF_SECTIONS.filter((s) => hasPermission(roles, s.permission));
  const defaultPath = visible[0]?.path ? `/staff/${visible[0].path}` : "/staff";

  return (
    <main className="staff-page">
      <SitePageHeader heading={t(($) => $.staff.title)} />
      {me === null && <p className="sub loading">{t(($) => $.staff.loading)}</p>}
      {me !== null && visible.length === 0 && <p className="sub">{t(($) => $.staff.notStaff)}</p>}
      {me !== null && visible.length > 0 && (
        <>
          <nav className="staff-sections" aria-label={t(($) => $.staff.sectionsLabel)}>
            {visible.map((section) => (
              <NavLink
                key={section.id}
                to={section.path ? `/staff/${section.path}` : "/staff"}
                end={section.path === ""}
                className={({ isActive }) => (isActive ? "staff-section-link active" : "staff-section-link")}
              >
                {t(($) => $.staff.sections[section.id])}
              </NavLink>
            ))}
          </nav>
          <Routes>
            {hasPermission(roles, "view_staff") && <Route index element={<StaffRoster roles={roles} myId={myId} />} />}
            {hasPermission(roles, "view_ships") && (
              <Route
                path="ships"
                element={<RunningShips canRetire={hasPermission(roles, "retire_ship")} canViewPlayers={hasPermission(roles, "view_sanctions")} />}
              />
            )}
            {hasPermission(roles, "view_sanctions") && <Route path="players" element={<PlayerLookup />} />}
            {hasPermission(roles, "view_sanctions") && (
              <Route
                path="players/:id"
                element={
                  <PlayerDossier
                    roles={roles}
                    myId={myId}
                    canSanction={hasPermission(roles, "sanction")}
                    canDisqualify={hasPermission(roles, "disqualify")}
                  />
                }
              />
            )}
            {hasPermission(roles, "disqualify") && <Route path="games/:id?" element={<StaffGame canViewPlayers={hasPermission(roles, "view_sanctions")} />} />}
            {hasPermission(roles, "view_reports") && (
              <Route
                path="reports"
                element={<ReportsQueue canClose={hasPermission(roles, "close_reports")} canSanction={hasPermission(roles, "sanction")} canViewPlayers={hasPermission(roles, "view_sanctions")} />}
              />
            )}
            {hasPermission(roles, "view_sanctions") && (
              <Route path="appeals" element={<AppealsQueue canResolve={hasPermission(roles, "resolve_appeal")} />} />
            )}
            {hasPermission(roles, "view_audit") && <Route path="audit" element={<AuditLog />} />}
            <Route path="*" element={<Navigate to={defaultPath} replace />} />
          </Routes>
        </>
      )}
    </main>
  );
}

function StaffRoster({ roles, myId }: { roles: StaffRole[]; myId: string | null }) {
  const { t } = useTranslation();
  const load = useLoad(fetchStaff, []);
  const [notice, setNotice] = useState<string | null>(null);

  const failed = useCallback((reason: Failure | "network") => setNotice(t(($) => $.staff.errors[reason])), [t]);

  return (
    <>
      {notice && (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      )}
      <LoadedView state={load} loading={t(($) => $.staff.loading)} error={t(($) => $.staff.error)}>
        {(grants, reload) =>
          grants === "forbidden" ? (
            <p className="sub">{t(($) => $.staff.notStaff)}</p>
          ) : (
            <>
              {hasPermission(roles, "grant_moderator") && (
                <GrantForm
                  onDone={(name) => {
                    setNotice(t(($) => $.staff.granted, { name }));
                    reload();
                  }}
                  onFailed={failed}
                />
              )}
              <ul className="staff-list">
                {grants.map((grant) => (
                  <GrantRow
                    key={grant.grantId}
                    grant={grant}
                    canRevoke={grant.accountId !== myId && hasPermission(roles, ROLE_TABLE[grant.role].revokedWith.permission)}
                    onDone={(result) => {
                      setNotice(result.revoked ? t(($) => $.staff.revoked, { name: grant.displayName }) : t(($) => $.staff.voted, { votes: result.votes, needed: result.needed }));
                      reload();
                    }}
                    onFailed={failed}
                  />
                ))}
              </ul>
            </>
          )
        }
      </LoadedView>
    </>
  );
}

function GrantForm({ onDone, onFailed }: { onDone: (name: string) => void; onFailed: (reason: Failure | "network") => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    postGrant(name.trim(), reason.trim())
      .then(
        (result) => {
          if (!result.ok) return onFailed(result.reason);
          setName("");
          setReason("");
          onDone(name.trim());
        },
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };
  return (
    <form className="staff-card staff-grant" onSubmit={submit}>
      <h2>{t(($) => $.staff.grantTitle)}</h2>
      <label className="field">
        <span className="field-label">{t(($) => $.staff.name)}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
      </label>
      <label className="field">
        <span className="field-label">{t(($) => $.staff.reasonOptional)}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_STAFF_REASON_LENGTH} autoComplete="off" />
      </label>
      <button type="submit" disabled={busy || !name.trim()}>
        {t(($) => $.staff.grant)}
      </button>
    </form>
  );
}

function GrantRow({
  grant,
  canRevoke,
  onDone,
  onFailed,
}: {
  grant: StaffGrant;
  canRevoke: boolean;
  onDone: (result: Extract<StaffRevokeResponse, { ok: true }>) => void;
  onFailed: (reason: Failure | "network") => void;
}) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const byVote = ROLE_TABLE[grant.role].revokedWith.votes > 1;
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium" }).format(grant.grantedAt);
  const voters = new Intl.ListFormat(i18n.resolvedLanguage, { type: "conjunction" }).format(grant.revokeVotes);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || busy) return;
    setBusy(true);
    postRevoke(grant.grantId, reason.trim())
      .then(
        (result) => {
          if (!result.ok) return onFailed(result.reason);
          setOpen(false);
          setReason("");
          onDone(result);
        },
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };
  return (
    <li className="staff-card staff-row">
      <div className="staff-who">
        <strong>{grant.displayName}</strong>
        <span className="staff-role">{t(($) => $.staff.roles[grant.role])}</span>
      </div>
      <p className="sub">
        {grant.grantedBy === null ? t(($) => $.staff.grantedByOperator, { date }) : t(($) => $.staff.grantedBy, { date, name: grant.grantedBy })}
      </p>
      {grant.revokeVotes.length > 0 && <p className="sub">{t(($) => $.staff.votes, { names: voters })}</p>}
      {canRevoke && !open && (
        <button type="button" className="warning staff-revoke" onClick={() => setOpen(true)}>
          {byVote ? t(($) => $.staff.voteRevoke) : t(($) => $.staff.revoke)}
        </button>
      )}
      {canRevoke && open && (
        <form className="staff-revoke-form" onSubmit={submit}>
          {byVote && <p className="sub">{t(($) => $.staff.voteHint, { count: ROLE_TABLE[grant.role].revokedWith.votes })}</p>}
          <label className="field">
            <span className="field-label">{t(($) => $.staff.reason)}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_STAFF_REASON_LENGTH} autoComplete="off" required />
          </label>
          <div className="staff-buttons">
            <button type="submit" className="warning" disabled={busy || !reason.trim()}>
              {byVote ? t(($) => $.staff.voteRevoke) : t(($) => $.staff.revoke)}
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
