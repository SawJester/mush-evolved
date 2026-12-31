// Astrophysics (#675): each planet is its own thread in the iTrackie's Threads list, created when the planet is first
// shared or when the ship enters its orbit (owner, 2026-12-09); the feature has no general thread. The planet's thread
// is only its messages, with a button opening its card in the tracker panel. The cards live in the tracker's
// Astrophysics tab, like the Astro terminal's (the planet picture, then the name, who shared it, its sector slots and
// the shared text), each with an arrow button that opens the planet's thread. Planets no longer applicable (the planet
// was lost) leave the Threads list, and their cards are hidden unless the player asks to see them. Every finished
// expedition's report is published under its planet (owner, 2026-12-09, #676): the card lists them oldest first, each
// opening the report dialog; they are discussed in the planet's thread.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { planetPicture, type ChannelId, type ExpeditionReportView, type PlayerView, type SharedPlanet, type SharedPlanetId, type SharedPlanetView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { PLANET_IMAGES } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { ExpeditionReportDialog } from "./ExpeditionReportDialog.tsx";
import { Hint } from "./IconButton.tsx";
import { ShareIcon } from "./ShareButton.tsx";
import { SharedSectors } from "./SharedSectors.tsx";
import { Thread } from "./Thread.tsx";
import { UnreadChip } from "./UnreadChip.tsx";

/** One planet's thread in the Threads tab: its messages, with the way to its card in the tracker panel. */
export function PlanetThread({
  view,
  planet,
  active,
  onChat,
  onToggle,
}: {
  view: PlayerView;
  planet: SharedPlanet;
  /** This thread is on screen: it tracks the oldest unread for the unread bar (#400). */
  active: boolean;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="feature">
      <Thread
        key={planet.id}
        view={view}
        channel={planet.id}
        placeholder={t(($) => $.itrackie.sharedPlanets.placeholder)}
        onSend={(text, as) => onChat(planet.id, text, as)}
        onToggle={onToggle}
        active={active}
      />
    </div>
  );
}

/** The tracker panel's Astrophysics tab: one card per planet, newest first. */
export function PlanetCards({
  view,
  focus,
  onOpenThread,
}: {
  view: Pick<PlayerView, "sharedPlanets" | "finalTrackers" | "you" | "players" | "chatCounts" | "chatUnheard">;
  /** The card to scroll to and highlight: the planet whose thread opened the panel. */
  focus: SharedPlanetId | null;
  /** Opens a planet's thread in the iTrackie; absent where there is none to open. */
  onOpenThread?: ((id: SharedPlanetId) => void) | undefined;
}) {
  return (
    <PlanetCardList
      planets={view.finalTrackers ? view.finalTrackers.planets : view.sharedPlanets}
      characterOf={(id) => (id === view.you.id ? view.you : view.players.find((p) => p.id === id))?.character}
      unread={(id) => <UnreadChip channel={id} total={view.chatCounts[id] ?? 0} unheard={view.chatUnheard?.[id]} mentions={view.you.mentions[id]} />}
      focus={focus}
      onOpenThread={onOpenThread}
    />
  );
}

/** The planet cards from plain data: the tracker's (PlanetCards) and the finished game page's (#792), which has no chat. */
export function PlanetCardList({
  planets,
  characterOf,
  unread,
  focus,
  onOpenThread,
}: {
  planets: readonly SharedPlanetView[];
  /** The character of a sharer's body id, for the by-line. */
  characterOf: (id: string) => string | undefined;
  /** The planet thread's unread chip, beside its name. */
  unread?: ((id: SharedPlanetId) => ReactNode) | undefined;
  focus: SharedPlanetId | null;
  onOpenThread?: ((id: SharedPlanetId) => void) | undefined;
}) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const [reading, setReading] = useState<ExpeditionReportView | null>(null);
  const focusedStale = planets.some((e) => e.id === focus && e.stale);
  // Client-only and off by default, but on when the planet asked for is one of them.
  const [showStale, setShowStale] = useState(focusedStale);
  useEffect(() => {
    if (focusedStale) setShowStale(true);
  }, [focusedStale]);
  const list = useRef<HTMLUListElement>(null);
  // Once per planet asked for, when its card is on screen (the panel can open before a hidden card is shown).
  const focusShown = focus !== null && (showStale || !focusedStale);
  useEffect(() => {
    if (focusShown) list.current?.querySelector(`[data-planet="${focus}"]`)?.scrollIntoView({ block: "nearest" });
  }, [focus, focusShown]);
  const author = (id: string) => names.character(characterOf(id) ?? id);
  // A planet the ship's orbit added has no sharer until someone shares it.
  const byLine = (e: SharedPlanet) => (e.by === null ? t(($) => $.itrackie.sharedPlanets.notShared) : t(($) => $.itrackie.sharedPlanets.by, { name: author(e.by), day: e.day, cycle: e.cycleOfDay }));

  const listed = [...planets].reverse().filter((e) => showStale || !e.stale);
  const anyStale = planets.some((e) => e.stale);
  return (
    <div className="shared-planet-list">
      {listed.length === 0 && !anyStale && <p className="sub shared-planets-empty">{t(($) => $.itrackie.sharedPlanets.empty)}</p>}
      {listed.length > 0 && (
        <ul ref={list} className="shared-planet-cards" aria-label={t(($) => $.itrackie.sharedPlanets.list)}>
          {listed.map((e) => (
            <li
              key={e.id}
              data-planet={e.id}
              className={["shared-planet-card", e.stale && "stale", e.id === focus && "focused"].filter(Boolean).join(" ")}
            >
              <img className="shared-planet-picture" src={PLANET_IMAGES[planetPicture(e)]} alt="" />
              <div className="shared-planet-body">
                <p className="shared-planet-title">
                  {e.by !== null && <ShareIcon />}
                  <span className="shared-planet-name">{e.name}</span>
                  {unread?.(e.id)}
                </p>
                <p className="sub">
                  {byLine(e)}
                  {e.stale && <span className="shared-planet-stale">{t(($) => $.itrackie.sharedPlanets.stale)}</span>}
                </p>
                <SharedSectors sectors={e.sectors} />
                {/* Plain text, never markdown: it is shown as the player wrote it. */}
                {e.text && <p className="shared-planet-note">{e.text}</p>}
                {e.reports.length > 0 && (
                  <ul className="shared-planet-reports" aria-label={t(($) => $.itrackie.sharedPlanets.reports)}>
                    {e.reports.map((r, i) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => setReading(r)}>
                          {t(($) => $.itrackie.sharedPlanets.report, { n: i + 1, crew: new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(r.crew.map((c) => names.characterGiven(c))) })}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {onOpenThread && (
                <Hint label={t(($) => $.itrackie.sharedPlanets.open, { name: e.name })}>
                  <button type="button" className="shared-planet-open" aria-label={t(($) => $.itrackie.sharedPlanets.open, { name: e.name })} onClick={() => onOpenThread(e.id)}>
                    →
                  </button>
                </Hint>
              )}
            </li>
          ))}
        </ul>
      )}
      {anyStale && (
        <label className="shared-planets-stale-toggle">
          <input type="checkbox" checked={showStale} onChange={(e) => setShowStale(e.target.checked)} />
          {t(($) => $.itrackie.sharedPlanets.showStale)}
        </label>
      )}
      <ExpeditionReportDialog report={reading ?? undefined} onClose={() => setReading(null)} />
    </div>
  );
}
