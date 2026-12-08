// Running multiplayer ships (#433), at /staff/ships: room, language, launch time, seats, players aboard (display
// names only), and whether the ship is still boarding. Defaults to the moderator's UI language with a checkbox to
// show all languages (#302, docs/plans/moderation.md).

import { LOBBY_LANGUAGES, type LobbyLanguage, type StaffRunningShip } from "@mush2/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../account/api.ts";
import { LOCALE_NAMES } from "../i18n/locale.ts";

type Load =
  | { status: "loading" }
  | { status: "error" }
  | { status: "forbidden" }
  | { status: "ok"; ships: StaffRunningShip[] };

async function fetchRunningShips(language: LobbyLanguage | null): Promise<Load> {
  const response = await api.api.staff.ships.$get({ query: language ? { language } : {} });
  if (response.status === 401 || response.status === 403) return { status: "forbidden" };
  if (!response.ok) return { status: "error" };
  const body = await response.json();
  return body.ok ? { status: "ok", ships: body.ships } : { status: "error" };
}

export function RunningShips() {
  const { t, i18n } = useTranslation();
  const uiLanguage: LobbyLanguage = LOBBY_LANGUAGES.find((l) => l === i18n.resolvedLanguage) ?? "en";
  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }),
    [i18n.resolvedLanguage],
  );
  const [showAll, setShowAll] = useState(false);
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const requestId = useRef(0);

  const filterLanguage = showAll ? null : uiLanguage;

  const reload = useCallback(() => {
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

  useEffect(() => {
    reload();
    return () => {
      requestId.current += 1;
    };
  }, [reload]);

  return (
    <section className="staff-ships">
      <div className="staff-card staff-ships-controls">
        <label className="staff-audit-check">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          <span>{t("staff.ships.showAllLanguages")}</span>
        </label>
        <button type="button" onClick={reload} disabled={load.status === "loading"}>
          {t("staff.ships.refresh")}
        </button>
      </div>

      {load.status === "loading" && <p className="sub loading">{t("staff.ships.loading")}</p>}
      {load.status === "forbidden" && <p className="sub">{t("staff.notStaff")}</p>}
      {load.status === "error" && (
        <p className="sub" role="alert">
          {t("staff.ships.error")}{" "}
          <button type="button" onClick={reload}>
            {t("staff.retry")}
          </button>
        </p>
      )}
      {load.status === "ok" && load.ships.length === 0 && <p className="sub">{t("staff.ships.empty")}</p>}
      {load.status === "ok" && load.ships.length > 0 && (
        <ul className="staff-list">
          {load.ships.map((ship) => (
            <li key={ship.roomId} className="staff-card staff-ship-row">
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
                      {player.displayName}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
