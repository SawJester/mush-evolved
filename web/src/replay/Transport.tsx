// The replay's playback controls (#370, docs/plans/replay-viewer.md, story 4), in GameView's `transport` slot. A
// desktop bar with every control, or a phone strip (the timeline over step back, play, step forward, the switcher and
// the channel picker as an icon) with the rest (All-seeing among them) in a "⋯" menu. Where each button goes is worked out by the page (transport.ts); this only draws and reports.

import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import { Slider } from "@base-ui/react/slider";
import { type ChannelId, type CharacterId, characterGivenName, dayOf, type DeathCause, type KeyMoment, type KeyMomentKind, type MarkKind, type PlayerId, type ReplayIndex, type RoomId, type SeatAt } from "@mush2/shared";
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CHECK_ICON, TAB_ICONS, UNCHECK_ICON } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { StrokeIcon } from "../hud/IconButton.tsx";
import { ZOOM_IN_PATH, ZOOM_OUT_PATH } from "../hud/ZoomControls.tsx";
import { chunkOf } from "./replayState.ts";
import type { ServerClock } from "../hud/serverClock.ts";
import { OlderBuildBadge } from "./ReplayNotice.tsx";
import {
  centerWindow,
  chunkAtTime,
  cycleNotches,
  cycleStart,
  dayAt,
  dayStarts,
  edgePull,
  type FilteredStop,
  fitLabels,
  followWindow,
  glideAt,
  inWindow,
  minWindow,
  type MomentStop,
  type Notch,
  notches,
  notchGroup,
  notchStep,
  panWindow,
  seqAtTime,
  type Span,
  type Speed,
  SPEEDS,
  timeSpan,
  type TransportKey,
  zoomWindow,
} from "./transport.ts";
import type { Replay } from "./useReplay.ts";

/** A replay's frozen clock: the step's time, and the next stop's while playing. */
export type ReplayClock = Extract<ServerClock, { frozen: number }>;

/** What the perspective switcher follows: a seat or a ship room (#654). */
export type PerspectiveTarget = { kind: "seat"; seat: PlayerId } | { kind: "room"; room: RoomId };

export interface TransportProps {
  replay: Pick<Replay, "position" | "chunks" | "stale" | "seats" | "rooms" | "followed" | "followedRoom" | "olderBuild" | "seek">;
  index: ReplayIndex;
  /** The game's cycles per day (from any frame: fixed for a game). */
  cyclesPerDay: number;
  mobile: boolean;
  /** Where the timeline's thumb sits and glides to. */
  clock: ReplayClock;
  /** Where each control goes now (`{ load }`: a search to start); null disables it. */
  targets: Record<Exclude<TransportKey, "playPause">, FilteredStop>;
  /** Moves as control `key` says (`ReplayPage`: a seek, or a search ahead). */
  go: (key: Exclude<TransportKey, "playPause">) => void;
  /** The current cycle's pips on the timeline: its marks, or with a filter on, its matching steps. */
  pips: readonly Pip[];
  /** The key moments shown (#913), over the whole game. */
  moments: readonly MomentStop[];
  /** "Only this player" (#653) or "Only this room" (#654). */
  only: boolean;
  onOnly: (only: boolean) => void;
  /** The channel followed (#655), or null. */
  channel: ChannelId | null;
  /** The channels the picker offers: those this perspective reads at the step, and the followed one. */
  channels: readonly ChannelOption[];
  onChannel: (channel: ChannelId | null) => void;
  /** A filtered search is loading cycles ahead (or behind) for the next stop. */
  searching: boolean;
  allSeeing: boolean;
  onPerspective: (target: PerspectiveTarget, allSeeing: boolean) => void;
  playing: boolean;
  onPlayPause: () => void;
  speed: Speed;
  onSpeed: (speed: Speed) => void;
  skip: boolean;
  onSkip: (skip: boolean) => void;
}

/** A channel in the picker, named for this perspective. */
export interface ChannelOption {
  id: ChannelId;
  name: string;
}

/** A pip on the timeline: a mark, a followed seat's own step, or a followed channel's message ("chat"). */
export interface Pip {
  step: number;
  kind: MarkKind | "own";
}

export function Transport(props: TransportProps) {
  const { t } = useTranslation();
  const { replay, index, cyclesPerDay, mobile, targets, go, playing, onPlayPause } = props;
  const span = useMemo(() => timeSpan(index), [index]);
  const timeline = span && (
    <Timeline
      // Another game starts zoomed out again.
      key={`${span.start}-${span.end}`}
      span={span}
      index={index}
      chunks={replay.chunks}
      pips={props.pips}
      pipsLabel={
        props.only
          ? (replay.followedRoom !== null ? t(($) => $.replay.pipsRoom) : t(($) => $.replay.pipsOwn))
          : props.channel !== null
            ? t(($) => $.replay.pipsChannel)
            : t(($) => $.replay.pips)
      }
      moments={props.moments}
      position={replay.position}
      stale={replay.stale}
      clock={props.clock}
      cyclesPerDay={cyclesPerDay}
      seek={replay.seek}
    />
  );
  const day = dayAt(index, replay.position, { cyclesPerDay });
  const label = day ? t(($) => $.replay.dayCycle, { day: day.day, cycle: day.cycleOfDay }) : "";
  const stepButton = (key: Exclude<TransportKey, "playPause">, glyph: string) => (
    <button type="button" className="icon-regular" aria-label={t(($) => $.replay[key])} disabled={targets[key] === null} onClick={() => go(key)}>
      <span aria-hidden="true">{glyph}</span>
    </button>
  );
  const play = (
    <button type="button" className="icon-regular replay-play" aria-label={playing ? t(($) => $.replay.pause) : t(($) => $.replay.play)} aria-pressed={playing} onClick={onPlayPause}>
      <span aria-hidden="true">{playing ? "❚❚" : "▶"}</span>
    </button>
  );
  return (
    <div className="replay-transport" role="group" aria-label={t(($) => $.replay.transport)} data-stale={replay.stale || undefined} data-mobile={mobile || undefined}>
      {/* Read out only when the cycle changes: the text is the same for every step within one. A search is
          announced here only: visible text coming and going would shift the buttons. */}
      <span className="sr-only" role="status">
        {props.searching ? t(($) => $.replay.searching) : label}
      </span>
      {mobile ? (
        <>
          <div className="replay-row replay-timeline">{timeline}</div>
          <div className="replay-row replay-strip">
            {stepButton("stepBack", "◀")}
            {play}
            {stepButton("stepForward", "▶")}
            <Perspective {...props} />
            <ChannelSelect {...props} />
            <MoreMenu {...props} />
          </div>
        </>
      ) : (
        <>
          <div className="replay-row replay-timeline">{timeline}</div>
          <div className="replay-row">
            {stepButton("momentBack", "⇤")}
            {stepButton("stepBack", "◀")}
            {play}
            {stepButton("stepForward", "▶")}
            {stepButton("momentForward", "⇥")}
            <SpeedSelect speed={props.speed} onSpeed={props.onSpeed} />
            <label className="replay-skip">
              <input type="checkbox" checked={props.skip} onChange={(e) => props.onSkip(e.target.checked)} />
              {t(($) => $.replay.skip)}
            </label>
            <Perspective {...props} />
            <button type="button" className="replay-only" aria-pressed={props.only} onClick={() => props.onOnly(!props.only)}>
              <img className="log-chip-box" src={props.only ? CHECK_ICON : UNCHECK_ICON} alt="" />
              {replay.followedRoom !== null ? t(($) => $.replay.onlyRoom) : t(($) => $.replay.only)}
            </button>
            <ChannelSelect {...props} />
            {replay.olderBuild && <OlderBuildBadge />}
          </div>
        </>
      )}
    </div>
  );
}

/** "Day 2 · cycle 3" for a chunk. */
function useChunkLabel(index: ReplayIndex, cyclesPerDay: number) {
  const { t } = useTranslation();
  return (n: number) => {
    const day = dayAt(index, cycleStart(index, n), { cyclesPerDay });
    return day ? t(($) => $.replay.dayCycle, { day: day.day, cycle: day.cycleOfDay }) : "";
  };
}

interface TimelineProps {
  /** The whole game's time. */
  span: Span;
  index: ReplayIndex;
  chunks: Replay["chunks"];
  pips: readonly Pip[];
  /** What the pips are, for a screen reader. */
  pipsLabel: string;
  moments: readonly MomentStop[];
  position: number;
  /** The clock is still an earlier position's: this one's cycle is loading. */
  stale: boolean;
  /** The step on screen's time, and while playing the glide to the next stop's (`ReplayPage`'s frozen clock). */
  clock: ReplayClock;
  cyclesPerDay: number;
  seek: (seq: number) => void;
}

/** The thumb's game time: the step's, or gliding toward the next stop's over the wait for it, one frame at a time. */
function useGlide({ frozen, step }: ReplayClock): number {
  const [glide, setGlide] = useState<{ from: number; to: number; at: number } | null>(null);
  useEffect(() => {
    if (!step) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      setGlide({ from: frozen, to: step.to, at: glideAt(frozen, step.to, step.durationMs, now - t0) });
      if (now - t0 < step.durationMs) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [frozen, step]);
  // A glide left over from another step (or none now) doesn't count.
  return step && glide && glide.from === frozen && glide.to === step.to ? glide.at : frozen;
}

/** Where time `t` is along the visible range, as a CSS length. */
const percentAt = (view: Span, t: number) => `${(100 * (t - view.start)) / (view.end - view.start)}%`;

/** The space kept between two day labels, in px. */
const LABEL_GAP = 8;
/** How far a drag held at an end pans, in visible ranges a second. */
const EDGE_SPEED = 0.6;
/** How fast the wheel zooms: a usual notch (100px) is about one and a half times. */
const WHEEL_ZOOM = 0.004;
/** The most one wheel event counts for, in px (Firefox may send whole pages). */
const WHEEL_MAX = 200;

/** How far a press on a notch may wander and still select it, in px. */
const PRESS_SLOP = 5;
/** A click this soon after a press on a notch ended belongs to that press. */
const CLICK_AFTER_MS = 100;

/** Two fingers on the timeline: the range when they landed, their middle (a fraction of the track) and how far apart. */
interface Pinch {
  view: Span;
  middle: number;
  apart: number;
}

/**
 * The timeline: game time from the first input to the last, idle stretches included (owner, 2026-12-04), or the part
 * of it zoomed in on (#804). Its own state (the glide, a drag, the visible range) re-renders only itself. Dragging
 * seeks to the last input at the thumb's time; over a cycle not loaded yet it seeks to the cycle's start (the page dims
 * the stage) and, once that loads, on to the time. The range follows the thumb whenever the position changes.
 */
function Timeline({ span, index, chunks, pips, pipsLabel, moments, position, stale, clock, cyclesPerDay, seek }: TimelineProps) {
  const { t } = useTranslation();
  const chunkLabel = useChunkLabel(index, cyclesPerDay);
  const shown = useGlide(clock);
  const [drag, setDrag] = useState<number | null>(null);
  // A time dragged to whose cycle is still loading: where to go once it comes.
  const [pending, setPending] = useState<number | null>(null);
  // The time the keys moved the thumb to, kept while its step is on screen: a key's move may be shorter than the wait
  // for the next input, so going back to the step's own time would never get there.
  const [held, setHeld] = useState<{ at: number; seq: number } | null>(null);
  // The visible range. The ref is the newest one: several wheel or pointer events can come before a render.
  const [view, setView] = useState<Span>(span);
  const latest = useRef(view);
  const show = (next: Span) => {
    latest.current = next;
    setView(next);
  };
  // The step a notch was last selected for: its text stays up while the replay is there, as a finger can't hover.
  const [told, setTold] = useState<number | null>(null);
  const days = useMemo(() => dayStarts(index, { cyclesPerDay }), [index, cyclesPerDay]);
  const track = useRef<HTMLDivElement>(null);
  const control = useRef<HTMLDivElement>(null);
  const sizer = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState({ width: 0, label: 0 });

  useLayoutEffect(() => {
    const measure = () => {
      const next = { width: track.current?.clientWidth ?? 0, label: sizer.current?.offsetWidth ?? 0 };
      setSize((s) => (s.width === next.width && s.label === next.label ? s : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (track.current) observer.observe(track.current);
    if (sizer.current) observer.observe(sizer.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (pending === null) return;
    const hit = seqAtTime(index, chunks, pending);
    if (!hit.exact) return;
    setPending(null);
    setHeld((h) => h && { ...h, seq: hit.seq });
    // Unless something else moved the replay to another cycle meanwhile.
    if (chunkOf(index, position) === chunkAtTime(index, pending) && hit.seq !== position) seek(hit.seq);
  }, [pending, chunks, index, position, seek]);

  // The thumb's time, which may be outside the visible range.
  const at = Math.min(span.end, Math.max(span.start, drag ?? pending ?? (held?.seq === position && !clock.step ? held.at : shown)));

  // Follow the thumb: to each new position, and as it glides out of view. Panning away on its own changes neither.
  const followed = useRef(position);
  const lastAt = useRef(at);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `show` only writes the range.
  useLayoutEffect(() => {
    const before = lastAt.current;
    lastAt.current = at;
    if (drag !== null || pending !== null || stale) return;
    const moved = followed.current !== position;
    followed.current = position;
    if (moved || (clock.step && inWindow(latest.current, before))) show(followWindow(latest.current, span, at));
  }, [at, position, drag, pending, stale, clock.step, span]);

  /** Seeks to the last input at `to`, or to its cycle's start until that loads. Returns where it went. */
  const seekTo = (to: number): number => {
    const hit = seqAtTime(index, chunks, to);
    setPending(hit.exact ? null : to);
    if (hit.seq !== position) seek(hit.seq);
    return hit.seq;
  };
  const dragged = useRef(at);
  const dragTo = (to: number) => {
    dragged.current = to;
    setDrag(to);
    setHeld(null);
    seekTo(to);
  };
  /** A key's move (or a screen reader's): from the thumb's real time, in view or not. */
  const moveTo = (to: number) => {
    const next = Math.min(span.end, Math.max(span.start, to));
    setHeld({ at: next, seq: seekTo(next) });
    const { start, end } = latest.current;
    // Off the very end too, where a screen reader's gesture couldn't move it on.
    if (next <= start || next >= end) show(centerWindow(latest.current, span, next));
  };

  // A drag held at an end pans that way, taking the thumb along, until it leaves the end or the game's is reached.
  const [pull, setPull] = useState(0);
  const dragToNow = useRef(dragTo);
  dragToNow.current = dragTo;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `show` only writes the range.
  useEffect(() => {
    if (!pull) return;
    let last = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const was = latest.current;
      const next = panWindow(was, span, (pull * EDGE_SPEED * (was.end - was.start) * Math.max(0, now - last)) / 1000);
      last = now;
      if (next.start !== was.start) {
        show(next);
        dragToNow.current(dragged.current + next.start - was.start);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pull, span]);
  const letGo = () => {
    setDrag(null);
    setPull(0);
  };

  // The wheel zooms around the time under the cursor; Shift or a sideways scroll pans. A native listener, since React's
  // is passive and couldn't stop the page from scrolling. Ctrl+wheel stays the browser's, as in the room view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `show` only writes the range.
  useEffect(() => {
    const el = control.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const box = track.current?.getBoundingClientRect();
      if (!box?.width) return;
      // Firefox may count in lines or pages rather than pixels.
      const px = (delta: number) => Math.min(WHEEL_MAX, Math.max(-WHEEL_MAX, delta * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 800 : 1)));
      const was = latest.current;
      // Browsers differ on whether Shift turns the wheel sideways themselves.
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) show(panWindow(was, span, (px(e.deltaX || e.deltaY) / box.width) * (was.end - was.start)));
      else if (e.deltaY) show(zoomWindow(was, span, Math.exp(px(e.deltaY) * WHEEL_ZOOM), Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [span]);

  // Pinch: the first finger seeks as any tap does; a second one puts that back, and from then on, until every finger is
  // lifted, the slider's own moves are ignored (`pinched`).
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<Pinch | null>(null);
  const pinched = useRef(false);
  const beforeTouch = useRef({ position, held });
  const spread = (): Omit<Pinch, "view"> | null => {
    const [a, b] = [...fingers.current.values()];
    const box = track.current?.getBoundingClientRect();
    if (!a || !b || !box?.width) return null;
    // Never so close that a small move is a huge zoom.
    return { middle: ((a.x + b.x) / 2 - box.left) / box.width, apart: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const anchor = () => {
    const s = spread();
    pinch.current = s && { ...s, view: latest.current };
  };
  // A press on a notch (#913) goes to its step on release. Until it moves it seeks nowhere; once it does it is a drag
  // like any other, and a second finger makes it a pinch. A notch is named by its first step: playback moving the range
  // changes its place in the list.
  const press = useRef<{ notch: number; x: number; y: number; moved: boolean } | null>(null);
  const released = useRef(Number.NEGATIVE_INFINITY);
  const onPointerDown = (e: PointerEvent) => {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-notch]") : null;
    press.current = button && e.button === 0 && fingers.current.size === 0 ? { notch: Number(button.dataset["notch"]), x: e.clientX, y: e.clientY, moved: false } : null;
    if (e.isPrimary || fingers.current.size === 0) {
      fingers.current.clear();
      pinch.current = null;
      pinched.current = false;
      beforeTouch.current = { position, held };
    }
    if (e.pointerType !== "touch") return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size < 2) return;
    if (!pinched.current) {
      pinched.current = true;
      letGo();
      setPending(null);
      setHeld(beforeTouch.current.held);
      if (position !== beforeTouch.current.position) seek(beforeTouch.current.position);
    }
    anchor();
  };
  const onPointerMove = (e: PointerEvent) => {
    const pressed = press.current;
    if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > PRESS_SLOP) pressed.moved = true;
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const from = pinch.current;
    const to = from && spread();
    if (from && to) show(zoomWindow(from.view, span, from.apart / to.apart, from.middle, to.middle));
  };
  const onPointerEnd = (e: PointerEvent) => {
    const pressed = press.current;
    press.current = null;
    if (pressed) {
      released.current = e.timeStamp;
      if (!pressed.moved && e.type === "pointerup") pick(pressed.notch);
    }
    if (fingers.current.delete(e.pointerId)) anchor();
  };

  const length = view.end - view.start;
  // Pointer and arrow-key resolution: a thousandth of what is visible; Shift or Page keys move a twentieth.
  const step = Math.max(1, Math.round(length / 1000));
  const largeStep = step * 50;
  // The slider's own keys stop at its ends and start from where it draws the thumb, so the keys are handled here.
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.shiftKey ? largeStep : step;
    const to = { ArrowRight: at + by, ArrowUp: at + by, ArrowLeft: at - by, ArrowDown: at - by, PageUp: at + largeStep, PageDown: at - largeStep, Home: span.start, End: span.end }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    moveTo(to);
  };
  const onChange = (value: number, reason: string) => {
    if (reason !== "drag" && reason !== "track-press") return moveTo(value);
    if (pinched.current || (press.current && !press.current.moved)) return;
    dragTo(value);
    setPull(reason === "drag" ? edgePull((value - view.start) / length) : 0);
  };

  const visible = inWindow(view, at);
  const zoomBy = (factor: number) => show(zoomWindow(view, span, factor, visible ? (at - view.start) / length : 0.5));
  const labels = useMemo(() => fitLabels(days, view, size.width, size.label, LABEL_GAP), [days, view, size]);
  const marks = useMemo(() => notches(moments, view, size.width), [moments, view, size.width]);
  const pick = (step: number) => {
    const notch = marks.find((n) => n.stops.some((s) => s.step === step));
    if (!notch) return;
    const to = notchStep(notch, position);
    setDrag(null);
    setPending(null);
    setHeld(null);
    setTold(to);
    if (to !== position) seek(to);
  };
  const cycles = useMemo(() => cycleNotches(index, days, view, size.width), [index, days, view, size.width]);
  return (
    <>
      <Slider.Root
        className="replay-scrubber"
        value={Math.min(view.end, Math.max(view.start, at))}
        min={view.start}
        max={view.end}
        step={step}
        largeStep={largeStep}
        onValueChange={(value, details) => onChange(value, details.reason)}
        onValueCommitted={letGo}
      >
        <Slider.Control
          ref={control}
          className="replay-scrubber-control"
          onPointerDownCapture={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <Slider.Track ref={track} className="replay-scrubber-track">
            <Slider.Indicator className="replay-scrubber-fill" />
            {/* Notches and labels for the days and cycles; the thumb's value text already says them, so a screen reader skips these. */}
            {cycles.map((c) => (
              <span key={c} className="replay-cycle-notch" style={{ left: percentAt(view, c) }} aria-hidden="true" />
            ))}
            {days.map((d) => inWindow(view, d.at) && <span key={d.day} className="replay-day-notch" style={{ left: percentAt(view, d.at) }} aria-hidden="true" />)}
            {labels.map((d) => (
              <span key={d.day} className="replay-day-label" style={{ transform: `translateX(${d.left}px)` }} aria-hidden="true">
                {t(($) => $.replay.day, { day: d.day })}
              </span>
            ))}
            <span ref={sizer} className="replay-day-label sizer" aria-hidden="true">
              {t(($) => $.replay.day, { day: days.at(-1)?.day ?? 1 })}
            </span>
            <Pips index={index} chunks={chunks} pips={pips} label={pipsLabel} chunk={chunkOf(index, position)} view={view} />
            <Moments
              notches={marks}
              view={view}
              cyclesPerDay={cyclesPerDay}
              told={told === position && drag === null ? position : null}
              onPick={(step, time) => {
                // The browser's own click after a press the pointer handlers already dealt with.
                if (time - released.current > CLICK_AFTER_MS) pick(step);
              }}
            />
            <Slider.Thumb
              className="replay-scrubber-thumb"
              data-out={visible ? undefined : ""}
              aria-label={t(($) => $.replay.timeline)}
              // The thumb's real time: out of view, the slider's own value is only the nearest end.
              getAriaValueText={() => chunkLabel(chunkAtTime(index, at))}
              onKeyDown={onKeyDown}
            >
              {/* While dragging, the day and cycle the thumb is over, where letting go lands. */}
              {drag !== null && (
                // Slid along with the thumb so it never runs off either end: its left edge at the start, its right edge at the end.
                <span className="tooltip replay-scrubber-tip" style={{ transform: `translateX(-${percentAt(view, Math.min(view.end, Math.max(view.start, drag)))})` }} aria-hidden="true">
                  {chunkLabel(chunkAtTime(index, drag))}
                </span>
              )}
            </Slider.Thumb>
          </Slider.Track>
        </Slider.Control>
      </Slider.Root>
      <button type="button" className="icon-regular" aria-label={t(($) => $.replay.timelineZoomOut)} disabled={length >= span.end - span.start} onClick={() => zoomBy(2)}>
        <StrokeIcon d={ZOOM_OUT_PATH} />
      </button>
      <button type="button" className="icon-regular" aria-label={t(($) => $.replay.timelineZoomIn)} disabled={length <= minWindow(span)} onClick={() => zoomBy(0.5)}>
        <StrokeIcon d={ZOOM_IN_PATH} />
      </button>
    </>
  );
}

/**
 * The current cycle's marks (#371), the followed seat's steps (#653) or the followed channel's (#655), as pips on the
 * timeline, at their inputs' times and coloured by kind. They are drawn under the thumb and take no pointer, so dragging works through them; a
 * screen reader reads them as a list.
 */
function Pips({ index, chunks, pips: list, label, chunk, view }: { index: ReplayIndex; chunks: Replay["chunks"]; pips: readonly Pip[]; label: string; chunk: number; view: Span }) {
  const { t, i18n } = useTranslation();
  const loaded = chunks[chunk];
  const info = index.chunks[chunk];
  if (!list.length || !loaded || !info) return null;
  const time = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <ul className="replay-pips" aria-label={label}>
      {list.map((m) => {
        const at = loaded.at[m.step - info.firstInput] ?? info.from;
        if (!inWindow(view, at)) return null;
        return (
          <li key={m.step} className={`replay-pip ${m.kind}`} style={{ left: percentAt(view, at) }}>
            <span className="sr-only">{t(($) => $.replay.pip, { kind: t(($) => $.replay.mark[m.kind]), time: time.format(at) })}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** The most lines a notch's tooltip lists; the rest are counted. */
const TIP_LINES = 6;

/** The moments told together, by who they happened to. */
const PERSON_MOMENTS = ["died", "converted", "cured"] as const;
type PersonMoment = (typeof PERSON_MOMENTS)[number];
type OtherMoment = Exclude<KeyMomentKind, PersonMoment>;
const isOther = (m: KeyMoment): m is KeyMoment & { kind: OtherMoment } => !(PERSON_MOMENTS as readonly string[]).includes(m.kind);

/** What happened in a step, one sentence each, people it happened to together. */
function useMomentText() {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const list = useMemo(() => new Intl.ListFormat(i18n.language, { type: "conjunction" }), [i18n.language]);
  const one = (m: KeyMoment & { kind: OtherMoment }): string => {
    const { kind } = m;
    const name = m.character === undefined ? "" : characterGivenName(m.character);
    switch (kind) {
      case "titlePassed":
        return t(($) => $.replay.moment.titlePassed, { name, title: names.title(m.title ?? "") });
      case "projectDone":
        return t(($) => $.replay.moment.projectDone, { project: names.project(m.project ?? "") });
      case "researchDone":
        return t(($) => $.replay.moment.researchDone, { research: names.research(m.research ?? "") });
      case "launched":
        return m.destination === "eden" ? t(($) => $.replay.moment.launchedEden) : t(($) => $.replay.moment.launchedSol);
      case "expeditionLost":
        return m.character === undefined ? t(($) => $.replay.moment.icarusLost) : t(($) => $.replay.moment.crewLost, { name });
      default:
        return t(($) => $.replay.moment[kind]);
    }
  };
  // Who it happened to, with what they died of (#737) unless the replay is from before that was kept.
  const person = (character: CharacterId, cause?: DeathCause) => (cause ? `${characterGivenName(character)} (${names.deathCause(cause, character)})` : characterGivenName(character));
  return ({ moments }: MomentStop): string[] => {
    const people = PERSON_MOMENTS.flatMap((kind) => {
      const who = moments.filter((m) => m.kind === kind).flatMap((m) => (m.character ? [person(m.character, m.cause)] : []));
      return who.length ? [t(($) => $.gameOver.humansLeft[kind], { names: list.format(who) })] : [];
    });
    return [...people, ...moments.filter(isOther).map(one)];
  };
}

/** Each group's shape, in a 10 by 10 box: told apart without the colours. */
const MOMENT_SHAPES: Readonly<Record<ReturnType<typeof notchGroup>, string>> = {
  crew: "M5 0.5A4.5 4.5 0 1 0 5 9.5A4.5 4.5 0 1 0 5 0.5Z",
  travel: "M1 0.5L9.5 5L1 9.5Z",
  danger: "M5 0L10 5L5 10L0 5Z",
  achievement: "M5 0L6.5 3.4L10 3.8L7.4 6.2L8.1 10L5 8.1L1.9 10L2.6 6.2L0 3.8L3.5 3.4Z",
  power: "M1 1H9V9H1Z",
  mixed: "M3.5 0H6.5V3.5H10V6.5H6.5V10H3.5V6.5H0V3.5H3.5Z",
};

/**
 * The key moments on the timeline (#913), over the whole game: a list of buttons above the track. A notch shows its
 * group's shape, or for several steps their number. A press goes through the slider's own handlers (`Timeline`), so a
 * drag or pinch may start on one; `onPick` gets the keyboard's and a screen reader's clicks.
 */
function Moments({ notches: list, view, cyclesPerDay, told, onPick }: { notches: readonly Notch[]; view: Span; cyclesPerDay: number; told: number | null; onPick: (step: number, time: number) => void }) {
  const { t } = useTranslation();
  const text = useMomentText();
  // The first step of the notch under the mouse or with the focus.
  const [active, setActive] = useState<number | null>(null);
  if (!list.length) return null;
  const line = (stop: MomentStop) => {
    const { day, cycleOfDay } = dayOf({ cycle: stop.moments[0]!.cycle, config: { cyclesPerDay } });
    return { when: t(($) => $.replay.dayCycle, { day, cycle: cycleOfDay }), what: text(stop) };
  };
  const holding = (step: number | null) => list.find((n) => n.stops.some((s) => s.step === step));
  const shown = holding(active) ?? holding(told);
  const left = shown && percentAt(view, shown.at);
  const lines = shown?.stops.flatMap((s) => {
    const { when, what } = line(s);
    return what.map((w, i) => ({ key: `${s.step}-${i}`, when, what: w }));
  });
  return (
    <>
      <ol className="replay-moments" aria-label={t(($) => $.replay.moments)}>
        {list.map((n) => {
          const group = notchGroup(n);
          const first = n.stops[0]!.step;
          return (
            <li key={first} style={{ left: percentAt(view, n.at) }}>
              <button
                type="button"
                className="replay-moment"
                data-notch={first}
                data-group={group}
                aria-label={n.stops.map((s) => `${line(s).when}. ${line(s).what.join(" ")}`).join(" ")}
                onPointerEnter={(e) => e.pointerType === "mouse" && setActive(first)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(first)}
                onBlur={() => setActive(null)}
                onClick={(e) => onPick(first, e.timeStamp)}
              >
                {n.stops.length > 1 ? (
                  <span className="replay-moment-count">{n.stops.length}</span>
                ) : (
                  <svg viewBox="0 0 10 10" aria-hidden="true">
                    <path d={MOMENT_SHAPES[group]} />
                  </svg>
                )}
              </button>
            </li>
          );
        })}
      </ol>
      {lines && (
        // Slid along like the drag's tip, so it never runs off either end. The buttons' own names say this to a screen reader.
        <span className="tooltip replay-moment-tip" style={{ left, transform: `translateX(-${left})` }} aria-hidden="true">
          {lines.slice(0, TIP_LINES).map((l) => (
            <span key={l.key}>
              <strong>{l.when}</strong> {l.what}
            </span>
          ))}
          {lines.length > TIP_LINES && <span>{t(($) => $.replay.momentsMore, { count: lines.length - TIP_LINES })}</span>}
        </span>
      )}
    </>
  );
}

function SpeedSelect({ speed, onSpeed }: { speed: Speed; onSpeed: (speed: Speed) => void }) {
  const { t } = useTranslation();
  return (
    <Select.Root value={speed} onValueChange={(v) => v !== null && onSpeed(v)}>
      <Select.Trigger className="replay-select" aria-label={t(($) => $.replay.speed)}>
        <Select.Value>{() => t(($) => $.replay.speedValue, { speed })}</Select.Value>
        <Select.Icon aria-hidden="true">▾</Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner sideOffset={4} alignItemWithTrigger={false} className="feature-select-positioner">
          <Select.Popup className="feature-select-popup">
            <Select.List>
              {SPEEDS.map((s) => (
                <Select.Item key={s} value={s} className="feature-select-item">
                  <Select.ItemText>{t(($) => $.replay.speedValue, { speed: s })}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

/** A seat's name in the switcher: its character's given name now, and where it started if a Transfer moved it. */
function useSeatName() {
  const { t } = useTranslation();
  return (s: SeatAt) => (s.moved ? t(($) => $.replay.seatMoved, { character: characterGivenName(s.character), start: characterGivenName(s.start) }) : characterGivenName(s.character));
}

/** What the switcher follows now: the followed room, else the followed seat (null before the seats are known). */
function perspectiveTarget({ seats, followed, followedRoom }: TransportProps["replay"]): PerspectiveTarget | null {
  if (followedRoom !== null) return { kind: "room", room: followedRoom };
  const seat = seats.find((s) => s.seat === followed);
  return seat ? { kind: "seat", seat: seat.seat } : null;
}

/** The perspective switcher ("All-seeing" or a seat's own / room-public view) with seats followed by the ship's rooms (#654). */
function Perspective({ replay, allSeeing, onPerspective, mobile }: TransportProps) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const seatName = useSeatName();
  const { seats, rooms, followed, followedRoom } = replay;
  const sortedRooms = useMemo(
    () => [...rooms].sort((a, b) => names.room(a).localeCompare(names.room(b), i18n.language)),
    [rooms, names, i18n.language],
  );
  const currentSeat = followedRoom === null ? seats.find((s) => s.seat === followed) : undefined;
  const currentTarget = perspectiveTarget(replay);
  if (!currentTarget) return null;

  const value = currentTarget.kind === "room" ? `room:${currentTarget.room}` : `seat:${currentTarget.seat}`;
  const shortLabel = currentTarget.kind === "room" ? names.room(currentTarget.room) : characterGivenName(currentSeat!.character);
  const badge =
    currentTarget.kind === "room"
      ? allSeeing
        ? t(($) => $.replay.followingRoomAll, { room: shortLabel })
        : t(($) => $.replay.followingRoom, { room: shortLabel })
      : allSeeing
        ? t(($) => $.replay.followingAll, { character: shortLabel })
        : t(($) => $.replay.seenBy, { character: shortLabel });

  const onSelect = (v: string | null) => {
    if (v === null) return;
    if (v.startsWith("room:")) onPerspective({ kind: "room", room: v.slice(5) as RoomId }, allSeeing);
    else if (v.startsWith("seat:")) onPerspective({ kind: "seat", seat: v.slice(5) as PlayerId }, allSeeing);
  };

  return (
    <div className="replay-perspective">
      {/* A checkbox chip like the room log's Room and Personal (RoomLog.tsx `ModeChips`): the plain sprite either way. On a phone it is in the ⋯ menu. */}
      {!mobile && (
        <button type="button" className="replay-all-seeing" aria-pressed={allSeeing} onClick={() => onPerspective(currentTarget, !allSeeing)}>
          <img className="log-chip-box" src={allSeeing ? CHECK_ICON : UNCHECK_ICON} alt="" />
          {t(($) => $.replay.allSeeing)}
        </button>
      )}
      <Select.Root value={value} onValueChange={onSelect}>
        <Select.Trigger className="replay-select replay-seat" aria-label={t(($) => $.replay.perspective)}>
          <Select.Value>{() => (mobile ? shortLabel : badge)}</Select.Value>
          <Select.Icon aria-hidden="true">▾</Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Positioner sideOffset={4} alignItemWithTrigger={false} className="feature-select-positioner">
            <Select.Popup className="feature-select-popup replay-select-popup">
              <Select.List>
                {seats.length > 0 && (
                  <Select.Group>
                    <Select.GroupLabel className="replay-select-group-label">{t(($) => $.replay.perspectiveCrew)}</Select.GroupLabel>
                    {seats.map((s) => (
                      <Select.Item key={s.seat} value={`seat:${s.seat}`} className="feature-select-item">
                        <Select.ItemText>{seatName(s)}</Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Group>
                )}
                {seats.length > 0 && sortedRooms.length > 0 && <Select.Separator className="replay-select-separator" />}
                {sortedRooms.length > 0 && (
                  <Select.Group>
                    <Select.GroupLabel className="replay-select-group-label">{t(($) => $.replay.perspectiveRooms)}</Select.GroupLabel>
                    {sortedRooms.map((r) => (
                      <Select.Item key={r} value={`room:${r}`} className="feature-select-item">
                        <Select.ItemText>{names.room(r)}</Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Group>
                )}
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

/** The value for "no channel followed" in the picker (channel ids never are empty). */
const NO_CHANNEL = "";

/**
 * The channel picker (#655): follow one of the channels this perspective reads, or none. On a phone the trigger is an
 * icon button with the global chat's icon, pulsing while a channel is followed (as the watch button does while spectating).
 */
function ChannelSelect({ channel, channels, onChannel, mobile }: TransportProps) {
  const { t } = useTranslation();
  const current = channels.find((c) => c.id === channel);
  const shown = current ? t(($) => $.replay.followingChannel, { name: current.name }) : t(($) => $.replay.noChannel);
  return (
    <Select.Root value={channel ?? NO_CHANNEL} onValueChange={(v) => v !== null && onChannel(v === NO_CHANNEL ? null : (v as ChannelId))}>
      {mobile ? (
        <Select.Trigger className="icon-regular replay-channel-icon" aria-label={`${t(($) => $.replay.channel)}: ${shown}`} data-following={current ? "" : undefined}>
          <img src={TAB_ICONS.global} alt="" />
        </Select.Trigger>
      ) : (
        <Select.Trigger className="replay-select replay-channel" aria-label={t(($) => $.replay.channel)}>
          <Select.Value>{() => shown}</Select.Value>
          <Select.Icon aria-hidden="true">▾</Select.Icon>
        </Select.Trigger>
      )}
      <Select.Portal>
        <Select.Positioner sideOffset={4} alignItemWithTrigger={false} className="feature-select-positioner">
          <Select.Popup className="feature-select-popup replay-select-popup">
            <Select.List>
              <Select.Item value={NO_CHANNEL} className="feature-select-item">
                <Select.ItemText>{t(($) => $.replay.noChannel)}</Select.ItemText>
              </Select.Item>
              {channels.map((c) => (
                <Select.Item key={c.id} value={c.id} className="feature-select-item">
                  <Select.ItemText>{c.name}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

/** The phone strip's overflow: moments, cycles, All-seeing, skip, only this player and speed. */
function MoreMenu({ replay, targets, go, speed, onSpeed, skip, onSkip, only, onOnly, allSeeing, onPerspective }: TransportProps) {
  const { t } = useTranslation();
  const target = perspectiveTarget(replay);
  const item = (key: "momentBack" | "momentForward" | "cycleBack" | "cycleForward") => (
    <Menu.Item render={<button type="button" />} nativeButton disabled={targets[key] === null} onClick={() => go(key)}>
      {t(($) => $.replay[key])}
    </Menu.Item>
  );
  return (
    <Menu.Root>
      <Menu.Trigger className="icon-regular" aria-label={t(($) => $.replay.more)}>
        <span aria-hidden="true">⋯</span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={6} align="end" side="top" className="menu-positioner">
          <Menu.Popup className="menu-popup replay-menu">
            {item("momentBack")}
            {item("momentForward")}
            {item("cycleBack")}
            {item("cycleForward")}
            {target && (
              <Menu.CheckboxItem render={<button type="button" />} nativeButton checked={allSeeing} onCheckedChange={(v) => onPerspective(target, v)} closeOnClick={false}>
                <Menu.CheckboxItemIndicator keepMounted className="replay-check">
                  {allSeeing ? "☑" : "☐"}
                </Menu.CheckboxItemIndicator>
                {t(($) => $.replay.allSeeing)}
              </Menu.CheckboxItem>
            )}
            <Menu.CheckboxItem render={<button type="button" />} nativeButton checked={skip} onCheckedChange={onSkip} closeOnClick={false}>
              <Menu.CheckboxItemIndicator keepMounted className="replay-check">
                {skip ? "☑" : "☐"}
              </Menu.CheckboxItemIndicator>
              {t(($) => $.replay.skip)}
            </Menu.CheckboxItem>
            <Menu.CheckboxItem render={<button type="button" />} nativeButton checked={only} onCheckedChange={onOnly} closeOnClick={false}>
              <Menu.CheckboxItemIndicator keepMounted className="replay-check">
                {only ? "☑" : "☐"}
              </Menu.CheckboxItemIndicator>
              {replay.followedRoom !== null ? t(($) => $.replay.onlyRoom) : t(($) => $.replay.only)}
            </Menu.CheckboxItem>
            <Menu.Group>
              <Menu.GroupLabel className="replay-menu-label">{t(($) => $.replay.speed)}</Menu.GroupLabel>
              <Menu.RadioGroup value={speed} onValueChange={(v) => onSpeed(v as Speed)} className="replay-speeds">
                {SPEEDS.map((s) => (
                  <Menu.RadioItem key={s} value={s} render={<button type="button" />} nativeButton closeOnClick={false}>
                    {t(($) => $.replay.speedValue, { speed: s })}
                  </Menu.RadioItem>
                ))}
              </Menu.RadioGroup>
            </Menu.Group>
            {replay.olderBuild && <OlderBuildBadge />}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
