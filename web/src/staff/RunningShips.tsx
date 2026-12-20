// Running and retired multiplayer ships (#433, #353), at /staff/ships: room, language, launch time, seats, players
// aboard (display names only), boarding status, an admin-only inline Retire ship control, and a moderator-visible
// list of retired ships with replay links. Defaults running ships to the moderator's UI language with a checkbox to
// show all languages (#302, docs/plans/moderation.md).

import {
  type FinishedGame,
  LOBBY_LANGUAGES,
  type LobbyLanguage,
  MAX_GAMES_PAGE,
  MAX_STAFF_REASON_LENGTH,
  type StaffRetireShipResponse,
  type StaffRunningShip,
} from "@mush2/shared";
import { type FormEvent, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { LOCALE_NAMES } from "../i18n/locale.ts";
import { LoadedView, loadAgain, useLoad } from "../useLoad.tsx";

type RetiredPage = { games: FinishedGame[]; next: string | null };

type RetireFailure = Extract<StaffRetireShipResponse, { ok: false }>["reason"] | "network";

/** A 429 from the rate limit isn't in the routes' types (it comes from middleware), so it is read from the status. */
const RATE_LIMITED = 429;

/** The running ships, and the deployment's name that an admin types to confirm a retire. */
type RunningPage = { ships: StaffRunningShip[]; deployment: string };

async function fetchRunningShips(language: LobbyLanguage | null, signal: AbortSignal): Promise<RunningPage | "forbidden"> {
  const response = await api.api.staff.ships.$get({ query: language ? { language } : {} }, { init: { signal } });
  throwIfRateLimited(response);
  if (response.status === 401 || response.status === 403) return "forbidden";
  if (!response.ok) throw new Error(String(response.status));
  const body = await response.json();
  if (!body.ok) throw new Error("not ok"); // i18n-ignore: never shown
  return { ships: body.ships, deployment: body.deployment };
}

async function fetchRetiredShips(before: string | undefined, signal: AbortSignal): Promise<RetiredPage | "forbidden"> {
  const response = await api.api.staff.ships.retired.$get(
    { query: { limit: String(MAX_GAMES_PAGE), ...(before !== undefined && { before }) } },
    { init: { signal } },
  );
  throwIfRateLimited(response);
  if (response.status === 401 || response.status === 403) return "forbidden";
  if (!response.ok) throw new Error(String(response.status));
  const body = await response.json();
  if (!body.ok) throw new Error("not ok"); // i18n-ignore: never shown
  return { games: body.games, next: body.next };
}

/** `unreadable`: the admin confirmed retiring a ship this build can't load, with no record or replay. */
async function postRetireShip(roomId: string, reason: string, deployment: string, unreadable: boolean): Promise<StaffRetireShipResponse> {
  const response = await api.api.staff.ships.retire.$post({ json: { roomId, reason, deployment, ...(unreadable && { unreadable: true as const }) } });
  if ((response.status as number) === RATE_LIMITED) return { ok: false, reason: "rate_limited" };
  return response.json();
}

/** `canViewPlayers`: names link to each player's record (/staff/players/<id>, #660). */
export function RunningShips({ canRetire = false, canViewPlayers = false }: { canRetire?: boolean; canViewPlayers?: boolean }) {
  const { t, i18n } = useTranslation();
  const uiLanguage: LobbyLanguage = LOBBY_LANGUAGES.find((l) => l === i18n.resolvedLanguage) ?? "en";
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }),
    [i18n.resolvedLanguage],
  );
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState<{ kind: "status" | "error"; text: string } | null>(null);
  const [retiredCursors, setRetiredCursors] = useState<(string | undefined)[]>([undefined]);

  const filterLanguage = showAll ? null : uiLanguage;
  const load = useLoad((signal) => fetchRunningShips(filterLanguage, signal), [filterLanguage]);
  const retiredCursor = retiredCursors.at(-1);
  const retiredLoad = useLoad((signal) => fetchRetiredShips(retiredCursor, signal), [retiredCursor]);

  // Both lists again, the retired one from its newest page.
  const reloadAll = () => {
    loadAgain(load);
    if (retiredCursor === undefined) loadAgain(retiredLoad);
    else setRetiredCursors([undefined]);
  };

  const onRetired = (roomId: string, withoutReplay: boolean) => {
    setNotice({ kind: "status", text: t(($) => (withoutReplay ? $.staff.ships.retiredUnreadable : $.staff.ships.retired), { roomId }) });
    reloadAll();
  };

  const onFailed = useCallback(
    (reason: RetireFailure) => {
      setNotice({ kind: "error", text: t(($) => $.staff.ships.errors[reason]) });
    },
    [t],
  );

  const retiredOlder = useCallback((next: string) => {
    setRetiredCursors((c) => [...c, next]);
  }, []);

  const retiredNewer = useCallback(() => {
    setRetiredCursors((c) => (c.length > 1 ? c.slice(0, -1) : c));
  }, []);

  const retiredNext = retiredLoad.status === "ok" && retiredLoad.value !== "forbidden" ? retiredLoad.value.next : null;

  return (
    <section className="staff-ships">
      {notice && (
        <p className="staff-notice" role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      )}
      <div className="staff-card staff-ships-controls">
        <label className="staff-audit-check">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          <span>{t(($) => $.staff.ships.showAllLanguages)}</span>
        </label>
        <button type="button" onClick={reloadAll} disabled={load.status === "loading"}>
          {t(($) => $.staff.ships.refresh)}
        </button>
      </div>

      <LoadedView state={load} loading={t(($) => $.staff.ships.loading)} error={t(($) => $.staff.ships.error)}>
        {(page) =>
          page === "forbidden" ? (
            <p className="sub">{t(($) => $.staff.notStaff)}</p>
          ) : page.ships.length === 0 ? (
            <p className="sub">{t(($) => $.staff.ships.empty)}</p>
          ) : (
            <ul className="staff-list">
              {page.ships.map((ship) => (
                <RunningShipRow
                  key={ship.roomId}
                  ship={ship}
                  deployment={page.deployment}
                  dateFormat={dateFormat}
                  canRetire={canRetire}
                  canViewPlayers={canViewPlayers}
                  onRetired={onRetired}
                  onFailed={onFailed}
                />
              ))}
            </ul>
          )
        }
      </LoadedView>

      <section className="staff-retired-ships" aria-labelledby="staff-retired-ships-heading">
        <h2 id="staff-retired-ships-heading" className="staff-section-heading">
          {t(($) => $.staff.ships.retiredTitle)}
        </h2>
        <LoadedView state={retiredLoad} loading={t(($) => $.staff.ships.retiredLoading)} error={t(($) => $.staff.ships.retiredError)}>
          {(page) =>
            page === "forbidden" ? (
              <p className="sub">{t(($) => $.staff.notStaff)}</p>
            ) : page.games.length === 0 ? (
              <p className="sub">{t(($) => $.staff.ships.retiredEmpty)}</p>
            ) : (
              <ol className="staff-list">
                {page.games.map((game) => (
                  <li key={game.id} className="staff-card staff-ship-row">
                    <div className="staff-ship-head">
                      <code className="staff-ship-room">{game.id}</code>
                      <span className="staff-ship-lang">{game.language ? LOCALE_NAMES[game.language] : t(($) => $.staff.ships.noLanguage)}</span>
                    </div>
                    <p className="sub staff-ship-meta">
                      <span>{t(($) => $.staff.ships.endedAt, { date: dateFormat.format(game.endedAt) })}</span>
                      <span>{t(($) => $.games.cycles, { count: game.cycles })}</span>
                      <Link to={`/replay/${encodeURIComponent(game.id)}`}>{t(($) => $.staff.ships.watchReplay)}</Link>
                    </p>
                  </li>
                ))}
              </ol>
            )
          }
        </LoadedView>
        {(retiredCursors.length > 1 || retiredNext) && (
          <nav className="staff-paging" aria-label={t(($) => $.staff.ships.retiredPagingLabel)}>
            <button type="button" disabled={retiredCursors.length <= 1} onClick={retiredNewer}>
              {t(($) => $.staff.ships.newer)}
            </button>
            <button type="button" disabled={!retiredNext} onClick={() => retiredNext && retiredOlder(retiredNext)}>
              {t(($) => $.staff.ships.older)}
            </button>
          </nav>
        )}
      </section>
    </section>
  );
}

function RunningShipRow({
  ship,
  deployment,
  dateFormat,
  canRetire,
  canViewPlayers,
  onRetired,
  onFailed,
}: {
  ship: StaffRunningShip;
  /** This deployment's name: the admin types it to confirm, and the server checks it again. */
  deployment: string;
  dateFormat: Intl.DateTimeFormat;
  canRetire: boolean;
  canViewPlayers: boolean;
  onRetired: (roomId: string, withoutReplay: boolean) => void;
  onFailed: (reason: RetireFailure) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  // The server answered `unreadable`: the next submit confirms retiring it with no record or replay.
  const [unreadable, setUnreadable] = useState(false);

  const confirmed = typed.trim() === deployment;
  const ready = reason.trim() !== "" && confirmed;

  const close = () => {
    setOpen(false);
    setUnreadable(false);
    setTyped("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    postRetireShip(ship.roomId, reason.trim(), typed.trim(), unreadable)
      .then(
        (result) => {
          if (!result.ok) {
            if (result.reason === "unreadable") return setUnreadable(true);
            return onFailed(result.reason);
          }
          close();
          setReason("");
          onRetired(ship.roomId, result.withoutReplay === true);
        },
        () => onFailed("network"),
      )
      .finally(() => setBusy(false));
  };

  return (
    <li className="staff-card staff-ship-row">
      <div className="staff-ship-head">
        <code className="staff-ship-room">{ship.roomId}</code>
        <span className={ship.boarding ? "staff-ship-status boarding" : "staff-ship-status"}>
          {ship.boarding ? t(($) => $.staff.ships.boarding) : t(($) => $.staff.ships.inProgress)}
        </span>
        <span className="staff-ship-lang">{ship.language ? LOCALE_NAMES[ship.language] : t(($) => $.staff.ships.noLanguage)}</span>
      </div>
      <p className="sub staff-ship-meta">
        <span>{t(($) => $.staff.ships.seats, { aboard: ship.players.length, seats: ship.seats })}</span>
        <span>{t(($) => $.staff.ships.launchedAt, { date: dateFormat.format(ship.launchedAt) })}</span>
      </p>
      {ship.players.length === 0 ? (
        <p className="sub">{t(($) => $.staff.ships.noPlayers)}</p>
      ) : (
        <ul className="staff-ship-players" aria-label={t(($) => $.staff.ships.playersLabel)}>
          {ship.players.map((player) => (
            <li key={player.accountId} className="staff-ship-player">
              {canViewPlayers ? <Link to={`/staff/players/${encodeURIComponent(player.accountId)}`}>{player.displayName}</Link> : player.displayName}
            </li>
          ))}
        </ul>
      )}
      {canRetire && !open && (
        <button type="button" className="warning staff-retire" onClick={() => setOpen(true)}>
          {t(($) => $.staff.ships.retire)}
        </button>
      )}
      {canRetire && open && (
        <form className="staff-revoke-form" onSubmit={submit}>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.ships.retireReason)}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={MAX_STAFF_REASON_LENGTH}
              disabled={unreadable}
              autoComplete="off"
              required
            />
          </label>
          <label className="field">
            <span className="field-label">{t(($) => $.staff.ships.typeDeployment, { deployment })}</span>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              disabled={unreadable}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              required
            />
          </label>
          {unreadable && (
            <p className="staff-notice" role="alert">
              {t(($) => $.staff.ships.unreadableWarning)}
            </p>
          )}
          <div className="staff-buttons">
            <button type="submit" className="warning" disabled={busy || !ready}>
              {t(($) => (unreadable ? $.staff.ships.retireUnreadable : $.staff.ships.retireConfirm))}
            </button>
            <button type="button" onClick={close}>
              {t(($) => $.staff.cancel)}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
