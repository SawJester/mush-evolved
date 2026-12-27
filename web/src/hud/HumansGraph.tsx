// The end screen's graph of humans left over the game (#912), on the ended post-game page and the finished game's page.
// Each point is a replay step that moved the count, and opens the replay there: a link, or inside a replay a button that
// moves it. Without a replay a point only says what happened.
//
// The points are an ordered list of links laid over the line, so the keyboard and screen readers get the same moments.
// What a point says shows in the line under the graph, on hover or focus. A finger has neither, so its first tap on a
// point shows that and the second opens the replay.

import type { HumansLeft } from "@mush2/shared";
import { characterGivenName, dayOf } from "@mush2/shared";
import { useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { type GraphPoint, humansGraph } from "./humansGraph.ts";
import { useReplayHud } from "./replayHud.tsx";
import "./humansGraph.css";

/** Humans between two gridlines. */
const GRID_STEP = 4;

export function HumansGraph({ humansLeft, endCycle, cyclesPerDay, replayId }: { humansLeft: HumansLeft; endCycle: number; cyclesPerDay: number; replayId?: string | undefined }) {
  const { t, i18n } = useTranslation();
  const openMoment = useReplayHud()?.openMoment;
  const headingId = useId();
  const [active, setActive] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  // The first tap on a point only shows it: set as the finger lands, before focus makes the point the active one.
  const firstTap = useRef(false);
  const { width, points, days } = useMemo(() => humansGraph(humansLeft, endCycle, cyclesPerDay), [humansLeft, endCycle, cyclesPerDay]);
  const names = useMemo(() => new Intl.ListFormat(i18n.language, { type: "conjunction" }), [i18n.language]);

  const top = Math.max(1, humansLeft.start);
  const left = (x: number) => `${(x / width) * 100}%`;
  const height = (humans: number) => `${(1 - humans / top) * 100}%`;
  const grid = [top, ...Array.from({ length: Math.ceil(top / GRID_STEP) }, (_, i) => i * GRID_STEP).filter((n) => top - n >= GRID_STEP / 2)];
  const path = `M0 0${points.map((p) => `H${p.x}V${top - p.humans}`).join("")}H${width}`;

  const when = (p: GraphPoint) => {
    const { day, cycleOfDay } = dayOf({ cycle: p.cycle, config: { cyclesPerDay } });
    return t(($) => $.replay.dayCycle, { day, cycle: cycleOfDay });
  };
  const what = (p: GraphPoint) =>
    [
      ...p.changes.map((c) => t(($) => $.gameOver.humansLeft[c.kind], { names: names.format(c.characters.map(characterGivenName)) })),
      t(($) => $.gameOver.humansLeft.count, { count: p.humans }),
    ].join(" ");

  const point = (p: GraphPoint, i: number) => {
    const opens = p.input !== undefined && (openMoment !== undefined || replayId !== undefined);
    const props = {
      className: "humans-point",
      "aria-label": `${when(p)}. ${what(p)}`,
      "data-active": active === i ? "" : undefined,
      onPointerDown: (e: React.PointerEvent) => {
        const touch = e.pointerType === "touch";
        setTouched(touch);
        firstTap.current = touch && active !== i;
      },
      onPointerEnter: (e: React.PointerEvent) => {
        if (e.pointerType === "mouse") setActive(i);
      },
      onFocus: () => setActive(i),
      onClick: (e: React.MouseEvent) => {
        const shows = firstTap.current;
        firstTap.current = false;
        setActive(i);
        if (shows) e.preventDefault();
        else if (opens && openMoment) openMoment(p.input!, p.mind);
      },
    };
    // An all-seeing replay at that step, following the player it happened to, with the end screen closed in case the
    // step ended the game (`parseReplayParams`).
    return opens && !openMoment ? (
      <Link {...props} to={`/replay/${encodeURIComponent(replayId!)}?${new URLSearchParams({ input: String(p.input), seat: p.mind, reveal: "1", end: "0" })}`} />
    ) : (
      <button type="button" {...props} />
    );
  };

  const shown = active === null ? undefined : points[active];
  const linked = openMoment !== undefined || replayId !== undefined;
  return (
    <section className="humans-graph" aria-labelledby={headingId}>
      <h3 id={headingId}>{t(($) => $.gameOver.humansLeft.heading)}</h3>
      <div className="humans-plot">
        <div className="humans-scale" aria-hidden="true">
          {grid.map((n) => (
            <span key={n} style={{ top: height(n) }}>
              {n}
            </span>
          ))}
        </div>
        <div className="humans-scroll">
          <div className="humans-area" style={{ minWidth: width }}>
            {grid.map((n) => (
              <span key={n} className="humans-gridline" style={{ top: height(n) }} />
            ))}
            {days.map((d) => (
              <span key={d.day} className="humans-day" style={{ left: left(d.x) }} aria-hidden="true">
                {t(($) => $.replay.day, { day: d.day })}
              </span>
            ))}
            <svg className="humans-line" viewBox={`0 0 ${width} ${top}`} preserveAspectRatio="none" aria-hidden="true">
              <path d={path} />
            </svg>
            <ol aria-labelledby={headingId}>
              {points.map((p, i) => (
                <li key={i} style={{ left: left(p.x), top: height(p.humans) }}>
                  {point(p, i)}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
      {/* The points' own names say this to a screen reader. */}
      <p className="humans-readout" aria-hidden="true">
        {shown ? (
          <>
            <strong>{when(shown)}</strong> {what(shown)}
            {touched && linked && shown.input !== undefined && <span className="sub"> {t(($) => $.gameOver.humansLeft.tapAgain)}</span>}
          </>
        ) : (
          <span className="sub">{linked ? t(($) => $.gameOver.humansLeft.pick) : t(($) => $.gameOver.humansLeft.pickNoReplay)}</span>
        )}
      </p>
    </section>
  );
}
