// The public list of finished games (#155), at /games: newest first, a page at a time (`GET /api/games`). Each game
// is a row over its ending art: how it ended, how long it ran and when, then its humans and its Mush, each player with
// their name at the time, the character they ended in (alpha or beta for a Mush), whether they survived, their glory and
// their upvotes. Post-game commentary is not shown here. Single-player games are never here. Each entry links to its
// replay (#372).

import { crewRoleLabel, dayOf, DEFAULT_CONFIG, type FinishedCrewMember, type FinishedGame, type FinishedGamesResponse, MAX_GAMES_PAGE, type Role } from "@mush2/shared";
import { type CSSProperties, useCallback, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { api, throwIfRateLimited } from "../account/api.ts";
import { DEAD_ICON, ENDING_ART, STAR_ICON, TRIUMPH_ICONS, bustIcon } from "../art/assets.ts";
import { verdictKey } from "../hud/verdict.ts";
import { useNames } from "../i18n/names.ts";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { LoadedView, useLoad } from "../useLoad.tsx";
import "./games.css";

/** Loads one page of games, for `useLoad`: `before` is the cursor, absent for the newest. */
type FetchGames = (query: { limit: string; before?: string }, signal: AbortSignal) => Promise<FinishedGamesResponse>;

const fetchGames: FetchGames = async (query, signal) => {
  const response = await api.api.games.$get({ query }, { init: { signal } });
  throwIfRateLimited(response);
  if (!response.ok) throw new Error(String(response.status));
  return (await response.json()) as FinishedGamesResponse;
};

export default function GamesPage() {
  const { t } = useTranslation();
  return (
    <main className="games-page">
      <SitePageHeader heading={t(($) => $.games.title)} />
      <PagedGames fetchPage={fetchGames} empty={t(($) => $.games.empty)} />
    </main>
  );
}

/**
 * A list of finished games with Newer and Older, for this page and a player's profile (#806). `empty` is said when there
 * are none. Mount it again (a `key`) for another list: a cursor only means something in its own.
 */
export function PagedGames({ fetchPage, empty }: { fetchPage: FetchGames; empty: string }) {
  const { t } = useTranslation();
  // The cursor of each page shown so far: the first is the newest games (no cursor). Newer goes back one.
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const load = useLoad((signal) => fetchPage({ limit: String(MAX_GAMES_PAGE), ...(cursor !== undefined && { before: cursor }) }, signal), [cursor]);

  const older = useCallback((next: string) => {
    setCursors((c) => [...c, next]);
    window.scrollTo({ top: 0 });
  }, []);
  const newer = useCallback(() => {
    setCursors((c) => (c.length > 1 ? c.slice(0, -1) : c));
    window.scrollTo({ top: 0 });
  }, []);

  const next = load.status === "ok" ? load.value.next : null;
  return (
    <>
      <LoadedView state={load} loading={t(($) => $.games.loading)} error={t(($) => $.games.error)} className="games-status">
        {(page) =>
          page.games.length === 0 ? (
            <p className="games-status">{empty}</p>
          ) : (
            <ol className="games-list">
              {page.games.map((game) => (
                <GameCard key={game.id} game={game} replay />
              ))}
            </ol>
          )
        }
      </LoadedView>
      {(cursors.length > 1 || next) && (
        <nav className="games-paging">
          <button type="button" disabled={cursors.length <= 1} onClick={newer}>
            {t(($) => $.games.newer)}
          </button>
          <button type="button" disabled={!next} onClick={() => next && older(next)}>
            {t(($) => $.games.older)}
          </button>
        </nav>
      )}
    </>
  );
}

/**
 * One finished game as a row: the outcome over the ending art, then the game's facts, its humans and its Mush, and with
 * `replay` a link to watch it and the verdict linking to the game's page (#792). Also the summary of a replay too old to
 * read (`replay/ReplayNotice.tsx`) and of a finished game page that can't show the end, without the links.
 */
export function GameCard({ game, replay = false }: { game: FinishedGame; replay?: boolean }) {
  const { t, i18n } = useTranslation();
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }).format(game.endedAt);
  const fmt = new Intl.NumberFormat(i18n.resolvedLanguage);
  const humans = game.crew.filter((m) => m.endRole === "human");
  const mush = game.crew.filter((m) => m.endRole === "mush");
  const art = game.ending === "retired" ? undefined : ENDING_ART[game.ending];
  return (
    <li className="games-card">
      {/* The art is the body's backdrop, drawn by .games-art (games.css). */}
      <article aria-label={t(($) => $.games.game, { date })} style={art ? ({ "--games-art": `url("${art}")` } as CSSProperties) : undefined}>
        <div className="games-outcome">
          <h2 className={game.winner ? `games-verdict ${game.winner}` : "games-verdict"}>
            {replay ? <Link to={`/games/${encodeURIComponent(game.id)}`}>{t(($) => $.gameOver[verdictKey(game.ending, game.winner)])}</Link> : t(($) => $.gameOver[verdictKey(game.ending, game.winner)])}
          </h2>
          {replay && (
            <Link className="games-replay" to={`/replay/${encodeURIComponent(game.id)}`}>
              {t(($) => $.games.replay)}
            </Link>
          )}
        </div>
        <div className="games-body">
          {art && <span className="games-art" aria-hidden="true" />}
          <GameFacts cycles={game.cycles} cyclesPerDay={game.cyclesPerDay} endedAt={game.endedAt} disqualified={game.disqualified} />
          {humans.length > 0 && <CrewList heading={t(($) => $.games.humans)} faction="human" crew={humans} fmt={fmt} />}
          {mush.length > 0 && <CrewList heading={t(($) => $.games.mush)} faction="mush" crew={mush} fmt={fmt} />}
        </div>
      </article>
    </li>
  );
}

/**
 * A game's facts as a row of dark chips: how many days and cycles it ran and, when known, when it ended, and whether
 * staff disqualified it (#663). On a Voyages card and over the ending art of a finished game's page (#792).
 */
export function GameFacts({
  cycles,
  cyclesPerDay,
  endedAt,
  disqualified = false,
  className,
}: {
  cycles: number;
  cyclesPerDay?: number | null | undefined;
  endedAt?: number | undefined;
  disqualified?: boolean | undefined;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  // Games recorded before the day length was stored count days at the default.
  const { day } = dayOf({ cycle: cycles, config: { cyclesPerDay: cyclesPerDay ?? DEFAULT_CONFIG.cyclesPerDay } });
  return (
    <div className={className ? `games-facts ${className}` : "games-facts"}>
      {disqualified && <strong className="games-disqualified">{t(($) => $.games.disqualified)}</strong>}
      <span>{t(($) => $.games.days, { count: day })}</span>
      <span>{t(($) => $.games.cycles, { count: cycles })}</span>
      {endedAt !== undefined && (
        <time className="sub games-date" dateTime={new Date(endedAt).toISOString()}>
          {new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }).format(endedAt)}
        </time>
      )}
    </div>
  );
}

/** One side's players: on desktop two columns of humans or one of Mush, on a phone one column. */
function CrewList({ heading, faction, crew, fmt }: { heading: string; faction: Role; crew: FinishedCrewMember[]; fmt: Intl.NumberFormat }) {
  const id = useId();
  return (
    <section className={`games-side ${faction}`} aria-labelledby={id}>
      <h3 id={id} className="games-side-heading">
        {heading}
      </h3>
      <ul className="games-crew">
        {crew.map((member) => (
          <CrewMember key={member.seat} member={member} fmt={fmt} />
        ))}
      </ul>
    </section>
  );
}

function CrewMember({ member, fmt }: { member: FinishedCrewMember; fmt: Intl.NumberFormat }) {
  const { t } = useTranslation();
  const names = useNames();
  const role = crewRoleLabel(member);
  return (
    <li className="games-member" data-alive={member.alive}>
      <span className="games-bust-box">
        <img className="games-bust" src={bustIcon(member.endCharacter)} alt="" />
        {!member.alive && <img className="games-dead" src={DEAD_ICON} alt={t(($) => $.gameOver.dead)} />}
      </span>
      <span className="games-names">
        <span className="games-player">
          {/* Player names are never translated. */}
          {member.name ?? t(($) => $.gameOver.nameHidden)}
          {member.isBot && <span className="games-ai"> · {t(($) => $.common.ai)}</span>}
        </span>
        <span className="sub games-character">
          {names.character(member.endCharacter)}
          {role !== "human" && ` · ${t(($) => $.faction[role === "alpha_mush" ? "alphaMush" : "betaMush"].name)}`}
        </span>
      </span>
      <span className="games-scores">
        {/* A number check, not just null: older servers leave the field out entirely. */}
        {typeof member.glory === "number" ? (
          <span className="games-score">
            <span aria-hidden="true">{fmt.format(member.glory)}</span>
            <span className="sr-only">{t(($) => $.games.glory, { score: fmt.format(member.glory) })}</span>
            <img src={TRIUMPH_ICONS[member.endRole === "mush" ? "mush_triumph" : "triumph"]!} alt="" />
          </span>
        ) : (
          <span className="games-score">
            <span className="sub" aria-hidden="true">{t(($) => $.games.gloryNotRecorded)}</span>
            <span className="sr-only">{t(($) => $.games.gloryNotRecordedLabel)}</span>
            <img src={TRIUMPH_ICONS[member.endRole === "mush" ? "mush_triumph" : "triumph"]!} alt="" />
          </span>
        )}
        {member.upvotes > 0 && (
          <span className="games-score">
            <span aria-hidden="true">{fmt.format(member.upvotes)}</span>
            <span className="sr-only">{t(($) => $.postGame.upvotesReceived, { count: member.upvotes })}</span>
            <img src={STAR_ICON} alt="" />
          </span>
        )}
      </span>
    </li>
  );
}
