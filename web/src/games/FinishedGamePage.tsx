// A finished game's page (#792), at /games/<id>: what the ended post-game page shows, read-only, for anyone
// (`hud/EndScreen.tsx`'s FinishedEndScreen): the verdict, the ending art, the crew rows, Stats and the tracker tabs, with
// no viewer seat. Links to the replay and back to Voyages. The data is `GET /api/games/<id>/end`; the heading's date is
// the summary's (`GET /api/games/<id>`). Both answer 404 for a single-player game to anyone but its own player. When the
// end can't be read (409), the page shows the game's Voyages card (`GameCard`) with a notice.

import type { FinishedGame, FinishedGameEnd } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { FinishedEndScreen } from "../hud/EndScreen.tsx";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { LoadedView, useLoad } from "../useLoad.tsx";
import { GameCard } from "./GamesPage.tsx";
import "./games.css";
import "./finishedGame.css";

type Page =
  | { kind: "end"; game: FinishedGame | null; end: FinishedGameEnd }
  | { kind: "notFound" }
  /** `not_ready`: the replay copy isn't confirmed yet; `end_unreadable`: an older build's record or a staff-retired ship. */
  | { kind: "unreadable"; game: FinishedGame | null; reason: "not_ready" | "end_unreadable" };

async function fetchPage(id: string, signal: AbortSignal): Promise<Page> {
  const route = api.api.games[":id"];
  const [summary, end] = await Promise.all([route.$get({ param: { id } }, { init: { signal } }), route.end.$get({ param: { id } }, { init: { signal } })]);
  throwIfRateLimited(end);
  throwIfRateLimited(summary);
  if (end.status === 404) return { kind: "notFound" };
  // Without the summary the page still shows the end, under the plain Voyages heading.
  const game = summary.ok ? ((await summary.json()) as FinishedGame) : null;
  if (end.status === 409) {
    const body = (await end.json()) as { error: "not_ready" | "end_unreadable" };
    return { kind: "unreadable", game, reason: body.error };
  }
  // Any other answer (a 5xx, which reportingFetch has toasted) is a failure with Try again.
  if (!end.ok) throw new Error(String((end as Response).status));
  return { kind: "end", game, end: (await end.json()) as FinishedGameEnd };
}

export default function FinishedGamePage() {
  const { t, i18n } = useTranslation();
  const { id = "" } = useParams();
  const load = useLoad((signal) => fetchPage(id, signal), [id]);
  const game = load.status === "ok" && load.value.kind !== "notFound" ? load.value.game : null;
  const heading = game
    ? t(($) => $.games.game, { date: new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }).format(game.endedAt) })
    : t(($) => $.games.title);
  const links = (
    <nav className="finished-game-links">
      <Link to={`/replay/${encodeURIComponent(id)}`}>{t(($) => $.gameOver.watchReplay)}</Link>
      <Link to="/games">{t(($) => $.replay.back)}</Link>
    </nav>
  );
  return (
    <main className="game finished-game-page">
      <SitePageHeader heading={heading} />
      <LoadedView state={load} loading={t(($) => $.games.loadingGame)} error={t(($) => $.games.errorGame)} className="games-status">
        {(page, reload) =>
          page.kind === "notFound" ? (
            <>
              <p className="games-status" role="alert">
                {t(($) => $.games.notFound)}
              </p>
              <nav className="finished-game-links">
                <Link to="/games">{t(($) => $.replay.back)}</Link>
              </nav>
            </>
          ) : page.kind === "unreadable" ? (
            <>
              <p className="games-status" role="alert">
                {page.reason === "not_ready" ? t(($) => $.games.notReady) : t(($) => $.games.unreadable)}{" "}
                {page.reason === "not_ready" && (
                  <button type="button" onClick={reload}>
                    {t(($) => $.common.retry)}
                  </button>
                )}
              </p>
              {page.game && (
                <ol className="games-list">
                  <GameCard game={page.game} />
                </ol>
              )}
              {links}
            </>
          ) : (
            <FinishedEndScreen end={page.end} links={links} />
          )
        }
      </LoadedView>
    </main>
  );
}
