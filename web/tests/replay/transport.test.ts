import {
  applyInput,
  baseLineup,
  type ChannelId,
  type ChunkInfo,
  createGame,
  DEFAULT_CONFIG,
  type FullView,
  fullViewFor,
  type GameState,
  type HistoryFrame,
  type Input,
  type Mark,
  type KeyMoment,
  type ReplayIndex,
  roomChannel,
  seatStarts,
  STATE_VERSION,
  stampEntries,
} from "@mush2/shared";
import { describe, expect, it } from "vitest";
import type { LoadedChunk } from "../../src/replay/replayState.ts";
import {
  activityOf,
  type ChunkActivity,
  chunkAtTime,
  type ChunkMarks,
  cycleStart,
  dayAt,
  dayStarts,
  centerWindow,
  cycleNotches,
  edgePull,
  fitLabels,
  followWindow,
  minWindow,
  panWindow,
  zoomWindow,
  filteredSteps,
  followableChannel,
  glideAt,
  keepActivity,
  keepSeen,
  lineSeq,
  marksOf,
  nextCycle,
  nextFiltered,
  type MomentViewer,
  pipsBeside,
  momentStops,
  nextMoment,
  notches,
  notchGroup,
  notchStep,
  prevMoment,
  type Span,
  nextStop,
  noticedMarksOf,
  ownsKey,
  parseReplayParams,
  MAX_STOP_GAP_MS,
  playInterval,
  prevCycle,
  prevFiltered,
  prevStop,
  publicFollowableChannel,
  replayParams,
  roomPublicOf,
  seenOf,
  seqAtTime,
  timeSpan,
  transportKey,
} from "../../src/replay/transport.ts";

// Three chunks of 10 inputs: chunk n is cycle n + 1 and holds inputs 10n..10n + 9.
function makeIndex(count = 3): ReplayIndex {
  const chunks: ChunkInfo[] = Array.from({ length: count }, (_, n) => ({ cycle: n + 1, firstInput: n * 10, inputs: 10, from: n * 1000, to: n * 1000 + 900 }));
  return { v: 1, roomId: "r", rulesVersion: "abc", endedAt: 0, seats: [], chunks };
}
const index = makeIndex();

// Marks as stepMarks gives them: every chunk starts with a cycle mark (its full copy); chunk 0 has a chat at 3 and a
// plain line at 6, chunk 1 a death at 14, chunk 2 a plain line at 25.
const mark = (step: number, kind: Mark["kind"]): Mark => ({ step, kind });
const all: ChunkMarks = {
  0: [mark(0, "cycle"), mark(3, "chat"), mark(6, "other")],
  1: [mark(10, "cycle"), mark(14, "death")],
  2: [mark(20, "cycle"), mark(25, "other")],
};
const only = (...ns: number[]): ChunkMarks => Object.fromEntries(ns.map((n) => [n, all[n]!]));

describe("stops", () => {
  it("skips to each mark, then the next chunk's start, and ends at the last input", () => {
    const stops: number[] = [];
    for (let pos: number | null = -1; pos !== null; pos = nextStop(index, all, pos)) stops.push(pos);
    expect(stops).toEqual([-1, 0, 3, 6, 10, 14, 20, 25, 29]);
  });

  it("skips back through the same stops to the launch state", () => {
    const stops: number[] = [];
    for (let pos: number | null = 29; pos !== null; pos = prevStop(index, all, pos)) stops.push(pos);
    expect(stops).toEqual([29, 25, 20, 14, 10, 6, 3, 0, -1]);
  });

  it("goes to the next chunk's start when its marks aren't loaded, and waits when its own aren't", () => {
    expect(nextStop(index, only(0), 7)).toBe(10);
    expect(nextStop(index, only(1), 7)).toBeNull();
    expect(prevStop(index, only(1), 10)).toBe(-1);
    expect(prevStop(index, only(2), 20)).toBe(10);
    expect(prevStop(index, only(0), 12)).toBeNull();
  });
});

describe("key moments (#913)", () => {
  const m = (input: number, kind: KeyMoment["kind"], more: Partial<KeyMoment> = {}): KeyMoment => ({ kind, cycle: 1, input, at: input * 100, public: true, knownBy: ["p0", "p1"], ...more });
  const game = {
    chunks: [
      { cycle: 1, firstInput: 0, inputs: 10, from: 0, to: 900 },
      { cycle: 2, firstInput: 10, inputs: 10, from: 1000, to: 1900 },
    ],
    moments: [m(-1, "hunterWave"), m(3, "converted", { public: undefined, knownBy: ["p1"] } as never), m(5, "died"), m(5, "titlePassed"), m(15, "orbited", { knownBy: ["p1"] })],
  };
  const all = { allSeeing: true, seat: "p0", room: null };
  const steps = (viewer: MomentViewer, start = -1) => momentStops(game, viewer, start).map((s) => s.step);

  it("shows every moment with All-seeing, else what the seat knew, or a room's public ones", () => {
    expect(steps(all)).toEqual([-1, 3, 5, 15]);
    expect(steps({ allSeeing: false, seat: "p0", room: null })).toEqual([-1, 5]);
    expect(steps({ allSeeing: false, seat: "p1", room: null })).toEqual([-1, 3, 5, 15]);
    expect(steps({ allSeeing: false, seat: null, room: "LABORATORY" })).toEqual([-1, 5, 15]);
    expect(steps({ allSeeing: false, seat: null, room: null })).toEqual([]);
  });

  it("joins a step's moments, and puts one from before anyone was aboard at the first step shown", () => {
    const stops = momentStops(game, all, 2);
    expect(stops.map((s) => [s.step, s.at])).toEqual([[2, 0], [3, 300], [5, 500], [15, 1500]]);
    expect(stops[2]!.moments.map((x) => x.kind)).toEqual(["died", "titlePassed"]);
  });

  it("steps between them with no cycle loaded, and stops at either end", () => {
    const stops = momentStops(game, all, -1);
    expect(nextMoment(stops, 5)).toBe(15);
    expect(nextMoment(stops, 15)).toBeNull();
    expect(prevMoment(stops, 15)).toBe(5);
    expect(prevMoment(stops, -1)).toBeNull();
  });

  it("has none in an older replay without the list, so the buttons have nowhere to go", () => {
    const stops = momentStops({ chunks: game.chunks }, all, -1);
    expect(stops).toEqual([]);
    expect([nextMoment(stops, 5), prevMoment(stops, 5)]).toEqual([null, null]);
  });

  it("groups notches too close to select, zooming in separates them, and panning doesn't regroup them", () => {
    const stops = momentStops(game, all, -1);
    const shape = (win: Span, width: number) => notches(stops, win, width).map((n) => n.stops.map((s) => s.step));
    expect(shape({ start: 0, end: 1900 }, 190)).toEqual([[-1], [3, 5], [15]]);
    expect(shape({ start: 0, end: 950 }, 190)).toEqual([[-1], [3], [5]]);
    expect(shape({ start: 100, end: 2000 }, 190)).toEqual([[3, 5], [15]]);
  });

  it("keeps notches far enough apart to select when the range starts inside a group", () => {
    const stops = [0, 23, 25, 60].map((at, step) => ({ step, at, moments: [] }));
    const drawn = (start: number) => notches(stops, { start, end: start + 100 }, 100).map((n) => [n.at, n.stops.map((s) => s.step)]);
    expect(drawn(0)).toEqual([[0, [0, 1]], [25, [2]], [60, [3]]]);
    expect(drawn(10)).toEqual([[23, [0, 1, 2]], [60, [3]]]);
    expect(drawn(24)).toEqual([[25, [2]], [60, [3]]]);
    // Wherever the range is, on a crowded timeline.
    const crowded = Array.from({ length: 60 }, (_, step) => ({ step, at: step * 7 + (step % 3) * 2, moments: [] }));
    for (let start = 0; start <= 300; start++) {
      const at = notches(crowded, { start, end: start + 100 }, 100).map((n) => n.at);
      for (const [i, x] of at.slice(1).entries()) expect(x - at[i]!).toBeGreaterThanOrEqual(24);
    }
  });

  it("draws no pip for a moment with a notch, and doesn't tell a hidden conversion by one", () => {
    const marks: Mark[] = [{ step: 3, kind: "conversion" }, { step: 4, kind: "chat" }, { step: 5, kind: "death" }, { step: 15, kind: "cycle" }];
    const pips = (viewer: MomentViewer) => pipsBeside(marks, game, momentStops(game, viewer, -1));
    expect(pips(all)).toEqual([marks[1], marks[3]]);
    expect(pips({ allSeeing: false, seat: "p0", room: null })).toEqual([{ step: 3, kind: "other" }, marks[1], marks[3]]);
    expect(pipsBeside(marks, {}, [])).toEqual(marks);
  });

  it("goes through a grouped notch's steps one press at a time", () => {
    const group = notches(momentStops(game, all, -1), { start: 0, end: 1900 }, 190)[1]!;
    expect([0, 3, 5].map((pos) => notchStep(group, pos))).toEqual([3, 5, 3]);
    expect(notchGroup(group)).toBe("mixed");
  });
});

describe("cycles", () => {
  it("starts chunk 0 at the launch state, the others at their first input", () => {
    expect([0, 1, 2].map((n) => cycleStart(index, n))).toEqual([-1, 10, 20]);
  });
  it("jumps to the next cycle's start, and back to this one's before the one before", () => {
    expect(nextCycle(index, -1)).toBe(10);
    expect(nextCycle(index, 15)).toBe(20);
    expect(nextCycle(index, 25)).toBeNull();
    expect(prevCycle(index, 25)).toBe(20);
    expect(prevCycle(index, 20)).toBe(10);
    expect(prevCycle(index, 10)).toBe(-1);
    expect(prevCycle(index, 5)).toBe(-1);
    expect(prevCycle(index, -1)).toBeNull();
  });
  it("labels the day and cycle of a position from the index", () => {
    const long = makeIndex(10);
    expect(dayAt(long, -1, { cyclesPerDay: 8 })).toEqual({ day: 1, cycleOfDay: 1 });
    expect(dayAt(long, 85, { cyclesPerDay: 8 })).toEqual({ day: 2, cycleOfDay: 1 });
    expect(dayAt(long, 95, { cyclesPerDay: 8 })).toEqual({ day: 2, cycleOfDay: 2 });
  });
});

describe("marksOf", () => {
  // Stand-in frames: stepMarks reads only cycle, log and chat ids and keys.
  const view = (cycle: number, log: number[]) => ({ cycle, log: log.map((id) => ({ id, cycle, key: "said" })), chat: [] }) as unknown as FullView;
  const chunk = (cycle: number, logs: number[][]): LoadedChunk => ({
    frames: logs.map((log): HistoryFrame => ({ view: view(cycle, log), build: null })),
    at: logs.map(() => 0),
  });

  it("marks each loaded chunk, and reuses a chunk's marks until the chunk before it changes", () => {
    const c0 = chunk(1, [[1], [1], [1, 2]]);
    const c1 = chunk(2, [[1, 2, 3], [1, 2, 3]]);
    const idx = { chunks: [{ cycle: 1, firstInput: 0, inputs: 3, from: 0, to: 0 }, { cycle: 2, firstInput: 3, inputs: 2, from: 0, to: 0 }] };
    const first = marksOf({ 0: c0, 1: c1 }, idx);
    expect(first[0]).toEqual([mark(0, "cycle"), mark(2, "other")]);
    expect(first[1]).toEqual([mark(3, "cycle")]);
    expect(marksOf({ 0: c0, 1: c1 }, idx)[1]).toBe(first[1]);
    // Without the chunk before, its first step is still a cycle's copy, but compared with nothing.
    const alone = marksOf({ 1: c1 }, idx);
    expect(alone[1]).toEqual([mark(3, "cycle")]);
    expect(alone[1]).not.toBe(first[1]);
    expect(alone[0]).toBeUndefined();
  });
});

describe("activityOf", () => {
  const view = (cycle: number, log: { id: number; actor?: string; room?: string }[]) =>
    ({ cycle, log: log.map((e) => ({ cycle, key: "said", ...e })), chat: [], players: [] }) as unknown as FullView;
  const chunk = (cycle: number, logs: { id: number; actor?: string; room?: string }[][]): LoadedChunk => ({
    frames: logs.map((log): HistoryFrame => ({ view: view(cycle, log), build: null })),
    at: logs.map(() => 0),
  });

  it("caches per-step activity per chunk, and recomputes only when the chunk before changes", () => {
    const c0 = chunk(1, [[{ id: 1 }], [{ id: 1 }], [{ id: 1 }, { id: 2, actor: "p0", room: "BRIDGE" }]]);
    const c1 = chunk(2, [[{ id: 1 }, { id: 2 }, { id: 3, room: "BRIDGE" }], [{ id: 1 }, { id: 2 }, { id: 3 }]]);
    const idx = {
      chunks: [
        { cycle: 1, firstInput: 0, inputs: 3, from: 0, to: 0 },
        { cycle: 2, firstInput: 3, inputs: 2, from: 0, to: 0 },
      ],
    };
    const first = activityOf({ 0: c0, 1: c1 }, idx);
    expect(first[0]).toHaveLength(3);
    expect(first[0]![2]).toEqual({ step: 2, seats: ["p0"], rooms: ["BRIDGE"], channels: [] });
    expect(first[1]).toHaveLength(2);
    expect(first[1]![0]).toEqual({ step: 3, seats: [], rooms: ["BRIDGE"], channels: [] });
    // Cached when `before` is unchanged.
    expect(activityOf({ 0: c0, 1: c1 }, idx)[1]).toBe(first[1]);
    // Recomputed when the chunk before goes away.
    const alone = activityOf({ 1: c1 }, idx);
    expect(alone[1]).not.toBe(first[1]);
    expect(alone[0]).toBeUndefined();
  });
});

describe("playback", () => {
  it("waits a second per stop with skip on, a quarter per input raw, divided by the speed", () => {
    // The real gap at 1×, divided by the speed: a 2 s action takes 2 s, 1 s at 2×.
    expect(playInterval(1, 2000)).toBe(2000);
    expect(playInterval(2, 2000)).toBe(1000);
    expect(playInterval(4, 300)).toBe(75);
    // Long idle gaps are cut to the cap; simultaneous stops don't wait; an unknown gap waits the cap.
    expect(playInterval(1, 600_000)).toBe(MAX_STOP_GAP_MS);
    expect(playInterval(2, 600_000)).toBe(MAX_STOP_GAP_MS / 2);
    expect(playInterval(1, 0)).toBe(0);
    expect(playInterval(1, -5)).toBe(0);
    expect(playInterval(1, null)).toBe(MAX_STOP_GAP_MS);
  });
});

describe("only this player (#653)", () => {
  // Per-step activity: p1 acts at 2 and 5, p2 at 4 and 13, nobody in chunk 2; cycle steps (0, 10, 20) count no one.
  const act = (step: number, ...seats: string[]) => ({ step, seats, rooms: [], channels: [] });
  const steps = (n: number, own: Record<number, string[]>) => Array.from({ length: 10 }, (_, i) => act(n * 10 + i, ...(own[n * 10 + i] ?? [])));
  const activity: ChunkActivity = { 0: steps(0, { 2: ["p1"], 5: ["p1"], 4: ["p2"] }), 1: steps(1, { 13: ["p2"] }), 2: steps(2, {}) };
  const loaded = (...ns: number[]): ChunkActivity => Object.fromEntries(ns.map((n) => [n, activity[n]!]));

  it("steps only through the seat's own steps, then to the end", () => {
    const stops: number[] = [];
    for (let pos: number | null = -1; typeof pos === "number"; pos = nextFiltered(index, activity, pos, { seat: "p1" })) stops.push(pos);
    expect(stops).toEqual([-1, 2, 5, 29]);
    const back: number[] = [];
    for (let pos: number | null = 29; typeof pos === "number"; pos = prevFiltered(index, activity, pos, { seat: "p2" })) back.push(pos);
    expect(back).toEqual([29, 13, 4, -1]);
  });

  it("asks for the next cycle to search instead of stopping at its start", () => {
    expect(nextFiltered(index, loaded(0), 5, { seat: "p2" })).toEqual({ load: 1 });
    expect(nextFiltered(index, loaded(0, 1), 13, { seat: "p2" })).toEqual({ load: 2 });
    expect(nextFiltered(index, loaded(1), 13, { seat: "p2" })).toEqual({ load: 2 });
    expect(prevFiltered(index, loaded(2), 25, { seat: "p2" })).toEqual({ load: 1 });
    expect(prevFiltered(index, loaded(1, 2), 25, { seat: "p2" })).toBe(13);
    // The position's own chunk isn't known: that one first.
    expect(nextFiltered(index, loaded(0), 15, { seat: "p2" })).toEqual({ load: 1 });
    expect(nextFiltered(index, activity, 29, { seat: "p2" })).toBeNull();
    expect(prevFiltered(index, activity, -1, { seat: "p2" })).toBeNull();
  });

  it("gives a cycle's own steps for the pips", () => {
    expect(filteredSteps(activity, 0, { seat: "p1" })).toEqual([2, 5]);
    expect(filteredSteps({}, 0, { seat: "p1" })).toEqual([]);
  });

  it("keeps activity for chunks dropped since, and is the same object when nothing is new", () => {
    const kept = keepActivity({}, loaded(0, 1));
    expect(keepActivity(kept, loaded(1))).toBe(kept);
    const more = keepActivity(kept, loaded(2));
    expect(Object.keys(more)).toEqual(["0", "1", "2"]);
  });
});

describe("follow a channel (#655)", () => {
  // Per-step activity: "global" gets messages at 3 and 14, "pc-1" at 4 and 25.
  const add: Record<number, string[]> = { 3: ["global"], 4: ["pc-1"], 14: ["global"], 25: ["pc-1"] };
  const steps = (n: number) => Array.from({ length: 10 }, (_, i) => ({ step: n * 10 + i, seats: [], rooms: [], channels: (add[n * 10 + i] ?? []) as ChannelId[] }));
  const activity: ChunkActivity = { 0: steps(0), 1: steps(1), 2: steps(2) };
  const walk = (filter: Parameters<typeof nextFiltered>[3]) => {
    const stops: number[] = [];
    for (let pos: number | null = -1; typeof pos === "number"; pos = nextFiltered(index, activity, pos, filter)) stops.push(pos);
    return stops;
  };

  it("all-seeing: steps through every step that adds to the channel, then to the end", () => {
    expect(walk({ channel: "global" })).toEqual([-1, 3, 14, 29]);
    expect(walk({ channel: "pc-1" })).toEqual([-1, 4, 25, 29]);
    expect(prevFiltered(index, activity, 25, { channel: "global" })).toBe(14);
    expect(filteredSteps(activity, 1, { channel: "global" })).toEqual([14]);
  });

  it("seat view: only the steps the seat could read, and a chunk not known for the seat is searched", () => {
    // The seat read the global message at 14, not the one at 3.
    const seen = { 0: [], 1: [14], 2: [] };
    expect(walk({ channel: "global", seen })).toEqual([-1, 14, 29]);
    expect(filteredSteps(activity, 0, { channel: "global", seen })).toEqual([]);
    // Activity known but not what this seat saw (a chunk dropped before following): load it.
    expect(nextFiltered(index, activity, 5, { channel: "global", seen: { 0: [] } })).toEqual({ load: 1 });
    expect(prevFiltered(index, activity, 25, { channel: "global", seen: { 2: [] } })).toEqual({ load: 1 });
  });

  it("offers every channel but rooms'", () => {
    for (const c of ["global", "botany", "announcements", "mush", "graveyard", "pc-3", "th-12", "sp-1"]) expect(followableChannel(c)).toBe(true);
    for (const c of ["room-BRIDGE", "pc-", "nope", ""]) expect(followableChannel(c)).toBe(false);
  });

  it("seenOf: the steps a seat heard the channel in, cached per chunk, seat and channel", () => {
    const build = { stateVersion: STATE_VERSION, rulesVersion: "test" };
    const seats = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, isBot: false, character: baseLineup(DEFAULT_CONFIG)[i]! }));
    let state: GameState = createGame(seats, { ...DEFAULT_CONFIG, manualCycles: true }, 42);
    const [p0, p1, p2] = state.players as [GameState["players"][0], GameState["players"][0], GameState["players"][0]];
    p1.room = p0.room;
    p2.room = state.config.rooms[p0.room]![0]!;
    const starts = seatStarts(state);
    const before = fullViewFor(state, starts);
    const frames: HistoryFrame[] = [];
    const step = (input: Input) => {
      const res = applyInput(state, input);
      if (!res.ok) throw new Error(res.error);
      state = stampEntries(res.state, state.now + 100);
      frames.push({ view: fullViewFor(state, starts), build });
    };
    const here = roomChannel(p0.room);
    step({ by: p0.id, type: "chat", channel: here, text: "one" });
    step({ by: p0.id, type: "chat", channel: "global", text: "two" });
    step({ by: p0.id, type: "chat", channel: here, text: "three" });
    const chunks = { 1: { frames, at: frames.map(() => 0) } };
    const idx = { chunks: [{ cycle: 1, firstInput: 0, inputs: 0, from: 0, to: 0 }, { cycle: 1, firstInput: 10, inputs: 3, from: 0, to: 0 }] };
    // Chunk 0's last frame is the ship before the first message, which chunk 1's first step is compared with.
    const withBefore = { 0: { frames: [{ view: before, build }], at: [0] }, ...chunks };
    const p1Seen = seenOf(withBefore, idx, p1.mind, here);
    expect(p1Seen[1]).toEqual([10, 12]);
    expect(seenOf(withBefore, idx, p2.mind, here)[1]).toEqual([]);
    expect(seenOf(withBefore, idx, p2.mind, "global")[1]).toEqual([11]);
    // In a seat's own view, playback stops only on what that seat could notice (chunk 1's room chat isn't p2's).
    const marks = marksOf(withBefore, idx);
    const stops = (seat: string) => noticedMarksOf(marks, withBefore, idx, { seat })[1]!.map((m) => m.step);
    expect(marks[1]!.map((m) => m.step)).toEqual([10, 11, 12]);
    expect(stops(p1.mind)).toEqual([10, 11, 12]);
    expect(stops(p2.mind)).toEqual([11]);
    expect(noticedMarksOf(marks, withBefore, idx, { seat: p2.mind })[1]).toBe(noticedMarksOf(marks, withBefore, idx, { seat: p2.mind })[1]);
    // Cached while the chunk before is the same.
    expect(seenOf(withBefore, idx, p1.mind, here)[1]).toBe(p1Seen[1]);
    expect(keepSeen(p1Seen, seenOf(withBefore, idx, p1.mind, here))).toBe(p1Seen);
  });
});

describe("follow a room (#654)", () => {
  // Per-step activity: BRIDGE touched at 2, 5, 14; LAB at 4, 25; chunk 2 empty for BRIDGE.
  const touched: Record<number, string[]> = { 2: ["BRIDGE"], 4: ["LAB"], 5: ["BRIDGE"], 14: ["BRIDGE"], 25: ["LAB"] };
  const steps = (n: number) => Array.from({ length: 10 }, (_, i) => ({ step: n * 10 + i, seats: [], rooms: touched[n * 10 + i] ?? [], channels: [] }));
  const activity: ChunkActivity = { 0: steps(0), 1: steps(1), 2: steps(2) };
  const loaded = (...ns: number[]): ChunkActivity => Object.fromEntries(ns.map((n) => [n, activity[n]!]));
  const walk = (filter: Parameters<typeof nextFiltered>[3]) => {
    const stops: number[] = [];
    for (let pos: number | null = -1; typeof pos === "number"; pos = nextFiltered(index, activity, pos, filter)) stops.push(pos);
    return stops;
  };

  it("all-seeing: steps through every step touching the room, then to the end", () => {
    expect(walk({ room: "BRIDGE" })).toEqual([-1, 2, 5, 14, 29]);
    expect(walk({ room: "LAB" })).toEqual([-1, 4, 25, 29]);
    expect(prevFiltered(index, activity, 25, { room: "BRIDGE" })).toBe(14);
    expect(filteredSteps(activity, 0, { room: "BRIDGE" })).toEqual([2, 5]);
    // Unloaded chunks trigger lookahead instead of stopping at cycle starts.
    expect(nextFiltered(index, loaded(0), 5, { room: "BRIDGE" })).toEqual({ load: 1 });
    expect(prevFiltered(index, loaded(2), 25, { room: "BRIDGE" })).toEqual({ load: 1 });
  });

  it("room public mode: uses only publicly visible steps, and loads chunks missing publicSteps", () => {
    // Only step 5 in chunk 0 and 14 in chunk 1 were publicly visible in BRIDGE (step 2 was hidden).
    const publicSteps = { 0: [5], 1: [14], 2: [] };
    expect(walk({ room: "BRIDGE", publicSteps })).toEqual([-1, 5, 14, 29]);
    expect(filteredSteps(activity, 0, { room: "BRIDGE", publicSteps })).toEqual([5]);
    expect(nextFiltered(index, activity, 5, { room: "BRIDGE", publicSteps: { 0: [5] } })).toEqual({ load: 1 });
    expect(prevFiltered(index, activity, 25, { room: "BRIDGE", publicSteps: { 2: [] } })).toEqual({ load: 1 });
  });

  it("roomPublicOf: caches publicly visible room steps per chunk and room", () => {
    const build = { stateVersion: STATE_VERSION, rulesVersion: "test" };
    const seats = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, isBot: false, character: baseLineup(DEFAULT_CONFIG)[i]! }));
    let state: GameState = createGame(seats, { ...DEFAULT_CONFIG, manualCycles: true }, 42);
    const [p0] = state.players as [GameState["players"][0]];
    const targetRoom = p0.room;
    const starts = seatStarts(state);
    const before = fullViewFor(state, starts);
    const frames: HistoryFrame[] = [];
    const step = (input: Input) => {
      const res = applyInput(state, input);
      if (!res.ok) throw new Error(res.error);
      state = stampEntries(res.state, state.now + 100);
      frames.push({ view: fullViewFor(state, starts), build });
    };
    step({ by: p0.id, type: "chat", channel: roomChannel(targetRoom), text: "hello room" });
    step({ by: p0.id, type: "chat", channel: "global", text: "ship chat" });
    const chunks = { 0: { frames: [{ view: before, build }], at: [0] }, 1: { frames, at: frames.map(() => 0) } };
    const idx = { chunks: [{ cycle: 1, firstInput: 0, inputs: 0, from: 0, to: 0 }, { cycle: 1, firstInput: 10, inputs: 2, from: 0, to: 0 }] };
    const act = activityOf(chunks, idx);
    const pub = roomPublicOf(chunks, idx, targetRoom, act);
    expect(pub[1]).toEqual([10]);
    // Cached while `before` is unchanged.
    expect(roomPublicOf(chunks, idx, targetRoom, act)[1]).toBe(pub[1]);
    // Without the filter, playback also stops on ship-wide chat, but not on another room's.
    const nextDoor = state.config.rooms[targetRoom]![0]!;
    const stops = (room: string) => noticedMarksOf(marksOf(chunks, idx), chunks, idx, { room })[1]!.map((m) => m.step);
    expect(stops(targetRoom)).toEqual([10, 11]);
    expect(stops(nextDoor)).toEqual([11]);
  });

  it("publicFollowableChannel excludes mush, graveyard and private channels", () => {
    for (const c of ["global", "botany", "announcements", "th-1", "sp-2"] as ChannelId[]) expect(publicFollowableChannel(c)).toBe(true);
    for (const c of ["mush", "graveyard", "pc-1"] as ChannelId[]) expect(publicFollowableChannel(c)).toBe(false);
  });
});

describe("URL", () => {
  it("round-trips a moment", () => {
    for (const moment of [
      { input: -1, seat: "p0", room: null, allSeeing: true, only: false, channel: null },
      { input: 42, seat: "p12", room: null, allSeeing: false, only: true, channel: null },
      { input: 7, seat: "p3", room: null, allSeeing: false, only: false, channel: "pc-2" as const },
      { input: 7, seat: "p3", room: null, allSeeing: true, only: false, channel: "mush" as const },
      { input: 15, seat: null, room: "COMMAND_CENTER", allSeeing: true, only: true, channel: null },
      { input: 15, seat: null, room: "COMMAND_CENTER", allSeeing: false, only: true, channel: null },
      { input: 15, seat: null, room: "COMMAND_CENTER", allSeeing: false, only: false, channel: "global" as const },
    ]) {
      expect(parseReplayParams(replayParams(moment).toString())).toEqual(moment);
    }
    expect(replayParams({ input: 3, seat: "p1", allSeeing: false }).toString()).toBe("input=3&seat=p1");
    expect(replayParams({ input: 3, seat: "p1", allSeeing: true }).toString()).toBe("input=3&seat=p1&reveal=1");
    expect(replayParams({ input: 3, seat: "p1", allSeeing: false, only: true }).toString()).toBe("input=3&seat=p1&only=1");
    expect(replayParams({ input: 3, seat: "p1", allSeeing: false, channel: "th-4" }).toString()).toBe("input=3&seat=p1&channel=th-4");
    expect(replayParams({ input: 3, room: "COMMAND_CENTER", allSeeing: false }).toString()).toBe("input=3&room=COMMAND_CENTER");
    expect(replayParams({ input: 3, room: "COMMAND_CENTER", allSeeing: true, only: true }).toString()).toBe("input=3&room=COMMAND_CENTER&reveal=1&only=1");
  });

  it("defaults to all-seeing at the launch state, and drops junk", () => {
    expect(parseReplayParams("")).toEqual({ seat: null, room: null, allSeeing: true, only: false, channel: null });
    expect(parseReplayParams("?input=abc&seat=<script>&room=<bad>&reveal=yes&only=yes")).toEqual({ seat: null, room: null, allSeeing: true, only: false, channel: null });
    expect(parseReplayParams("?input=-5&seat=p1&reveal=0")).toEqual({ seat: "p1", room: null, allSeeing: false, only: false, channel: null });
    expect(parseReplayParams("?room=COMMAND_CENTER")).toEqual({ seat: null, room: "COMMAND_CENTER", allSeeing: false, only: false, channel: null });
    expect(parseReplayParams("?room=COMMAND_CENTER&seat=p1&reveal=1")).toEqual({ seat: null, room: "COMMAND_CENTER", allSeeing: true, only: false, channel: null });
    expect(parseReplayParams("?input=3&seat=p1&end=0")).toMatchObject({ input: 3, endClosed: true });
    expect(parseReplayParams("?input=1.5")).toEqual({ seat: null, room: null, allSeeing: true, only: false, channel: null });
    expect(parseReplayParams("?input=99999999999")).toEqual({ seat: null, room: null, allSeeing: true, only: false, channel: null });
    expect(parseReplayParams("?cycle=12")).toMatchObject({ cycle: 12, allSeeing: true });
    expect(parseReplayParams("?cycle=12&input=3")).not.toHaveProperty("cycle");
    expect(parseReplayParams("?cycle=x")).not.toHaveProperty("cycle");
    // A room's channel isn't followed (#654 follows a room), nor junk; with "only this player" on, no channel.
    expect(parseReplayParams("?channel=room-BRIDGE").channel).toBeNull();
    expect(parseReplayParams("?channel=pc-x").channel).toBeNull();
    expect(parseReplayParams("?channel=global&only=1")).toMatchObject({ only: true, channel: null });
    expect(parseReplayParams("?channel=botany").channel).toBe("botany");
  });
});

describe("keyboard", () => {
  const key = (k: string, mods: Partial<Record<"shiftKey" | "ctrlKey" | "altKey" | "metaKey", boolean>> = {}) =>
    transportKey({ key: k, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });

  it("binds arrows, Shift+arrows, PageUp/PageDown and Space, with no other modifier", () => {
    expect(["ArrowLeft", "ArrowRight", "PageUp", "PageDown", " "].map((k) => key(k))).toEqual(["stepBack", "stepForward", "cycleBack", "cycleForward", "playPause"]);
    expect(key("ArrowLeft", { shiftKey: true })).toBe("momentBack");
    expect(key("ArrowRight", { shiftKey: true })).toBe("momentForward");
    expect(key("ArrowRight", { ctrlKey: true })).toBeNull();
    expect(key("ArrowLeft", { altKey: true })).toBeNull();
    expect(key("Enter")).toBeNull();
  });

  // A stand-in element: `closest` matches when any selector in the list is one it is "inside".
  const inside = (...selectors: string[]) => ({
    closest: (list: string) => (list.split(",").some((s) => selectors.includes(s.trim())) ? ({} as Element) : null),
  });

  it("leaves keys to text fields, sliders, tabs and scroll areas, and Space to buttons", () => {
    for (const where of ["input", "textarea", "select", '[role="slider"]', '[role="tablist"]', ".scroll-viewport"]) {
      expect(ownsKey(inside(where), "ArrowLeft"), where).toBe(true);
    }
    expect(ownsKey(inside("button"), " ")).toBe(true);
    expect(ownsKey(inside("button"), "ArrowLeft")).toBe(false);
    expect(ownsKey(inside(), " ")).toBe(false);
    expect(ownsKey(null, " ")).toBe(false);
  });
});

describe("timeline", () => {
  // makeIndex: chunk n runs from n * 1000 to n * 1000 + 900; give each input a time 100 ms apart.
  const times = (n: number) => ({ at: Array.from({ length: 10 }, (_, i) => n * 1000 + i * 100) });
  const all = { 0: times(0), 1: times(1), 2: times(2) };

  it("spans the first input's time to the last's, idle stretches included", () => {
    expect(timeSpan(index)).toEqual({ start: 0, end: 2900 });
    expect(timeSpan(makeIndex(0))).toBeNull();
    expect(timeSpan(makeIndex(1))).toEqual({ start: 0, end: 900 });
  });

  it("puts a day notch where each day begins, the first at the start", () => {
    // Cycles 1..7 at 3 a day: days begin at cycles 4 and 7 (chunks 3 and 6).
    expect(dayStarts(makeIndex(7), { cyclesPerDay: 3 })).toEqual([
      { day: 1, at: 0 },
      { day: 2, at: 3000 },
      { day: 3, at: 6000 },
    ]);
    expect(dayStarts(makeIndex(0), { cyclesPerDay: 3 })).toEqual([]);
  });

  describe("the visible range (#804)", () => {
    const span = { start: 1_000_000, end: 11_000_000 };
    const mid = { start: 4_000_000, end: 6_000_000 };

    it("zooms around a place, which keeps its time", () => {
      expect(zoomWindow(mid, span, 0.5, 0.25)).toEqual({ start: 4_250_000, end: 5_250_000 });
      expect(zoomWindow(mid, span, 2, 0.5)).toEqual({ start: 3_000_000, end: 7_000_000 });
      // A pinch whose middle moved: the time that was at a quarter is now in the middle.
      expect(zoomWindow(mid, span, 0.5, 0.25, 0.5)).toEqual({ start: 4_000_000, end: 5_000_000 });
    });

    it("stops at a minute and at the whole game", () => {
      const close = zoomWindow(mid, span, 1e-9, 0.5);
      expect(close.end - close.start).toBe(60_000);
      expect(zoomWindow(mid, span, 1e9, 0.9)).toEqual(span);
      // A game shorter than a minute doesn't zoom at all.
      const short = { start: 0, end: 20_000 };
      expect(minWindow(short)).toBe(20_000);
      expect(zoomWindow(short, short, 0.5, 0.5)).toEqual(short);
    });

    it("pans and centres within the game", () => {
      expect(panWindow(mid, span, 500_000)).toEqual({ start: 4_500_000, end: 6_500_000 });
      expect(panWindow(mid, span, -1e9)).toEqual({ start: 1_000_000, end: 3_000_000 });
      expect(panWindow(mid, span, 1e9)).toEqual({ start: 9_000_000, end: 11_000_000 });
      expect(centerWindow(mid, span, 1_100_000)).toEqual({ start: 1_000_000, end: 3_000_000 });
    });

    it("follows a time only when it isn't in view", () => {
      expect(followWindow(mid, span, 6_000_000)).toBe(mid);
      expect(followWindow(mid, span, 8_000_000)).toEqual({ start: 7_000_000, end: 9_000_000 });
    });

    it("pulls only near the ends, harder the nearer", () => {
      expect(edgePull(0.5)).toBe(0);
      expect(edgePull(0)).toBe(-1);
      expect(edgePull(1)).toBe(1);
      expect(edgePull(0.975)).toBeCloseTo(0.5);
    });

    it("fits the day labels: none overlap or run off, and panning keeps the same ones", () => {
      const days = Array.from({ length: 10 }, (_, i) => ({ day: i + 1, at: i * 100 }));
      const whole = { start: 0, end: 1000 };
      // 30px a day, labels 40px and 8px apart: every other day.
      expect(fitLabels(days, whole, 300, 40, 8)).toEqual([
        { day: 1, left: 0 },
        { day: 3, left: 60 },
        { day: 5, left: 120 },
        { day: 7, left: 180 },
        { day: 9, left: 240 },
      ]);
      expect(fitLabels(days, whole, 1000, 40, 8).map((l) => l.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      for (let start = 0; start <= 500; start += 7) {
        const fit = fitLabels(days, { start, end: start + 500 }, 150, 40, 8);
        fit.forEach((l, i) => {
          expect(l.day % 2).toBe(1);
          expect(l.left).toBeGreaterThanOrEqual(i ? fit[i - 1]!.left + 48 : 0);
          expect(l.left + 40).toBeLessThanOrEqual(150);
        });
      }
      expect(fitLabels(days, whole, 0, 0, 8)).toEqual([]);
    });

    it("marks the cycles in view once they are far enough apart, but not a day's first", () => {
      const game = makeIndex(7);
      const days = dayStarts(game, { cyclesPerDay: 3 });
      expect(cycleNotches(game, days, { start: 0, end: 6900 }, 100)).toEqual([]);
      expect(cycleNotches(game, days, { start: 0, end: 6900 }, 700)).toEqual([1000, 2000, 4000, 5000]);
      expect(cycleNotches(game, days, { start: 1500, end: 4500 }, 100)).toEqual([2000, 4000]);
    });
  });

  it("finds the chunk on screen at a time, gaps belonging to the chunk before", () => {
    expect(chunkAtTime(index, -50)).toBe(0);
    expect(chunkAtTime(index, 950)).toBe(0);
    expect(chunkAtTime(index, 1000)).toBe(1);
    expect(chunkAtTime(index, 9999)).toBe(2);
  });

  it("maps a time to the last input at or before it", () => {
    expect(seqAtTime(index, all, 0)).toEqual({ seq: -1, exact: true });
    expect(seqAtTime(index, all, 150)).toEqual({ seq: 1, exact: true });
    expect(seqAtTime(index, all, 1200)).toEqual({ seq: 12, exact: true });
    // In the idle gap after chunk 1: its last input.
    expect(seqAtTime(index, all, 1950)).toEqual({ seq: 19, exact: true });
    expect(seqAtTime(index, all, 2900)).toEqual({ seq: 29, exact: true });
  });

  it("goes to an unloaded chunk's start, not exact, to load it first", () => {
    expect(seqAtTime(index, { 0: times(0) }, 2450)).toEqual({ seq: 20, exact: false });
  });

  it("glides linearly and holds at the end", () => {
    expect(glideAt(100, 300, 2000, 0)).toBe(100);
    expect(glideAt(100, 300, 2000, 1000)).toBe(200);
    expect(glideAt(100, 300, 2000, 5000)).toBe(300);
    expect(glideAt(100, 300, 0, 0)).toBe(300);
  });
});

describe("lineSeq", () => {
  // Chunk n holds inputs 10n..10n + 9 (makeIndex); log line 10n + i is written by input 10n + i.
  const frames = (n: number) =>
    Array.from({ length: 10 }, (_, i): HistoryFrame => {
      const log = Array.from({ length: n * 10 + i + 1 }, (_, id) => ({ id }));
      return { view: { cycle: n + 1, log, chat: [] } as unknown as FullView, build: null };
    });
  const loaded = (...ns: number[]) => Object.fromEntries(ns.map((n) => [n, { frames: frames(n) }]));

  it("finds the step that wrote a line in a loaded chunk", () => {
    expect(lineSeq(index, loaded(1, 2), "log", 25)).toEqual({ seq: 25 });
    expect(lineSeq(index, loaded(0), "log", 3)).toEqual({ seq: 3 });
  });

  it("loads the chunk before when a chunk's first frame already holds the line", () => {
    expect(lineSeq(index, loaded(1, 2), "log", 10)).toEqual({ load: 0 });
    expect(lineSeq(index, loaded(0, 1), "log", 10)).toEqual({ seq: 10 });
  });

  it("goes straight to the chunk a line's time falls in when a later chunk's first frame holds it", () => {
    expect(lineSeq(index, loaded(2), "log", 5, 50)).toEqual({ load: 0 });
    // A time past the chunk before still loads only that one.
    expect(lineSeq(index, loaded(2), "log", 5, 9999)).toEqual({ load: 1 });
  });

  it("loads an earlier chunk for a line no loaded chunk reaches, by its time when it has one", () => {
    expect(lineSeq(index, loaded(2), "log", 999)).toEqual({ load: 1 });
    expect(lineSeq(index, loaded(2), "log", 999, 50)).toEqual({ load: 0 });
    expect(lineSeq(index, loaded(0), "log", 999)).toBeNull();
  });
});
