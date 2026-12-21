// The replay's playback controls (#370, docs/plans/replay-viewer.md, story 4), in GameView's `transport` slot. A
// desktop bar with every control, or a phone strip (the timeline over step back, play, step forward, the switcher and
// the channel picker as an icon) with the rest (All-seeing among them) in a "⋯" menu. Where each button goes is worked out by the page (transport.ts); this only draws and reports.

import { Menu } from "@base-ui/react/menu";
import { Select } from "@base-ui/react/select";
import { Slider } from "@base-ui/react/slider";
import { type ChannelId, characterGivenName, type MarkKind, type PlayerId, type ReplayIndex, type RoomId, type SeatAt } from "@mush2/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { CHECK_ICON, TAB_ICONS, UNCHECK_ICON } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { chunkOf } from "./replayState.ts";
import type { ServerClock } from "../hud/serverClock.ts";
import { OlderBuildBadge } from "./ReplayNotice.tsx";
import { chunkAtTime, cycleStart, dayAt, dayStarts, type FilteredStop, glideAt, seqAtTime, type Speed, SPEEDS, timeSpan, type TransportKey } from "./transport.ts";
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
  const timeline = (
    <Timeline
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
      position={replay.position}
      clock={props.clock}
      cyclesPerDay={cyclesPerDay}
      seek={replay.seek}
    />
  );
  const day = dayAt(index, replay.position, { cyclesPerDay });
  const label = day ? t(($) => $.replay.dayCycle, { day: day.day, cycle: day.cycleOfDay }) : "";
  const searching = props.searching && (
    <span className="replay-searching" aria-hidden="true">
      {t(($) => $.replay.searching)}
    </span>
  );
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
      {/* Read out only when the cycle changes: the text is the same for every step within one. */}
      <span className="sr-only" role="status">
        {props.searching ? t(($) => $.replay.searching) : label}
      </span>
      {mobile ? (
        <>
          {timeline}
          <div className="replay-row replay-strip">
            {stepButton("stepBack", "◀")}
            {play}
            {stepButton("stepForward", "▶")}
            {searching}
            <Perspective {...props} />
            <ChannelSelect {...props} />
            <MoreMenu {...props} />
          </div>
        </>
      ) : (
        <>
          <div className="replay-row">{timeline}</div>
          <div className="replay-row">
            {stepButton("eventBack", "⇤")}
            {stepButton("stepBack", "◀")}
            {play}
            {stepButton("stepForward", "▶")}
            {stepButton("eventForward", "⇥")}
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
            {searching}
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
  index: ReplayIndex;
  chunks: Replay["chunks"];
  pips: readonly Pip[];
  /** What the pips are, for a screen reader. */
  pipsLabel: string;
  position: number;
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

/**
 * The timeline: game time from the first input to the last, idle stretches included (owner, 2026-12-04). Its own
 * state (the glide, a drag) re-renders only itself. Dragging seeks to the last input at the thumb's time; over a cycle
 * not loaded yet it seeks to the cycle's start (the page dims the stage) and, once that loads, on to the time.
 */
function Timeline({ index, chunks, pips, pipsLabel, position, clock, cyclesPerDay, seek }: TimelineProps) {
  const { t } = useTranslation();
  const chunkLabel = useChunkLabel(index, cyclesPerDay);
  const shown = useGlide(clock);
  const [drag, setDrag] = useState<number | null>(null);
  // A time dragged to whose cycle is still loading: where to go once it comes.
  const [pending, setPending] = useState<number | null>(null);
  const span = timeSpan(index);
  const days = useMemo(() => dayStarts(index, { cyclesPerDay }), [index, cyclesPerDay]);

  useEffect(() => {
    if (pending === null) return;
    const hit = seqAtTime(index, chunks, pending);
    if (!hit.exact) return;
    setPending(null);
    // Unless something else moved the replay to another cycle meanwhile.
    if (chunkOf(index, position) === chunkAtTime(index, pending) && hit.seq !== position) seek(hit.seq);
  }, [pending, chunks, index, position, seek]);

  if (!span) return null;
  const length = span.end - span.start;
  const onChange = (value: number) => {
    setDrag(value);
    const hit = seqAtTime(index, chunks, span.start + value);
    setPending(hit.exact ? null : span.start + value);
    if (hit.seq !== position) seek(hit.seq);
  };
  const value = (drag ?? (pending === null ? shown - span.start : pending - span.start));
  return (
    <Slider.Root
      className="replay-scrubber"
      value={Math.min(length, Math.max(0, value))}
      min={0}
      max={length}
      // Pointer and arrow-key resolution: a thousandth of the game; Shift or Page keys move a twentieth.
      step={Math.max(1, Math.round(length / 1000))}
      largeStep={50}
      onValueChange={onChange}
      onValueCommitted={() => setDrag(null)}
    >
      <Slider.Control className="replay-scrubber-control">
        <Slider.Track className="replay-scrubber-track">
          <Slider.Indicator className="replay-scrubber-fill" />
          {/* A notch where each day begins; the thumb's value text already says the day, so a screen reader skips these. */}
          {days.map((d) => (
            <span key={d.day} className="replay-day-notch" style={{ left: `${(100 * (d.at - span.start)) / length}%` }} aria-hidden="true" />
          ))}
          <Pips index={index} chunks={chunks} pips={pips} label={pipsLabel} chunk={chunkOf(index, position)} start={span.start} length={length} />
          <Slider.Thumb
            className="replay-scrubber-thumb"
            aria-label={t(($) => $.replay.timeline)}
            getAriaValueText={(_, v) => chunkLabel(chunkAtTime(index, span.start + v))}
          >
            {/* While dragging, the day and cycle the thumb is over, where letting go lands. */}
            {drag !== null && (
              // Slid along with the thumb so it never runs off either end: its left edge at the start, its right edge at the end.
              <span className="tooltip replay-scrubber-tip" style={{ transform: `translateX(${(-100 * Math.min(length, Math.max(0, drag))) / Math.max(1, length)}%)` }} aria-hidden="true">
                {chunkLabel(chunkAtTime(index, span.start + drag))}
              </span>
            )}
          </Slider.Thumb>
        </Slider.Track>
      </Slider.Control>
    </Slider.Root>
  );
}

/**
 * The current cycle's marks (#371), the followed seat's steps (#653) or the followed channel's (#655), as pips on the
 * timeline, at their inputs' times and coloured by kind. They are drawn under the thumb and take no pointer, so dragging works through them; a
 * screen reader reads them as a list.
 */
function Pips({ index, chunks, pips: list, label, chunk, start, length }: { index: ReplayIndex; chunks: Replay["chunks"]; pips: readonly Pip[]; label: string; chunk: number; start: number; length: number }) {
  const { t, i18n } = useTranslation();
  const loaded = chunks[chunk];
  const info = index.chunks[chunk];
  if (!list.length || !loaded || !info || length <= 0) return null;
  const time = new Intl.DateTimeFormat(i18n.language, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <ul className="replay-pips" aria-label={label}>
      {list.map((m) => {
        const at = loaded.at[m.step - info.firstInput] ?? info.from;
        return (
          <li key={m.step} className={`replay-pip ${m.kind}`} style={{ left: `${(100 * (at - start)) / length}%` }}>
            <span className="sr-only">{t(($) => $.replay.pip, { kind: t(($) => $.replay.mark[m.kind]), time: time.format(at) })}</span>
          </li>
        );
      })}
    </ul>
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

/** The phone strip's overflow: events, cycles, All-seeing, skip, only this player and speed. */
function MoreMenu({ replay, targets, go, speed, onSpeed, skip, onSkip, only, onOnly, allSeeing, onPerspective }: TransportProps) {
  const { t } = useTranslation();
  const target = perspectiveTarget(replay);
  const item = (key: "eventBack" | "eventForward" | "cycleBack" | "cycleForward") => (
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
            {item("eventBack")}
            {item("eventForward")}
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
