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
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api } from "../account/api.ts";
import { LOCALE_NAMES } from "../i18n/locale.ts";

type Load =
  | { status: "loading" }
  | { status: "error" }
  | { status: "forbidden" }
  | { status: "ok"; ships: StaffRunningShip[] };

type RetiredLoad =
  | { status: "loading" }
  | { status: "error" }
  | { status: "forbidden" }
  | { status: "ok"; games: FinishedGame[]; next: string | null };

type RetireFailure = Extract<StaffRetireShipResponse, { ok: false }>["reason"] | "network";

/** A 429 from the rate limit isn't in the routes' types (it comes from middleware), so it is read from the status. */
const RATE_LIMITED = 429;

async function fetchRunningShips(language: LobbyLanguage | null): Promise<Load> {
  const response = await api.api.staff.ships.$get({ query: language ? { language } : {} });
  if (response.status === 401 || response.status === 403) return { status: "forbidden" };
  if (!response.ok) return { status: "error" };
  const body = await response.json();
  return body.ok ? { status: "ok", ships: body.ships } : { status: "error" };
}

async function fetchRetiredShips(before: string | undefined): Promise<RetiredLoad> {
  const response = await api.api.staff.ships.retired.$get({
    query: { limit: String(MAX_GAMES_PAGE), ...(before !== undefined && { before }) },
  });
  if (response.status === 401 || response.status === 403) return { status: "forbidden" };
  if (!response.ok) return { status: "error" };
  const body = await response.json();
  return body.ok ? { status: "ok", games: body.games, next: body.next } : { status: "error" };
}

async function postRetireShip(roomId: string, reason: string): Promise<StaffRetireShipResponse> {
  const response = await api.api.staff.ships.retire.$post({ json: { roomId, reason } });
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
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [notice, setNotice] = useState<{ kind: "status" | "error"; text: string } | null>(null);
  const [retiredCursors, setRetiredCursors] = useState<(string | undefined)[]>([undefined]);
  const [retiredLoad, setRetiredLoad] = useState<RetiredLoad>({ status: "loading" });
  const requestId = useRef(0);

  const filterLanguage = showAll ? null : uiLanguage;

  const reloadRunning = useCallback(() => {
    const id = ++requestId.current;
    setLoad({ status: "loading" });
    fetchRunningShips(filterLanguage).then(
      (result) => {
        if (requestId.current === id) setLoad(result);
      },
      () => {
        if (requestId.current === id) setLoad({ status: "error" });
      },
    );
  }, [filterLanguage]);

  const reloadRetired = useCallback(() => {
    setRetiredCursors([undefined]);
  }, []);

  const reloadAll = useCallback(() => {
    reloadRunning();
    reloadRetired();
  }, [reloadRunning, reloadRetired]);

  useEffect(() => {
    reloadRunning();
    return () => {
      requestId.current += 1;
    };
  }, [reloadRunning]);

  useEffect(() => {
    let live = true;
    setRetiredLoad({ status: "loading" });
    fetchRetiredShips(retiredCursors.at(-1)).then(
      (result) => live && setRetiredLoad(result),
      () => live && setRetiredLoad({ status: "error" }),
    );
    return () => {
      live = false;
    };
  }, [retiredCursors]);

  const onRetired = useCallback(
    (roomId: string) => {
      setNotice({ kind: "status", text: t("staff.ships.retired", { roomId }) });
      reloadAll();
    },
    [t, reloadAll],
  );

  const onFailed = useCallback(
    (reason: RetireFailure) => {
      setNotice({ kind: "error", text: t(`staff.ships.errors.${reason}`) });
    },
    [t],
  );

  const retiredOlder = useCallback((next: string) => {
    setRetiredCursors((c) => [...c, next]);
  }, []);

  const retiredNewer = useCallback(() => {
    setRetiredCursors((c) => (c.length > 1 ? c.slice(0, -1) : c));
  }, []);

  const retiredNext = retiredLoad.status === "ok" ? retiredLoad.next : null;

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
          <span>{t("staff.ships.showAllLanguages")}</span>
        </label>
        <button type="button" onClick={reloadAll} disabled={load.status === "loading"}>
          {t("staff.ships.refresh")}
        </button>
      </div>

      {load.status === "loading" && <p className="sub loading">{t("staff.ships.loading")}</p>}
      {load.status === "forbidden" && <p className="sub">{t("staff.notStaff")}</p>}
      {load.status === "error" && (
        <p className="sub" role="alert">
          {t("staff.ships.error")}{" "}
          <button type="button" onClick={reloadRunning}>
            {t("staff.retry")}
          </button>
        </p>
      )}
      {load.status === "ok" && load.ships.length === 0 && <p className="sub">{t("staff.ships.empty")}</p>}
      {load.status === "ok" && load.ships.length > 0 && (
        <ul className="staff-list">
          {load.ships.map((ship) => (
            <RunningShipRow
              key={ship.roomId}
              ship={ship}
              dateFormat={dateFormat}
              canRetire={canRetire}
              canViewPlayers={canViewPlayers}
              onRetired={onRetired}
              onFailed={onFailed}
            />
          ))}
        </ul>
      )}

      <section className="staff-retired-ships" aria-labelledby="staff-retired-ships-heading">
        <h2 id="staff-retired-ships-heading" className="staff-section-heading">
          {t("staff.ships.retiredTitle")}
        </h2>
        {retiredLoad.status === "loading" && <p className="sub loading">{t("staff.ships.retiredLoading")}</p>}
        {retiredLoad.status === "forbidden" && <p className="sub">{t("staff.notStaff")}</p>}
        {retiredLoad.status === "error" && (
          <p className="sub" role="alert">
            {t("staff.ships.retiredError")}{" "}
            <button type="button" onClick={() => setRetiredCursors((c) => [...c])}>
              {t("staff.retry")}
            </button>
          </p>
        )}
        {retiredLoad.status === "ok" && retiredLoad.games.length === 0 && <p className="sub">{t("staff.ships.retiredEmpty")}</p>}
        {retiredLoad.status === "ok" && retiredLoad.games.length > 0 && (
          <ol className="staff-list">
            {retiredLoad.games.map((game) => (
              <li key={game.id} className="staff-card staff-ship-row">
                <div className="staff-ship-head">
                  <code className="staff-ship-room">{game.id}</code>
                  <span className="staff-ship-lang">{game.language ? LOCALE_NAMES[game.language] : t("staff.ships.noLanguage")}</span>
                </div>
                <p className="sub staff-ship-meta">
                  <span>{t("staff.ships.endedAt", { date: dateFormat.format(game.endedAt) })}</span>
                  <span>{t("games.cycles", { count: game.cycles })}</span>
                  <Link to={`/replay/${encodeURIComponent(game.id)}`}>{t("staff.ships.watchReplay")}</Link>
                </p>
              </li>
            ))}
          </ol>
        )}
        {(retiredCursors.length > 1 || retiredNext) && (
          <nav className="staff-paging" aria-label={t("staff.ships.retiredPagingLabel")}>
            <button type="button" disabled={retiredCursors.length <= 1} onClick={retiredNewer}>
              {t("staff.ships.newer")}
            </button>
            <button type="button" disabled={!retiredNext} onClick={() => retiredNext && retiredOlder(retiredNext)}>
              {t("staff.ships.older")}
            </button>
          </nav>
        )}
      </section>
    </section>
  );
}

function RunningShipRow({
  ship,
  dateFormat,
  canRetire,
  canViewPlayers,
  onRetired,
  onFailed,
}: {
  ship: StaffRunningShip;
  dateFormat: Intl.DateTimeFormat;
  canRetire: boolean;
  canViewPlayers: boolean;
  onRetired: (roomId: string) => void;
  onFailed: (reason: RetireFailure) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim() || busy) return;
    setBusy(true);
    postRetireShip(ship.roomId, reason.trim())
      .then(
        (result) => {
          if (!result.ok) return onFailed(result.reason);
          setOpen(false);
          setReason("");
          onRetired(ship.roomId);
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
          {ship.boarding ? t("staff.ships.boarding") : t("staff.ships.inProgress")}
        </span>
        <span className="staff-ship-lang">{ship.language ? LOCALE_NAMES[ship.language] : t("staff.ships.noLanguage")}</span>
      </div>
      <p className="sub staff-ship-meta">
        <span>{t("staff.ships.seats", { aboard: ship.players.length, seats: ship.seats })}</span>
        <span>{t("staff.ships.launchedAt", { date: dateFormat.format(ship.launchedAt) })}</span>
      </p>
      {ship.players.length === 0 ? (
        <p className="sub">{t("staff.ships.noPlayers")}</p>
      ) : (
        <ul className="staff-ship-players" aria-label={t("staff.ships.playersLabel")}>
          {ship.players.map((player) => (
            <li key={player.accountId} className="staff-ship-player">
              {canViewPlayers ? <Link to={`/staff/players/${encodeURIComponent(player.accountId)}`}>{player.displayName}</Link> : player.displayName}
            </li>
          ))}
        </ul>
      )}
      {canRetire && !open && (
        <button type="button" className="warning staff-retire" onClick={() => setOpen(true)}>
          {t("staff.ships.retire")}
        </button>
      )}
      {canRetire && open && (
        <form className="staff-revoke-form" onSubmit={submit}>
          <label className="field">
            <span className="field-label">{t("staff.ships.retireReason")}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={MAX_STAFF_REASON_LENGTH} autoComplete="off" required />
          </label>
          <div className="staff-buttons">
            <button type="submit" className="warning" disabled={busy || !reason.trim()}>
              {t("staff.ships.retireConfirm")}
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              {t("staff.cancel")}
            </button>
          </div>
        </form>
      )}
    </li>
  );
}
