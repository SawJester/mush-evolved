// A finished game's page (#792), at /games/<id>: what the ended post-game page shows, read-only, for anyone
// (`hud/EndScreen.tsx`'s FinishedEndScreen): the verdict, the ending art, the crew rows, Stats and the tracker tabs, with
// no viewer seat, under the plain Voyages heading. The replay link sits at the verdict's right (as on a Voyages card),
// and a link back to Voyages closes the Overview tab. The data is `GET /api/games/<id>/end`, plus the summary
// (`GET /api/games/<id>`) for the card shown when the end can't be read. Both answer 404 for a single-player game to
// anyone but its own player. When the end can't be read (409), the page shows the game's Voyages card (`GameCard`) with
// a notice.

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
  // Without the summary the page still shows the end; the summary is only needed for the unreadable card.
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
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const load = useLoad((signal) => fetchPage(id, signal), [id]);
  const links = (
    <nav className="finished-game-links">
      <Link to="/games">{t(($) => $.replay.back)}</Link>
    </nav>
  );
  const replayLink = (
    <nav className="finished-game-links">
      <Link to={`/replay/${encodeURIComponent(id)}`}>{t(($) => $.gameOver.watchReplay)}</Link>
      <Link to="/games">{t(($) => $.replay.back)}</Link>
    </nav>
  );
  return (
    <main className="game finished-game-page">
      <SitePageHeader heading={t(($) => $.games.title)} />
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
              {replayLink}
            </>
          ) : (
            <FinishedEndScreen end={page.end} replayId={id} links={links} />
          )
        }
      </LoadedView>
    </main>
  );
}
