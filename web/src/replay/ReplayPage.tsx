// The replay page, /replay/:id (#370, docs/plans/replay-viewer.md, story 4): a finished game in GameView, read-only,
// with the transport. `useReplay` loads it; transport.ts decides where each control goes; this holds the playback
// state (playing, speed, skip, the seat followed), the timer and the keyboard, and keeps the URL on the moment shown.
//
// - The clock is frozen at the step's time, so countdowns and action bars stand still and jump with each step.
// - The cycle countdown shows only for a game whose cycles ran on a clock (`index.realTime`), counting to when the
//   next cycle actually began.
// - Walks play on a single step forward; any other move (back, a jump, a seat switch) snaps everyone into place.
// - The HUD's replay additions (#371, `replayHud`): all-seeing's hidden side when following in that mode, and on every
//   log line and message a button that jumps to the step that wrote it (loading older cycles first when needed).

import type { PlayerId, ReportTargetBy } from "@mush2/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, useMe } from "../account/api.ts";
import { GameView } from "../GameView.tsx";
import { ReportProvider } from "../hud/ReportDialog.tsx";
import type { ReplayHud } from "../hud/replayHud.tsx";
import { useMobile } from "../useMobile.ts";
import { ReplayNotice } from "./ReplayNotice.tsx";
import { chunkOf, lastSeq, type Step, stepAt } from "./replayState.ts";
import { type ReplayClock, Transport, type TransportProps } from "./Transport.tsx";
import {
  cycleStart,
  lineSeq,
  marksOf,
  nextCycle,
  nextStop,
  ownsKey,
  parseReplayParams,
  playInterval,
  prevCycle,
  prevStop,
  replayParams,
  type Speed,
  transportKey,
} from "./transport.ts";
import { useReplay } from "./useReplay.ts";
import "./replay.css";

/** Whether moving from `from` to `to` should snap walkers instead of animating: anything but one step forward. */
function snaps(from: { seq: number; seat: PlayerId | null } | null, to: Step | null, seat: PlayerId | null): boolean {
  return !(from && to && to.seq === from.seq + 1 && seat === from.seat);
}

export default function ReplayPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const mobile = useMobile();
  const [search, setSearch] = useSearchParams();
  // The URL is read once: after that the page writes it.
  const [initial] = useState(() => parseReplayParams(search));
  const [seat, setSeat] = useState<PlayerId | null>(initial.seat);
  const [allSeeing, setAllSeeing] = useState(initial.allSeeing);
  const replay = useReplay(id, { ...(initial.input !== undefined && { start: initial.input }), seat, allSeeing });
  const { index, position, start, step, stale, followed, seek, status } = replay;
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [skip, setSkip] = useState(true);

  // The moment on screen, in the URL; `replace`, so Back leaves the page instead of undoing steps.
  useEffect(() => {
    if (status !== "ready" || followed === null) return;
    setSearch(replayParams({ input: position, seat: followed, allSeeing }), { replace: true });
  }, [status, position, followed, allSeeing, setSearch]);

  // Walks: decided once per frame shown (the derived-state pattern), so other renders don't snap a walk under way.
  const [walk, setWalk] = useState<{ step: Step | null; seat: PlayerId | null; snap: boolean }>({ step: null, seat: null, snap: true });
  if (walk.step !== step || walk.seat !== followed) {
    setWalk({ step, seat: followed, snap: snaps(walk.step && { seq: walk.step.seq, seat: walk.seat }, step, followed) });
  }

  // Reports (#74): offered only to a signed-in account that played this multiplayer game, against the other seats.
  // Bodies map to the seat playing them at this frame, as a Transfer can move a seat into another body.
  const { me } = useMe();
  const signedIn = me?.status === "signed_in";
  const [seatLookup, setSeatLookup] = useState<{ roomId: string; seat: PlayerId } | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    api.api.reports.seats
      .$get({ query: { rooms: id } })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (!live) return;
        const seat = r && r.ok ? r.seats[id] : undefined;
        setSeatLookup(seat ? { roomId: id, seat } : null);
      })
      .catch(() => {
        if (live) setSeatLookup(null);
      });
    return () => {
      live = false;
    };
  }, [id, signedIn]);
  const mySeat = signedIn && seatLookup?.roomId === id ? seatLookup.seat : null;
  const resolveReportTarget = useCallback(
    (target: PlayerId): { target: PlayerId; targetBy: ReportTargetBy } | null => {
      const at = replay.seats.find((s) => s.body === target);
      return at && at.seat !== mySeat ? { target: at.seat, targetBy: "seat" } : null;
    },
    [replay.seats, mySeat],
  );

  const marks = useMemo(() => (index ? marksOf(replay.chunks, index) : {}), [index, replay.chunks]);
  const targets = useMemo((): TransportProps["targets"] => {
    if (!index) return { stepBack: null, stepForward: null, eventBack: null, eventForward: null, cycleBack: null, cycleForward: null };
    const mode = skip ? "skip" : "raw";
    // Nothing before `start` (the empty ship waiting for its crew): a stop before it goes to it, or nowhere from it.
    const back = (to: number | null) => (to === null || to >= start ? to : position > start ? start : null);
    return {
      stepBack: back(prevStop(index, marks, position, mode)),
      stepForward: nextStop(index, marks, position, mode),
      eventBack: back(prevStop(index, marks, position, "event")),
      eventForward: nextStop(index, marks, position, "event"),
      cycleBack: back(prevCycle(index, position)),
      cycleForward: nextCycle(index, position),
    };
  }, [index, marks, position, start, skip]);

  const playPause = useCallback(() => {
    if (!index) return;
    if (!playing && position >= lastSeq(index)) seek(start);
    setPlaying(!playing);
  }, [index, playing, position, start, seek]);

  // The next stop's time in the game, while playing: how long to wait for it, and where action bars fill to.
  const frozenAt = step?.at ?? 0;
  const nextAt =
    playing && !stale && index && targets.stepForward !== null
      ? (stepAt(index, replay.chunks, targets.stepForward)?.at ?? index.chunks[chunkOf(index, targets.stepForward)]?.from ?? null)
      : null;
  const stepMs = playInterval(speed, nextAt === null ? null : nextAt - frozenAt);

  // Playback: one stop per interval, as long as the real gap to it (capped). It waits while the frame is stale (its
  // chunk loading) and stops at the end.
  useEffect(() => {
    if (!playing || stale || !index) return;
    const timer = setTimeout(() => {
      if (position >= lastSeq(index)) return setPlaying(false);
      const next = targets.stepForward;
      if (next !== null) seek(next);
    }, stepMs);
    return () => clearTimeout(timer);
  }, [playing, stale, index, position, targets, stepMs, seek]);

  // The keyboard, on the page, unless the focused control uses the key itself.
  const keys = useRef({ targets, playPause, seek });
  keys.current = { targets, playPause, seek };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || ownsKey(e.target instanceof Element ? e.target : null, e.key)) return;
      const key = transportKey(e);
      if (!key) return;
      e.preventDefault();
      if (key === "playPause") return keys.current.playPause();
      const to = keys.current.targets[key];
      if (to !== null) keys.current.seek(to);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Click to jump (#371): to the step that wrote a line, once the chunk holding it is loaded. A line older than the
  // loaded chunks first moves to the start of an earlier cycle, which loads it; the effect runs again as chunks come.
  const [jumping, setJumping] = useState<{ kind: "log" | "chat"; id: number; at: number | undefined } | null>(null);
  useEffect(() => {
    if (!jumping || !index) return;
    const hit = lineSeq(index, replay.chunks, jumping.kind, jumping.id, jumping.at);
    if (hit === null || "seq" in hit) {
      setJumping(null);
      if (hit) seek(hit.seq);
      return;
    }
    if (chunkOf(index, position) !== hit.load) seek(cycleStart(index, hit.load));
  }, [jumping, index, replay.chunks, position, seek]);
  const jump = useCallback((kind: "log" | "chat", id: number, at: number | undefined) => {
    setPlaying(false);
    setJumping({ kind, id, at });
  }, []);
  const shown = replay.view;
  const replayHud = useMemo<ReplayHud | undefined>(
    () => (shown ? { reveal: shown.reveal, channels: shown.view.privateChannels, jump } : undefined),
    [shown, jump],
  );

  const onPerspective = useCallback((s: PlayerId, all: boolean) => {
    setSeat(s);
    setAllSeeing(all);
  }, []);
  // Back to where the game is listed: the finished games, or the lobby for a single-player game (never in the list).
  const home = replay.summary?.singlePlayer ? "/" : "/games";
  const leave = useCallback(() => navigate(home), [navigate, home]);
  // While playing, tell action bars (and the timeline's thumb) when the next stop falls, so they move across the step
  // at playback speed.
  const clock = useMemo<ReplayClock>(
    () => (nextAt !== null && nextAt > frozenAt ? { frozen: frozenAt, step: { to: nextAt, durationMs: stepMs } } : { frozen: frozenAt }),
    [frozenAt, nextAt, stepMs],
  );

  if (status !== "ready" || !index || !step || replay.cyclesPerDay === null) {
    return (
      <main className="replay-page">
        <ReplayNotice replay={replay} />
        {status !== "loading" && status !== "preparing" && status !== "ready" && (
          <p className="replay-back">
            <Link to={home}>{t(home === "/" ? "replay.backLobby" : "replay.back")}</Link>
          </p>
        )}
      </main>
    );
  }

  const transport = (
    <Transport
      replay={replay}
      index={index}
      cyclesPerDay={replay.cyclesPerDay}
      mobile={mobile}
      clock={clock}
      targets={targets}
      marks={marks}
      allSeeing={allSeeing}
      onPerspective={onPerspective}
      playing={playing}
      onPlayPause={playPause}
      speed={speed}
      onSpeed={setSpeed}
      skip={skip}
      onSkip={setSkip}
    />
  );

  if (!replay.view) {
    // Nobody aboard yet (an empty ship's launch state): the transport alone, to move on.
    return (
      <main className="replay-page replay-empty">
        <div className="game-transport">{transport}</div>
        <p className="replay-notice">{t("replay.nobodyAboard")}</p>
      </main>
    );
  }

  return (
    <ReportProvider
      roomId={id}
      enabled={mySeat !== null}
      allowMessages={false}
      minCycle={index.chunks[0]?.cycle}
      maxCycle={index.chunks[index.chunks.length - 1]?.cycle}
      resolvePlayerTarget={resolveReportTarget}
    >
      <GameView
        view={replay.view.view}
        onLeave={leave}
        clock={clock}
        nextCycleAt={index.realTime ? (index.chunks[step.chunk + 1]?.from ?? null) : null}
        transport={transport}
        snapWalks={walk.snap}
        replayHud={replayHud}
      />
    </ReportProvider>
  );
}
