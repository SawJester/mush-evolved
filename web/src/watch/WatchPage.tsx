// The ships to watch, at /watch (#846): the running multiplayer ships at least eight cycles old (`GET /api/watch`), each
// with its language and its day as spectators see it. No player is named here.

import type { WatchableShipsResponse } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { LOCALE_NAMES } from "../i18n/locale.ts";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { LoadedView, useLoad } from "../useLoad.tsx";
import "./watch.css";

async function fetchShips(signal: AbortSignal): Promise<WatchableShipsResponse> {
  const response = await api.api.watch.$get(undefined, { init: { signal } });
  throwIfRateLimited(response);
  if (!response.ok) throw new Error(String(response.status));
  return await response.json();
}

export default function WatchPage() {
  const { t } = useTranslation();
  const load = useLoad(fetchShips, []);
  return (
    <main className="watch-page">
      <SitePageHeader heading={t(($) => $.watchList.heading)} />
      <p className="sub">{t(($) => $.watchList.about)}</p>
      <LoadedView state={load} loading={t(($) => $.watchList.loading)} error={t(($) => $.watchList.error)}>
        {({ ships }) =>
          ships.length === 0 ? (
            <p>{t(($) => $.watchList.empty)}</p>
          ) : (
            <ul className="watch-ships">
              {ships.map((ship) => (
                <li key={ship.id}>
                  <Link className="watch-ship" to={`/watch/${encodeURIComponent(ship.id)}`}>
                    {/* Each language in its own name. */}
                    {ship.language && <span lang={ship.language}>{LOCALE_NAMES[ship.language]}</span>}
                    <span>{t(($) => $.watchList.day, { day: ship.day })}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        }
      </LoadedView>
    </main>
  );
}
