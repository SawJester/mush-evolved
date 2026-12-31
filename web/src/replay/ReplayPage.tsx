// The replay page, /replay/:id (#370, docs/plans/replay-viewer.md, story 4): a finished game in GameView, read-only,
// with the transport. `useReplay` loads it; transport.ts decides where each control goes; this holds the playback
// state (playing, speed, the seat followed), the timer and the keyboard, and keeps the URL on the moment shown.
//
// - The clock is frozen at the step's time, so countdowns and action bars stand still and jump with each step.
// - The cycle countdown shows only for a game whose cycles ran on a clock (`index.realTime`), counting to when the
//   next cycle actually began.
// - Walks play on a single step forward; any other move (back, a jump, a seat switch) snaps everyone into place.
// - Stops are the steps that wrote a line or a message, or started a cycle; with all-seeing off, only
//   those the followed seat or room could notice (`noticedMarksOf`).
// - "Only this player's actions" (#653): the step controls, play and the pips use only the followed seat's own steps, the
//   same in either mode (a seat always saw its own actions). A stop in a cycle not loaded yet is searched for: the
//   page keeps fetching cycles (`lookAhead`) while the position stays put, then jumps. A step where that seat posted
//   opens the channel in the iTrackie.
// - Following a channel (#655): the same, through only the steps that add a message to it; in a seat's own view only
//   those whose message that seat could read and hear (`seenOf`). The channel is opened in the iTrackie at each step.
//   One filter at a time: picking a channel turns "only this player" off, and the other way round.
// - The HUD's replay additions (#371, `replayHud`): all-seeing's hidden side when following in that mode, and on every
//   log line and message a button that jumps to the step that wrote it (loading older cycles first when needed).

import { type ChannelId, type PlayerId, type PlayerView, type ReplayIndex, type ReportTargetBy, roomChannel, type RoomId } from "@mush2/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { leaveBackEntry } from "../hud/backButton.ts";
import { api, useMe } from "../account/api.ts";
import { ChatPagesProvider } from "../chatPages.tsx";
import { ChatSearchProvider } from "../chatSearchClient.tsx";
import { GameView } from "../GameView.tsx";
import { ReportProvider } from "../hud/ReportDialog.tsx";
import type { ReplayHud } from "../hud/replayHud.tsx";
import { useChannelLabel } from "../hud/useAnnouncements.ts";
import { characterLookup } from "../hud/channelLabel.ts";
import { useMobile } from "../useMobile.ts";
import { ReplayNotice } from "./ReplayNotice.tsx";
import { chunkOf, lastSeq, type Step, stepAt } from "./replayState.ts";
import { type ChannelOption, type PerspectiveTarget, type Pip, type ReplayClock, Transport, type TransportProps } from "./Transport.tsx";
import {
  activityOf,
  type ChunkActivity,
  type ChunkSeen,
  cycleStart,
  type FilteredStop,
  filteredSteps,
  followableChannel,
  keepActivity,
  keepSeen,
  lineSeq,
  marksOf,
  momentStops,
  nextCycle,
  nextFiltered,
  nextMoment,
  nextStop,
  noticedMarksOf,
  ownsKey,
  parseReplayParams,
  pipsBeside,
  playInterval,
  prevCycle,
  prevFiltered,
  prevMoment,
  prevStop,
  publicFollowableChannel,
  replayParams,
  roomPublicOf,
  seenOf,
  type Speed,
  type StopFilter,
  type TransportKey,
  transportKey,
} from "./transport.ts";
import { useReplay } from "./useReplay.ts";
import { useReplayChat } from "./useReplayChat.ts";
import "./replay.css";

/** Names for the channel picker before any view is shown. */
const NO_NAMES: Pick<PlayerView, "threads" | "privateChannels" | "sharedPlanets" | "players"> = { threads: [], privateChannels: [], sharedPlanets: [], players: [] };

/** Whether moving from `from` to `to` should snap walkers instead of animating: anything but one step forward. */
function snaps(
  from: { seq: number; seat: PlayerId | null; room: RoomId | null } | null,
  to: Step | null,
  seat: PlayerId | null,
  room: RoomId | null,
): boolean {
  return !(from && to && to.seq === from.seq + 1 && seat === from.seat && room === from.room);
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
  const [room, setRoom] = useState<RoomId | null>(initial.room);
  const [allSeeing, setAllSeeing] = useState(initial.allSeeing);
  const replay = useReplay(id, { ...(initial.input !== undefined && { start: initial.input }), ...(initial.cycle !== undefined && { startCycle: initial.cycle }), seat, room, allSeeing });
  const { index, position, start, step, stale, followed, followedRoom, seek, lookAhead, status } = replay;
  const replayChat = useReplayChat(id, replay.full, followed, allSeeing, followedRoom);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [only, setOnlyState] = useState(initial.only);
  const [channel, setChannelState] = useState<ChannelId | null>(initial.channel);
  // One filter at a time (owner, 2026-12-11).
  const setOnly = useCallback((on: boolean) => {
    setOnlyState(on);
    if (on) setChannelState(null);
  }, []);
  const setChannel = useCallback((c: ChannelId | null) => {
    setChannelState(c);
    if (c !== null) setOnlyState(false);
  }, []);
  // A filtered search under way: which way, until a stop is found (or the user moves elsewhere).
  const [searching, setSearching] = useState<1 | -1 | null>(null);

  // The moment on screen, in the URL; `replace`, so Back leaves the page instead of undoing steps.
  useEffect(() => {
    if (status !== "ready" || (followed === null && followedRoom === null)) return;
    setSearch(
      replayParams(
        followedRoom !== null
          ? { input: position, room: followedRoom, allSeeing, only, channel }
          : { input: position, seat: followed, allSeeing, only, channel },
      ),
      { replace: true },
    );
  }, [status, position, followed, followedRoom, allSeeing, only, channel, setSearch]);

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

  const marks = useMemo(() => {
    if (!index) return {};
    const every = marksOf(replay.chunks, index);
    if (allSeeing) return every;
    if (followedRoom !== null) return noticedMarksOf(every, replay.chunks, index, { room: followedRoom });
    return followed === null ? every : noticedMarksOf(every, replay.chunks, index, { seat: followed });
  }, [index, replay.chunks, allSeeing, followed, followedRoom]);
  // Activity is kept for chunks since dropped, so a search never fetches a cycle twice.
  const keptActivity = useRef<{ index: ReplayIndex | null; activity: ChunkActivity }>({ index: null, activity: {} });
  const activity = useMemo(() => {
    if (!index) return {};
    const kept = keptActivity.current.index === index ? keptActivity.current.activity : {};
    keptActivity.current = { index, activity: keepActivity(kept, activityOf(replay.chunks, index)) };
    return keptActivity.current.activity;
  }, [index, replay.chunks]);
  // Following a channel in a seat's own view: the steps that seat could read its message in, kept like activity (for
  // this seat and channel only).
  const seenKey = channel !== null && !allSeeing && followed !== null ? `${followed}|${channel}` : null;
  const keptSeen = useRef<{ index: ReplayIndex | null; key: string | null; seen: ChunkSeen }>({ index: null, key: null, seen: {} });
  const seen = useMemo(() => {
    if (!index || seenKey === null || channel === null || followed === null) return null;
    const kept = keptSeen.current.index === index && keptSeen.current.key === seenKey ? keptSeen.current.seen : {};
    keptSeen.current = { index, key: seenKey, seen: keepSeen(kept, seenOf(replay.chunks, index, followed, channel)) };
    return keptSeen.current.seen;
  }, [index, replay.chunks, seenKey, channel, followed]);
  // Following a room in room-public mode (#654): only steps publicly visible in that room, kept like activity.
  const roomPublicKey = only && followedRoom !== null && !allSeeing ? followedRoom : null;
  const keptRoomPublic = useRef<{ index: ReplayIndex | null; key: RoomId | null; seen: ChunkSeen }>({ index: null, key: null, seen: {} });
  const roomPublic = useMemo(() => {
    if (!index || roomPublicKey === null) return null;
    const kept = keptRoomPublic.current.index === index && keptRoomPublic.current.key === roomPublicKey ? keptRoomPublic.current.seen : {};
    keptRoomPublic.current = { index, key: roomPublicKey, seen: keepSeen(kept, roomPublicOf(replay.chunks, index, roomPublicKey, activity)) };
    return keptRoomPublic.current.seen;
  }, [index, replay.chunks, roomPublicKey, activity]);
  // The step filter: "only this player's actions" (the followed seat), "only this room" (the followed room), a channel, or none.
  const filter = useMemo((): StopFilter | null => {
    if (only) {
      if (followedRoom !== null) return roomPublic ? { room: followedRoom, publicSteps: roomPublic } : { room: followedRoom };
      return followed === null ? null : { seat: followed };
    }
    if (channel === null) return null;
    if (followedRoom !== null && !allSeeing && !publicFollowableChannel(channel)) return { channel, unreachable: true };
    return seen ? { channel, seen } : { channel };
  }, [only, followedRoom, roomPublic, followed, channel, allSeeing, seen]);
  // Walks: decided once per frame shown (the derived-state pattern), so other renders don't snap a walk under way.
  // `landedAt`: this frame is the next stop after the last one, past steps the marks or filter left out (not a jump).
  const [walk, setWalk] = useState<{ step: Step | null; seat: PlayerId | null; room: RoomId | null; snap: boolean; landedAt?: number | undefined }>({
    step: null,
    seat: null,
    room: null,
    snap: true,
  });
  if (walk.step !== step || walk.seat !== followed || walk.room !== followedRoom) {
    const from = walk.step?.seq;
    const snap = snaps(walk.step && { seq: walk.step.seq, seat: walk.seat, room: walk.room }, step, followed, followedRoom);
    const same = walk.seat === followed && walk.room === followedRoom;
    const forward = snap && same && index && step && from !== undefined && step.seq > from;
    const nextFrom = (at: number, i: ReplayIndex) => (filter !== null ? nextFiltered(i, activity, at, filter) : nextStop(i, marks, at));
    const next = forward ? nextFrom(from, index) : null;
    setWalk({ step, seat: followed, room: followedRoom, snap, landedAt: next !== null && next === step?.seq ? step.at : undefined });
  }

  // The key moments shown (#913): they follow All-seeing and whoever is followed.
  const moments = useMemo(
    () => (index ? momentStops(index, { allSeeing, seat: followed, room: followedRoom }, start) : []),
    [index, allSeeing, followed, followedRoom, start],
  );
  const targets = useMemo((): TransportProps["targets"] => {
    if (!index) return { stepBack: null, stepForward: null, momentBack: null, momentForward: null, cycleBack: null, cycleForward: null };
    // Nothing before `start` (the empty ship waiting for its crew): a stop before it goes to it, or nowhere from it.
    const back = <T extends FilteredStop>(to: T): T | number | null => (to === null || typeof to !== "number" || to >= start ? to : position > start ? start : null);
    return {
      stepBack: back(filter !== null ? prevFiltered(index, activity, position, filter) : prevStop(index, marks, position)),
      stepForward: filter !== null ? nextFiltered(index, activity, position, filter) : nextStop(index, marks, position),
      momentBack: prevMoment(moments, position),
      momentForward: nextMoment(moments, position),
      cycleBack: back(prevCycle(index, position)),
      cycleForward: nextCycle(index, position),
    };
  }, [index, marks, activity, moments, position, start, filter]);
  const pips = useMemo((): Pip[] => {
    if (!index) return [];
    const n = chunkOf(index, position);
    if (filter !== null) return filteredSteps(activity, n, filter).map((s) => ({ step: s, kind: "channel" in filter ? "chat" : "own" }));
    return pipsBeside(marks[n] ?? [], index, moments);
  }, [index, position, marks, activity, filter, moments]);

  // A move the user asked for ends any search.
  const userSeek = useCallback(
    (seq: number) => {
      setSearching(null);
      seek(seq);
    },
    [seek],
  );
  const go = useCallback(
    (key: Exclude<TransportKey, "playPause">) => {
      const to = targets[key];
      if (to === null) return;
      if (typeof to === "number") return userSeek(to);
      setSearching(key === "stepBack" ? -1 : 1);
    },
    [targets, userSeek],
  );
  // The search: each time a cycle comes, look again; jump to the stop once found, else fetch the next cycle.
  const searchTarget = searching === null ? null : searching > 0 ? targets.stepForward : targets.stepBack;
  useEffect(() => {
    if (searching === null) return lookAhead(null);
    if (searchTarget === null) return setSearching(null);
    if (typeof searchTarget === "number") {
      setSearching(null);
      return seek(searchTarget);
    }
    lookAhead(searchTarget.load);
  }, [searching, searchTarget, seek, lookAhead]);
  // Turning the filter off, another channel, another seat/room or mode, ends it too.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a trigger: the search was for the old filter.
  useEffect(() => setSearching(null), [only, channel, followed, followedRoom, allSeeing]);

  const playPause = useCallback(() => {
    if (!index) return;
    if (!playing && position >= lastSeq(index)) userSeek(start);
    setPlaying(!playing);
  }, [index, playing, position, start, userSeek]);

  // The next stop's time in the game, while playing: how long to wait for it, and where action bars fill to.
  const frozenAt = step?.at ?? 0;
  const nextAt =
    playing && !stale && index && typeof targets.stepForward === "number"
      ? (stepAt(index, replay.chunks, targets.stepForward)?.at ?? index.chunks[chunkOf(index, targets.stepForward)]?.from ?? null)
      : null;
  const stepMs = playInterval(speed, nextAt === null ? null : nextAt - frozenAt);

  // Playback: one stop per interval, as long as the real gap to it (capped). It waits while the frame is stale (its
  // chunk loading) or a search runs, and stops at the end. A stop not known yet starts a search.
  useEffect(() => {
    if (!playing || stale || searching !== null || !index) return;
    const timer = setTimeout(() => {
      if (position >= lastSeq(index)) return setPlaying(false);
      const next = targets.stepForward;
      if (typeof next === "number") seek(next);
      else if (next !== null) setSearching(1);
    }, stepMs);
    return () => clearTimeout(timer);
  }, [playing, stale, searching, index, position, targets, stepMs, seek]);

  // The keyboard, on the page, unless the focused control uses the key itself.
  const keys = useRef({ playPause, go });
  keys.current = { playPause, go };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || ownsKey(e.target instanceof Element ? e.target : null, e.key)) return;
      const key = transportKey(e);
      if (!key) return;
      e.preventDefault();
      if (key === "playPause") return keys.current.playPause();
      keys.current.go(key);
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
    setSearching(null);
    setJumping({ kind, id, at });
  }, []);
  // A point on the end screen's graph of humans left (#912).
  const openMoment = useCallback(
    (input: number, seat: PlayerId) => {
      setPlaying(false);
      setSeat(seat);
      setRoom(null);
      setAllSeeing(true);
      userSeek(input);
    },
    [userSeek],
  );
  const shown = replay.view;
  // "Only this player's actions": a step where that seat posted opens the channel, at its newest message (the step's). Keyed by
  // the step, so the iTrackie opens it once and browsing other channels meanwhile isn't undone.
  const chatCounts = shown?.view.chatCounts;
  const shownChat = shown?.view.chat;
  const readChannels = shown?.view.readChannels;
  const openChannel = useMemo(() => {
    // Following a channel: open it at every step, at its newest message (the step's, on one of its stops), if this
    // perspective reads it.
    if (channel !== null) {
      if (!step || stale || !shownChat || !readChannels?.includes(channel)) return null;
      let seq = Math.max(0, (chatCounts?.[channel] ?? 0) - 1);
      for (let i = shownChat.length - 1; i >= 0; i--) {
        if (shownChat[i]!.channel !== channel) continue;
        seq = shownChat[i]!.seq;
        break;
      }
      return { channel, seq, key: `channel:${channel}:${step.seq}` };
    }
    if (!only || !index || !step || stale || !chatCounts) return null;
    const info = index.chunks[step.chunk];
    const own = info && activity[step.chunk]?.[step.seq - info.firstInput];
    if (!own || own.step !== step.seq) return null;
    if (followedRoom !== null) {
      const rc = roomChannel(followedRoom);
      return own.channels.includes(rc) && (chatCounts[rc] ?? 0) > 0 ? { channel: rc, seq: chatCounts[rc]! - 1, key: `room:${followedRoom}:${step.seq}` } : null;
    }
    if (followed === null || !own.seats.includes(followed)) return null;
    const posted = own.channels.find((c) => (chatCounts[c] ?? 0) > 0);
    return posted ? { channel: posted, seq: chatCounts[posted]! - 1, key: `${followed}:${step.seq}` } : null;
  }, [channel, shownChat, readChannels, only, index, step, stale, followed, followedRoom, chatCounts, activity]);
  const replayHud = useMemo<ReplayHud | undefined>(
    () =>
      shown
        ? {
            reveal: shown.reveal,
            playerNames: shown.playerNames,
            channels: shown.view.privateChannels,
            characterOf: characterLookup(shown.view),
            jump,
            openMoment,
            openChannel,
          }
        : undefined,
    [shown, jump, openMoment, openChannel],
  );

  // The channel picker: the channels this perspective reads at the step (the seat's own, or every one in all-seeing),
  // rooms' left out, and the followed one even where it can't be read here (before it was made, say).
  const channelLabel = useChannelLabel(shown?.view ?? NO_NAMES);
  const channelOptions = useMemo((): ChannelOption[] => {
    const ids = (readChannels ?? []).filter(followableChannel);
    if (channel !== null && !ids.includes(channel)) ids.push(channel);
    return ids.map((c) => ({ id: c, name: channelLabel(c) }));
  }, [readChannels, channel, channelLabel]);

  const onPerspective = useCallback((target: PerspectiveTarget, all: boolean) => {
    if (target.kind === "room") {
      setRoom(target.room);
      setSeat(null);
    } else {
      setSeat(target.seat);
      setRoom(null);
    }
    setAllSeeing(all);
  }, []);
  // A double press on a door or a minimap room watches that room, keeping all-seeing as it is.
  const watchRoom = useCallback((room: RoomId) => onPerspective({ kind: "room", room }, allSeeing), [onPerspective, allSeeing]);
  // Back to where the game is listed: the finished games, or the lobby for a single-player game (never in the list).
  const home = replay.summary?.singlePlayer ? "/" : "/games";
  const leave = useCallback(() => leaveBackEntry(() => void navigate(home)), [navigate, home]);
  // While playing, tell action bars (and the timeline's thumb) when the next stop falls, so they move across the step
  // at playback speed.
  const clock = useMemo<ReplayClock>(
    () => (nextAt !== null && nextAt > frozenAt ? { frozen: frozenAt, step: { to: nextAt, durationMs: stepMs } } : { frozen: frozenAt }),
    [frozenAt, nextAt, stepMs],
  );

  if (status !== "ready" || !index || !step || replay.cyclesPerDay === null) {
    return <ReplayNotice replay={replay} home={home} />;
  }

  const transport = (
    <Transport
      replay={{ ...replay, seek: userSeek }}
      index={index}
      cyclesPerDay={replay.cyclesPerDay}
      mobile={mobile}
      clock={clock}
      targets={targets}
      go={go}
      pips={pips}
      moments={moments}
      only={only}
      onOnly={setOnly}
      channel={channel}
      channels={channelOptions}
      onChannel={setChannel}
      searching={searching !== null}
      allSeeing={allSeeing}
      onPerspective={onPerspective}
      playing={playing}
      onPlayPause={playPause}
      speed={speed}
      onSpeed={setSpeed}
    />
  );

  if (!replay.view) {
    // Nobody aboard yet (an empty ship's launch state): the transport alone, to move on.
    return (
      <main className="replay-empty">
        <div className="game-transport">{transport}</div>
        <p>{t(($) => $.replay.nobodyAboard)}</p>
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
      <ChatPagesProvider value={replayChat.pages}>
        <ChatSearchProvider value={replayChat.search}>
          <GameView
            view={replay.view.view}
            onLeave={leave}
            clock={clock}
            nextCycleAt={index.realTime ? (index.chunks[step.chunk + 1]?.from ?? null) : null}
            transport={transport}
            snapWalks={walk.snap}
            landedAt={walk.landedAt}
            replayHud={replayHud}
            startEndClosed={initial.endClosed}
            observer={followedRoom !== null}
            onWatchRoom={watchRoom}
          />
        </ChatSearchProvider>
      </ChatPagesProvider>
    </ReportProvider>
  );
}
