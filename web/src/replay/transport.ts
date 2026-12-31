// The replay page's transport (#370, docs/plans/replay-viewer.md, story 4), as pure functions so it is tested
// without React or a DOM: where step, moment and cycle buttons go, the cycle label, the playback speed, the URL,
// and which keys the page binds. The page (ReplayPage.tsx) and the bar (Transport.tsx) only call these.
//
// Positions are record positions, as in replayState.ts: -1 is the launch state, the last input the end.
//
// Stops depend on marks (shared `stepMarks`), which are only known for loaded chunks. A chunk's first input starts a
// cycle (a full copy), so it is a stop known from the index alone: when the marks ahead aren't loaded yet, the
// buttons go there, which loads that chunk. When the position's own chunk isn't loaded, they wait (null).

import {
  ANNOUNCEMENTS_CHANNEL,
  CHAT_CHANNELS,
  type ChannelId,
  dayOf,
  GRAVEYARD_CHANNEL,
  MUSH_CHANNEL,
  type GameConfig,
  type KeyMoment,
  type KeyMomentKind,
  type FullView,
  HistoryError,
  lineStep,
  type Mark,
  type PlayerId,
  type ReplayIndex,
  type RoomId,
  roomNoticedStep,
  roomPublicStep,
  seatNoticedStep,
  seatSawChannelStep,
  type StepActivity,
  stepActivity,
  stepMarks,
} from "@mush2/shared";
import { chunkOf, lastSeq, type LoadedChunk } from "./replayState.ts";

// ---- Marks ---------------------------------------------------------------------

/** Each loaded chunk's marks, by chunk number. Unloaded chunks are missing. */
export type ChunkMarks = Readonly<Record<number, readonly Mark[]>>;

/** `stepMarks` per chunk, kept as long as the chunk is, and redone only when the chunk before it comes or goes. */
const markCache = new WeakMap<LoadedChunk, { before: Readonly<FullView> | undefined; marks: readonly Mark[] }>();

/**
 * The marks of every loaded chunk. A chunk's first step is compared with the last frame of the chunk before when
 * that one is loaded; without it, the lines its first input added are the ones the server stamped at `info.from` or later.
 */
export function marksOf(chunks: Readonly<Record<number, LoadedChunk>>, index: Pick<ReplayIndex, "chunks">): ChunkMarks {
  const out: Record<number, readonly Mark[]> = {};
  for (const [key, chunk] of Object.entries(chunks)) {
    const n = Number(key);
    const info = index.chunks[n];
    if (!info) continue;
    const before = chunks[n - 1]?.frames.at(-1)?.view;
    const cached = markCache.get(chunk);
    if (cached && cached.before === before) {
      out[n] = cached.marks;
      continue;
    }
    const marks = stepMarks(chunk.frames, info.firstInput, before, info.from);
    markCache.set(chunk, { before, marks });
    out[n] = marks;
  }
  return out;
}

/** Whose limited view (all-seeing off) is on screen: a seat's own, or a room's public one. */
export type LimitedViewer = { seat: PlayerId } | { room: RoomId };

/** `noticedMarksOf` per chunk and viewer; redone when the chunk's marks are (`marksOf`). */
const noticedCache = new WeakMap<readonly Mark[], Map<string, readonly Mark[]>>();

/**
 * The marks to stop on in a limited view: those of `marks` (from `marksOf`) that `viewer` could notice (shared
 * `seatNoticedStep` and `roomNoticedStep`), so playback never stops where nothing changes on screen. A frame this
 * build can't read is left out.
 */
export function noticedMarksOf(
  marks: ChunkMarks,
  chunks: Readonly<Record<number, LoadedChunk>>,
  index: Pick<ReplayIndex, "chunks">,
  viewer: LimitedViewer,
): ChunkMarks {
  const out: Record<number, readonly Mark[]> = {};
  const viewerKey = "seat" in viewer ? `seat|${viewer.seat}` : `room|${viewer.room}`;
  for (const [key, chunkMarks] of Object.entries(marks)) {
    const n = Number(key);
    const chunk = chunks[n];
    const info = index.chunks[n];
    if (!chunk || !info) continue;
    let byViewer = noticedCache.get(chunkMarks);
    if (!byViewer) noticedCache.set(chunkMarks, (byViewer = new Map()));
    let noticed = byViewer.get(viewerKey);
    if (!noticed) {
      const before = chunks[n - 1]?.frames.at(-1)?.view;
      noticed = chunkMarks.filter((mark) => {
        const i = mark.step - info.firstInput;
        const frame = chunk.frames[i]!;
        const prev = chunk.frames[i - 1]?.view ?? before;
        try {
          if ("seat" in viewer) return seatNoticedStep(frame, prev, viewer.seat, info.from);
          return roomNoticedStep(frame, prev, viewer.room, info.from);
        } catch (e) {
          if (!(e instanceof HistoryError)) throw e;
          return false;
        }
      });
      byViewer.set(viewerKey, noticed);
    }
    out[n] = noticed;
  }
  return out;
}

/** Each loaded chunk's per-step activity, by chunk number. Unloaded chunks are missing. */
export type ChunkActivity = Readonly<Record<number, readonly StepActivity[]>>;

/** `stepActivity` per chunk, kept as long as the chunk is, and redone only when the chunk before it comes or goes. */
const activityCache = new WeakMap<LoadedChunk, { before: Readonly<FullView> | undefined; activity: readonly StepActivity[] }>();

/**
 * The per-step activity of every loaded chunk, cached per chunk like `marksOf`. A chunk's first step is compared with
 * the last frame of the chunk before when that one is loaded; without it, `info.from` tells what the first step added.
 */
export function activityOf(chunks: Readonly<Record<number, LoadedChunk>>, index: Pick<ReplayIndex, "chunks">): ChunkActivity {
  const out: Record<number, readonly StepActivity[]> = {};
  for (const [key, chunk] of Object.entries(chunks)) {
    const n = Number(key);
    const info = index.chunks[n];
    if (!info) continue;
    const before = chunks[n - 1]?.frames.at(-1)?.view;
    const cached = activityCache.get(chunk);
    if (cached && cached.before === before) {
      out[n] = cached.activity;
      continue;
    }
    const activity = stepActivity(chunk.frames, info.firstInput, before, info.from);
    activityCache.set(chunk, { before, activity });
    out[n] = activity;
  }
  return out;
}

/**
 * `now` added to the activity kept so far (#653): a chunk's activity outlives the chunk, so following a seat doesn't
 * fetch the chunks it already searched again. It is small (a few ids per step). The same object when nothing is new.
 */
export function keepActivity(kept: ChunkActivity, now: ChunkActivity): ChunkActivity {
  for (const [n, a] of Object.entries(now)) if (kept[Number(n)] !== a) return { ...kept, ...now };
  return kept;
}

/** Per chunk, the steps a seat could read a followed channel's new message in (#655, seat view). */
export type ChunkSeen = Readonly<Record<number, readonly number[]>>;

/** `seatSawChannel` per chunk, for one seat and channel; redone like `activityOf` when the chunk before comes or goes. */
const seenCache = new WeakMap<LoadedChunk, Map<string, { before: Readonly<FullView> | undefined; steps: readonly number[] }>>();

/**
 * Follow a channel in a seat's own view (#655): for every loaded chunk, the steps where `seat` could read and hear a
 * message added to `channel` (shared `seatSawChannelStep`). Only steps that added to the channel are normalized. A
 * frame this build can't read counts as unseen. Cached per chunk, seat and channel.
 */
export function seenOf(chunks: Readonly<Record<number, LoadedChunk>>, index: Pick<ReplayIndex, "chunks">, seat: PlayerId, channel: ChannelId): ChunkSeen {
  const out: Record<number, readonly number[]> = {};
  const key = `${seat}|${channel}`;
  for (const [k, chunk] of Object.entries(chunks)) {
    const n = Number(k);
    const info = index.chunks[n];
    if (!info) continue;
    const before = chunks[n - 1]?.frames.at(-1)?.view;
    let byKey = seenCache.get(chunk);
    if (!byKey) seenCache.set(chunk, (byKey = new Map()));
    const cached = byKey.get(key);
    if (cached && cached.before === before) {
      out[n] = cached.steps;
      continue;
    }
    const steps: number[] = [];
    chunk.frames.forEach((frame, i) => {
      try {
        if (seatSawChannelStep(frame, chunk.frames[i - 1]?.view ?? before, seat, channel, info.from)) steps.push(info.firstInput + i);
      } catch (e) {
        if (!(e instanceof HistoryError)) throw e;
      }
    });
    byKey.set(key, { before, steps });
    out[n] = steps;
  }
  return out;
}

/** `now` added to the seen steps kept so far, like `keepActivity`; the same object when nothing is new. */
export function keepSeen(kept: ChunkSeen, now: ChunkSeen): ChunkSeen {
  for (const [n, a] of Object.entries(now)) if (kept[Number(n)] !== a) return { ...kept, ...now };
  return kept;
}

/** `roomPublicStep` per chunk, for one room; redone like `activityOf` when the chunk before comes or goes. */
const roomPublicCache = new WeakMap<LoadedChunk, Map<RoomId, { before: Readonly<FullView> | undefined; steps: readonly number[] }>>();

/**
 * Follow a room in room-public mode (#654): for every loaded chunk, the steps publicly visible in `room` (shared
 * `roomPublicStep`). Skips frames where `activity` says `room` wasn't touched. A frame this build can't read counts as
 * unseen. Cached per chunk and room.
 */
export function roomPublicOf(
  chunks: Readonly<Record<number, LoadedChunk>>,
  index: Pick<ReplayIndex, "chunks">,
  room: RoomId,
  activity?: ChunkActivity,
): ChunkSeen {
  const out: Record<number, readonly number[]> = {};
  for (const [k, chunk] of Object.entries(chunks)) {
    const n = Number(k);
    const info = index.chunks[n];
    if (!info) continue;
    const before = chunks[n - 1]?.frames.at(-1)?.view;
    let byRoom = roomPublicCache.get(chunk);
    if (!byRoom) roomPublicCache.set(chunk, (byRoom = new Map()));
    const cached = byRoom.get(room);
    if (cached && cached.before === before) {
      out[n] = cached.steps;
      continue;
    }
    const act = activity?.[n];
    const steps: number[] = [];
    chunk.frames.forEach((frame, i) => {
      if (act && act[i] && !act[i]!.rooms.includes(room)) return;
      try {
        if (roomPublicStep(frame, chunk.frames[i - 1]?.view ?? before, room, info.from)) steps.push(info.firstInput + i);
      } catch (e) {
        if (!(e instanceof HistoryError)) throw e;
      }
    });
    byRoom.set(room, { before, steps });
    out[n] = steps;
  }
  return out;
}

// ---- Stops ---------------------------------------------------------------------

type Index = Pick<ReplayIndex, "chunks">;

/** Where chunk `n` starts: its first input, or the launch state (-1) for chunk 0. */
export function cycleStart(index: Index, n: number): number {
  return n === 0 ? -1 : index.chunks[n]!.firstInput;
}

/**
 * The next stop after `pos`: the next mark of its chunk, else the next chunk's start. Null at the end, or when `pos`'s
 * chunk isn't loaded yet (the button waits).
 * Past the last mark of the game, the end is the last stop.
 */
export function nextStop(index: Index, marks: ChunkMarks, pos: number): number | null {
  const last = lastSeq(index);
  if (pos >= last) return null;
  const n = chunkOf(index, pos);
  const own = marks[n];
  if (!own) return null;
  const found = own.find((m) => m.step > pos);
  if (found) return found.step;
  return n + 1 < index.chunks.length ? index.chunks[n + 1]!.firstInput : last;
}

/**
 * The stop before `pos`, the same backward: when the chunk behind isn't loaded, its start. The launch state (-1) is
 * the first stop. Null at the launch state, or when `pos`'s chunk isn't loaded.
 */
export function prevStop(index: Index, marks: ChunkMarks, pos: number): number | null {
  if (pos <= -1) return null;
  const n = chunkOf(index, pos);
  if (!marks[n]) return null;
  for (let c = n; c >= 0; c--) {
    const own = marks[c];
    if (!own) return cycleStart(index, c);
    for (let i = own.length - 1; i >= 0; i--) if (own[i]!.step < pos) return own[i]!.step;
  }
  return -1;
}

/**
 * Which steps the step controls, play and the pips use instead of the marks: only a seat's own steps (#653,
 * #651's `StepActivity.seats`), only steps touching a room (#654, `StepActivity.rooms`, or `publicSteps` in
 * room-public mode), or only steps that add a message to a channel (#655, `StepActivity.channels`). In a seat's own
 * view a channel filter carries `seen`, the steps that seat could read the message in (`seenOf`); a chunk without it
 * isn't known yet.
 */
export type StopFilter =
  | { seat: PlayerId }
  | { room: RoomId; publicSteps?: ChunkSeen }
  | { channel: ChannelId; seen?: ChunkSeen; unreachable?: boolean };

/** A filtered stop: a position, `{ load }` when the chunk to search next isn't known yet (fetch it, ask again), or null. */
export type FilteredStop = number | { load: number } | null;

/** Chunk `c`'s activity as far as `filter` needs it: undefined while not known. */
function known(filter: StopFilter, activity: ChunkActivity, c: number): readonly StepActivity[] | undefined {
  if ("channel" in filter && filter.unreachable) return [];
  if ("channel" in filter && filter.seen && !filter.seen[c]) return undefined;
  if ("room" in filter && filter.publicSteps && !filter.publicSteps[c]) return undefined;
  return activity[c];
}

function inFilter(filter: StopFilter, a: StepActivity, c: number): boolean {
  if ("seat" in filter) return a.seats.includes(filter.seat);
  if ("room" in filter) {
    if (filter.publicSteps) return filter.publicSteps[c]?.includes(a.step) ?? false;
    return a.rooms.includes(filter.room);
  }
  if (filter.unreachable) return false;
  if (filter.seen) return filter.seen[c]?.includes(a.step) ?? false;
  return a.channels.includes(filter.channel);
}

/**
 * The next step after `pos` that passes `filter`, searching chunk by chunk: at the first chunk whose activity isn't
 * known, `{ load }` instead of stopping at its start. After the last such step, the end of the game. Null at the end.
 */
export function nextFiltered(index: Index, activity: ChunkActivity, pos: number, filter: StopFilter): FilteredStop {
  const last = lastSeq(index);
  if (pos >= last) return null;
  for (let c = chunkOf(index, pos); c < index.chunks.length; c++) {
    const own = known(filter, activity, c);
    if (!own) return { load: c };
    const found = own.find((a) => a.step > pos && inFilter(filter, a, c));
    if (found) return found.step;
  }
  return last;
}

/** The step before `pos` that passes `filter`, the same backward; before the first one, the launch state (-1). */
export function prevFiltered(index: Index, activity: ChunkActivity, pos: number, filter: StopFilter): FilteredStop {
  if (pos <= -1) return null;
  for (let c = chunkOf(index, pos); c >= 0; c--) {
    const own = known(filter, activity, c);
    if (!own) return { load: c };
    for (let i = own.length - 1; i >= 0; i--) if (own[i]!.step < pos && inFilter(filter, own[i]!, c)) return own[i]!.step;
  }
  return -1;
}

/** Chunk `n`'s steps that pass `filter`, for the timeline's pips; empty while its activity isn't known. */
export function filteredSteps(activity: ChunkActivity, n: number, filter: StopFilter): number[] {
  return (known(filter, activity, n) ?? []).filter((a) => inFilter(filter, a, n)).map((a) => a.step);
}

/** PageDown: the next cycle's start, or null in the last one. */
export function nextCycle(index: Index, pos: number): number | null {
  const n = chunkOf(index, pos) + 1;
  return n < index.chunks.length ? cycleStart(index, n) : null;
}

/** PageUp: this cycle's start, or the one before when already there; null at the launch state. */
export function prevCycle(index: Index, pos: number): number | null {
  const n = chunkOf(index, pos);
  const own = cycleStart(index, n);
  if (pos > own) return own;
  return n > 0 ? cycleStart(index, n - 1) : null;
}

// ---- Key moments (#913) ------------------------------------------------------------
//
// The game's key moments come with the index, so the timeline marks the whole game, and the moment buttons work, before
// any cycle loads. An index without the list (an older replay) has none: no notches, and the buttons are disabled.

/** The groups of moments, each with its own shape on the timeline. */
export type MomentGroup = "crew" | "travel" | "danger" | "achievement" | "power";

export const MOMENT_GROUPS: Readonly<Record<KeyMomentKind, MomentGroup>> = {
  mushChosen: "crew",
  died: "crew",
  converted: "crew",
  cured: "crew",
  traveled: "travel",
  orbited: "travel",
  leftOrbit: "travel",
  launched: "travel",
  expeditionLost: "travel",
  hunterWave: "danger",
  piratesBoarded: "danger",
  asteroidImpact: "danger",
  shieldBreach: "danger",
  oxygenOut: "danger",
  pilgredDone: "achievement",
  projectDone: "achievement",
  researchDone: "achievement",
  solLinked: "achievement",
  titlePassed: "power",
  neronInhibited: "power",
  neronUninhibited: "power",
};

/** One step with key moments: everything that happened in it. */
export interface MomentStop {
  step: number;
  /** Its time on the timeline (server ms). */
  at: number;
  moments: readonly KeyMoment[];
}

/** Whose moments to show: every one with All-seeing, else those the followed seat knew of then, or for a room the public ones. */
export interface MomentViewer {
  allSeeing: boolean;
  seat: PlayerId | null;
  room: RoomId | null;
}

/** The steps with a moment `viewer` is shown, in order. Those before `start` (nobody aboard yet) are put at it, the first step that can be shown. */
export function momentStops(index: Pick<ReplayIndex, "chunks" | "moments">, { allSeeing, seat, room }: MomentViewer, start: number): MomentStop[] {
  const span = timeSpan(index);
  const stops: { step: number; at: number; moments: KeyMoment[] }[] = [];
  for (const m of index.moments ?? []) {
    if (m.input === undefined || m.at === undefined) continue;
    if (!allSeeing && !(room !== null ? m.public : seat !== null && m.knownBy.includes(seat))) continue;
    const step = Math.max(start, m.input);
    const last = stops.at(-1);
    if (last && last.step === step) last.moments.push(m);
    else stops.push({ step, at: span ? Math.min(span.end, Math.max(span.start, m.at)) : m.at, moments: [m] });
  }
  return stops;
}

/** The step of the next moment after `pos`, or null after the last one. */
export const nextMoment = (stops: readonly MomentStop[], pos: number): number | null => stops.find((s) => s.step > pos)?.step ?? null;

/** The step of the moment before `pos`, or null before the first one. */
export const prevMoment = (stops: readonly MomentStop[], pos: number): number | null => stops.filter((s) => s.step < pos).at(-1)?.step ?? null;

/** The least room between two notches, in CSS px: a finger's target (WCAG 2.5.8's 24px). */
export const NOTCH_WIDTH = 24;

/** One notch on the timeline: a step with moments, or several steps too close together to select apart. */
export interface Notch {
  at: number;
  stops: readonly MomentStop[];
}

/**
 * The notches in the range, on a timeline `width` px wide. Which stops share one depends on the zoom and not on where
 * the range is, so panning doesn't regroup them, except at the left edge: a notch sits at its first stop in the range,
 * so one whose first stops are out of it can come too close to the next, and then takes that one in.
 */
export function notches(stops: readonly MomentStop[], win: Span, width: number): Notch[] {
  const scale = width / (win.end - win.start);
  const groups: MomentStop[][] = [];
  for (const stop of stops) {
    const group = groups.at(-1);
    if (group && width > 0 && (stop.at - group[0]!.at) * scale < NOTCH_WIDTH) group.push(stop);
    else groups.push([stop]);
  }
  const drawn = groups.flatMap((group) => {
    const first = group.find((s) => inWindow(win, s.at));
    return first ? [{ at: first.at, stops: group }] : [];
  });
  // Only the first drawn can be partly out on the left, and the third is always far enough from the second.
  const [first, second, ...rest] = drawn;
  if (!first || !second || width <= 0 || (second.at - first.at) * scale >= NOTCH_WIDTH) return drawn;
  return [{ at: first.at, stops: [...first.stops, ...second.stops] }, ...rest];
}

/** Where selecting a notch goes: its first step, or from one of its steps to the next, so pressing it again goes through them all. */
export function notchStep({ stops }: Notch, pos: number): number {
  const here = stops.findIndex((s) => s.step === pos);
  return stops[(here + 1) % stops.length]!.step;
}

/** The group a notch is drawn as: `mixed` when its moments are of several. */
export function notchGroup({ stops }: Notch): MomentGroup | "mixed" {
  const groups = new Set(stops.flatMap((s) => s.moments.map((m) => MOMENT_GROUPS[m.kind])));
  return groups.size === 1 ? [...groups][0]! : "mixed";
}

/**
 * The current cycle's marks to draw as pips beside the notches. A mark whose moment has a notch isn't drawn again
 * (a fire, a message or a new cycle in the same step still is), and a death or conversion the viewer isn't shown is
 * drawn as a plain step. A replay without the list keeps every mark as it is.
 */
export function pipsBeside(marks: readonly Mark[], index: Pick<ReplayIndex, "moments">, stops: readonly MomentStop[]): Mark[] {
  if (!index.moments) return [...marks];
  const notched = new Set(stops.map((s) => s.step));
  return marks.flatMap((m) => {
    const told = m.kind === "death" || m.kind === "conversion";
    if (notched.has(m.step)) return told || m.kind === "other" ? [] : [m];
    return [told ? { ...m, kind: "other" as const } : m];
  });
}

// ---- Timeline --------------------------------------------------------------------
//
// The scrubber's axis is game time (server ms) from the first input to the last, idle stretches included (owner,
// 2026-12-04), read from the index's `from`/`to` alone. Playback still jumps stop to stop (`playInterval`); the thumb
// glides between the two stops' times, so it crosses an idle stretch in the capped wait.

/** The game's span on the timeline, or null when it has no length (one input, or none). */
export function timeSpan(index: Index): { start: number; end: number } | null {
  const first = index.chunks[0];
  const last = index.chunks.at(-1);
  if (!first || !last || last.to <= first.from) return null;
  return { start: first.from, end: last.to };
}

/** Where each day begins on the timeline (the first at its start): the times of the chunks that are a day's first cycle. */
export function dayStarts(index: Index, config: Pick<GameConfig, "cyclesPerDay">): { day: number; at: number }[] {
  const span = timeSpan(index);
  if (!span) return [];
  return index.chunks.flatMap((c, n) => {
    const d = dayOf({ cycle: c.cycle, config });
    return n === 0 || (d.cycleOfDay === 1 && c.from > span.start && c.from < span.end) ? [{ day: d.day, at: c.from }] : [];
  });
}

/** The chunk on screen at game time `t`: the last one that began at or before it (chunk 0 before the game began). */
export function chunkAtTime(index: Index, t: number): number {
  const { chunks } = index;
  let lo = 0;
  let hi = chunks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (chunks[mid]!.from <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The position on screen at game time `t`: the last input at or before it (the launch state at or before the start).
 * Needs `t`'s chunk loaded for its inputs' times; without it, the chunk's start, `exact: false`, to seek there and
 * load it before asking again.
 */
export function seqAtTime(index: Index, chunks: Readonly<Record<number, Pick<LoadedChunk, "at">>>, t: number): { seq: number; exact: boolean } {
  const span = timeSpan(index);
  if (!span || t <= span.start) return { seq: -1, exact: true };
  const n = chunkAtTime(index, t);
  const loaded = chunks[n];
  if (!loaded) return { seq: cycleStart(index, n), exact: false };
  const { at } = loaded;
  let lo = -1;
  let hi = at.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (at[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  return { seq: lo < 0 ? cycleStart(index, n) : index.chunks[n]!.firstInput + lo, exact: true };
}

/** The thumb's time `elapsed` ms into a glide from `from` to `to` lasting `ms`: linear, held at `to` once it's over. */
export function glideAt(from: number, to: number, ms: number, elapsed: number): number {
  if (ms <= 0) return to;
  return from + (to - from) * Math.min(1, Math.max(0, elapsed / ms));
}

// ---- The timeline's visible range (#804) -------------------------------------------

/** A range of game time: the whole game (`timeSpan`), or the part of it the timeline shows. */
export interface Span {
  start: number;
  end: number;
}

/** The closest zoom: about a minute of game time across the timeline. */
export const MIN_WINDOW_MS = 60_000;

/** The shortest range the timeline shows of a game: a minute, or all of a shorter game. */
export const minWindow = (span: Span): number => Math.min(MIN_WINDOW_MS, span.end - span.start);

/** A range of `length` from `start`, moved to lie within `span`, in whole ms. */
function windowAt(span: Span, start: number, length: number): Span {
  const from = Math.round(Math.min(Math.max(start, span.start), span.end - length));
  return { start: from, end: Math.min(span.end, from + Math.round(length)) };
}

/**
 * Zoom: the range `factor` times as long, with the time at fraction `from` of the old one at fraction `to` of the new
 * (the same place for a wheel or a button; a pinch's middle also moves). Held within the game and the closest zoom.
 */
export function zoomWindow(win: Span, span: Span, factor: number, from: number, to = from): Span {
  const length = win.end - win.start;
  const next = Math.min(span.end - span.start, Math.max(minWindow(span), length * factor));
  return windowAt(span, win.start + from * length - to * next, next);
}

/** The range moved by `ms`, stopping at the game's ends. */
export function panWindow(win: Span, span: Span, ms: number): Span {
  return windowAt(span, win.start + ms, win.end - win.start);
}

export const inWindow = (win: Span, t: number): boolean => t >= win.start && t <= win.end;

/** The range moved to have `t` in its middle, as far as the game's ends allow. */
export function centerWindow(win: Span, span: Span, t: number): Span {
  const length = win.end - win.start;
  return windowAt(span, t - length / 2, length);
}

/** The range that shows `t`: the same one when it already does. */
export function followWindow(win: Span, span: Span, t: number): Span {
  return inWindow(win, t) ? win : centerWindow(win, span, t);
}

/** How near an end (a share of the range) a drag starts panning. */
const EDGE_ZONE = 0.05;

/** How hard a drag at fraction `at` of the range pulls it along: 0 away from the ends, up to -1 at the start and 1 at the end. */
export function edgePull(at: number): number {
  if (at < EDGE_ZONE) return Math.max(-1, at / EDGE_ZONE - 1);
  if (at > 1 - EDGE_ZONE) return Math.min(1, (at - 1) / EDGE_ZONE + 1);
  return 0;
}

/**
 * The day labels that fit, and each one's left edge in px, on a timeline `width` px wide with labels up to `label` px
 * wide. A label starts at its notch, or is pushed in from the end. Which ones are left out depends on the zoom and not
 * on where the range is, so panning doesn't make them flicker, except for one pushed into its neighbour at the end.
 */
export function fitLabels(days: readonly { day: number; at: number }[], win: Span, width: number, label: number, gap: number): { day: number; left: number }[] {
  if (width < label || label <= 0) return [];
  const scale = width / (win.end - win.start);
  const fit: { day: number; left: number }[] = [];
  let kept = Number.NEGATIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  for (const { day, at } of days) {
    if ((at - kept) * scale < label + gap) continue;
    kept = at;
    if (!inWindow(win, at)) continue;
    const left = Math.min(width - label, (at - win.start) * scale);
    if (left < right + gap) continue;
    fit.push({ day, left });
    right = left + label;
  }
  return fit;
}

/** The least room between two cycles' notches, in px: closer together, none are drawn. */
const CYCLE_NOTCH_GAP = 24;

/** The times to mark as cycles' starts in the range (a day's first has its own notch): none until zoomed in enough to tell them apart. */
export function cycleNotches(index: Index, days: readonly { at: number }[], win: Span, width: number): number[] {
  const span = timeSpan(index);
  if (!span) return [];
  const apart = ((span.end - span.start) / index.chunks.length) * (width / (win.end - win.start));
  if (apart < CYCLE_NOTCH_GAP) return [];
  const taken = new Set(days.map((d) => d.at));
  return index.chunks.map((c) => c.from).filter((at) => inWindow(win, at) && !taken.has(at));
}

// ---- Labels ----------------------------------------------------------------------

/**
 * "Day 2 · cycle 3" for `pos`: the cycle from the index (so it follows the thumb while dragging) and the days from
 * the game's config (fixed for a game: read it from any frame shown).
 */
export function dayAt(index: Index, pos: number, config: Pick<GameConfig, "cyclesPerDay">): { day: number; cycleOfDay: number } | null {
  const cycle = index.chunks[chunkOf(index, pos)]?.cycle;
  return cycle === undefined ? null : dayOf({ cycle, config: config as GameConfig });
}

// ---- Playback -------------------------------------------------------------------

export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];

/** The longest wait between two playback stops at 1×: a gap in the game longer than this (nobody acting) is cut to it. */
export const MAX_STOP_GAP_MS = 2000;

/**
 * Milliseconds between playback stops: the real time between them in the game (`gapMs`, server ms), divided by the
 * speed, so an action's bar and its log line take their real time at 1× (owner, 2026-12-04). Each wait is capped at
 * `MAX_STOP_GAP_MS`, so idle stretches don't stall the replay. An unknown gap (the next stop's chunk not loaded) waits
 * the cap.
 */
export function playInterval(speed: Speed, gapMs: number | null): number {
  const gap = gapMs === null ? MAX_STOP_GAP_MS : Math.min(Math.max(0, gapMs), MAX_STOP_GAP_MS);
  return gap / speed;
}

// ---- URL ------------------------------------------------------------------------

/** What `?input=<seq>&cycle=<n>&seat=<seat>&room=<room>&reveal=1&only=1&channel=<id>&end=0` asks for. Junk values are dropped. */
export interface ReplayParams {
  /** The position; missing opens at the launch state. */
  input?: number;
  /** The game cycle to open at the start of, when there is no `input` (a staff report's link, #961). Read on opening only: the page's own URLs carry `input`. */
  cycle?: number;
  /** The seat followed; missing is the index's first seat (unless `room` is set). */
  seat: string | null;
  /** The room followed (#654), or null when following a seat. Takes precedence over `seat` if both are present. */
  room: RoomId | null;
  /** All-seeing: `reveal=1`, or neither seat nor room (the page's default). A seat or room without `reveal` is its own/public view. */
  allSeeing: boolean;
  /** "Only this player" (#653) or "Only this room" (#654): `only=1`. */
  only: boolean;
  /** The channel followed (#655), or null. One filter at a time: with `only` on, none. */
  channel: ChannelId | null;
  /** `end=0`: opens with the end screen closed, if the step is the game's last (#912). Read on opening only: the page's own URLs never carry it. */
  endClosed?: true;
}

const SEAT = /^[A-Za-z0-9_-]{1,32}$/;
const ROOM = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * A channel that can be followed (#655): any but a room's. Room chat is left to following a room (#654), as the
 * iTrackie shows only the room the camera is in (owner, 2026-12-11).
 */
export function followableChannel(id: string): id is ChannelId {
  return (
    (CHAT_CHANNELS as readonly string[]).includes(id) ||
    id === ANNOUNCEMENTS_CHANNEL ||
    id === MUSH_CHANNEL ||
    id === GRAVEYARD_CHANNEL ||
    /^(pc|th|sp)-\d{1,9}$/.test(id)
  );
}

/** Whether a followable channel is publicly readable in room-public mode (#654): ship, announcements, threads, shared planets. */
export function publicFollowableChannel(id: ChannelId): boolean {
  return (CHAT_CHANNELS as readonly string[]).includes(id) || id === ANNOUNCEMENTS_CHANNEL || /^(th|sp)-\d{1,9}$/.test(id);
}

export function parseReplayParams(search: string | URLSearchParams): ReplayParams {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const rawInput = params.get("input");
  const input = rawInput !== null && /^-?\d{1,9}$/.test(rawInput) ? Number(rawInput) : undefined;
  const rawCycle = params.get("cycle");
  const cycle = input === undefined && rawCycle !== null && /^\d{1,6}$/.test(rawCycle) ? Number(rawCycle) : undefined;
  const rawRoom = params.get("room");
  const room = rawRoom !== null && ROOM.test(rawRoom) ? rawRoom : null;
  const rawSeat = params.get("seat");
  const seat = room === null && rawSeat !== null && SEAT.test(rawSeat) ? rawSeat : null;
  const allSeeing = params.get("reveal") === "1" || (seat === null && room === null);
  const only = params.get("only") === "1";
  const rawChannel = params.get("channel");
  const channel = !only && rawChannel !== null && followableChannel(rawChannel) ? rawChannel : null;
  const endClosed = params.get("end") === "0";
  return {
    ...(input !== undefined && input >= -1 && { input }),
    ...(cycle !== undefined && { cycle }),
    seat,
    room,
    allSeeing,
    only,
    channel,
    ...(endClosed && { endClosed }),
  };
}

/** The URL for a moment: `room` or `seat`, `reveal` only when all-seeing, `only` only when on, `channel` only when following one. */
export function replayParams({
  input,
  seat,
  room,
  allSeeing,
  only = false,
  channel = null,
}: {
  input: number;
  seat?: string | null;
  room?: RoomId | null;
  allSeeing: boolean;
  only?: boolean;
  channel?: ChannelId | null;
}): URLSearchParams {
  const params = new URLSearchParams({ input: String(input) });
  if (room) params.set("room", room);
  else if (seat) params.set("seat", seat);
  if (allSeeing) params.set("reveal", "1");
  if (only) params.set("only", "1");
  else if (channel !== null) params.set("channel", channel);
  return params;
}

// ---- Keyboard ---------------------------------------------------------------------

export type TransportKey = "stepBack" | "stepForward" | "momentBack" | "momentForward" | "cycleBack" | "cycleForward" | "playPause";

/** The page's bindings: ←/→ step, Shift+←/→ moment, PageUp/PageDown cycle, Space play/pause. Other modifiers: none. */
export function transportKey(e: { key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): TransportKey | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  switch (e.key) {
    case "ArrowLeft":
      return e.shiftKey ? "momentBack" : "stepBack";
    case "ArrowRight":
      return e.shiftKey ? "momentForward" : "stepForward";
    case "PageUp":
      return e.shiftKey ? null : "cycleBack";
    case "PageDown":
      return e.shiftKey ? null : "cycleForward";
    case " ":
      return e.shiftKey ? null : "playPause";
    default:
      return null;
  }
}

/** Where keys belong to the control itself: typing, a slider's arrows, tabs, a scroll area. */
const OWNS_KEYS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="tablist"], .scroll-viewport';

/** Whether the page should leave `key` to the focused element: true inside a control that uses it, and Space on a button. */
export function ownsKey(target: Pick<Element, "closest"> | null, key: string): boolean {
  if (!target || typeof target.closest !== "function") return false;
  if (target.closest(OWNS_KEYS)) return true;
  return key === " " && target.closest('button, [role="button"], a[href], summary') !== null;
}

// ---- Click to jump ---------------------------------------------------------------

/**
 * Where a log line or message (`kind`, `id`) was written (#371), for click-to-jump: `{ seq }`, the step whose frame
 * first holds it (shared `lineStep`); or `{ load }`, a chunk to load first, when the loaded chunks can't tell. Lines
 * on screen are older than the step, so an unknown one is in an earlier chunk: the one its server time `at` falls in,
 * else the one before the first loaded (or before the chunk whose first frame already holds it). A chunk whose very first frame holds it only settles it once the chunk before
 * is loaded (or it is chunk 0): the line may be older. Null when there is nowhere earlier to look.
 */
export function lineSeq(
  index: Index,
  chunks: Readonly<Record<number, Pick<LoadedChunk, "frames">>>,
  kind: "log" | "chat",
  id: number,
  at?: number,
): { seq: number } | { load: number } | null {
  const loaded = Object.keys(chunks)
    .map(Number)
    .sort((a, b) => a - b);
  for (const n of loaded) {
    const info = index.chunks[n];
    if (!info) continue;
    const seq = lineStep(chunks[n]!.frames, kind, id, info.firstInput);
    if (seq === null) continue;
    if (seq > info.firstInput || n === 0 || chunks[n - 1]) return { seq };
    // Every older line is in this first frame too: go straight to the chunk its time falls in, not back one by one.
    return { load: at === undefined ? n - 1 : Math.min(chunkAtTime(index, at), n - 1) };
  }
  const first = loaded[0] ?? index.chunks.length;
  const guess = at === undefined ? first - 1 : Math.min(chunkAtTime(index, at), first - 1);
  return guess >= 0 ? { load: guess } : null;
}
