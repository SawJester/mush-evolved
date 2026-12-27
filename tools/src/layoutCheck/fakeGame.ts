// The made-up game `npm run layout-check` opens its screens on: always the same, with a full crew and enough chat, threads
// and channels to fill each tab. Built with the rules' own functions, so it follows changes to the state's shape.
// All text is plain filler. Load it through Vite (`runnerImport`) or Vitest: plain Node refuses the shared package's JSON imports.

import {
  type ActionResult,
  applyAction,
  baseLineup,
  CAMERA_EQUIPMENT,
  cameraEquipmentId,
  type ChannelId,
  chunkHistory,
  recordPublicMoment,
  createChannel,
  createGame,
  createThread,
  DEFAULT_CONFIG,
  endGame,
  type GameState,
  HISTORY_VERSION,
  type HistoryStep,
  killPlayer,
  type PlayerId,
  type PlayerView,
  fullViewFor,
  publicSpectatorView,
  replayIndex,
  STATE_VERSION,
  seatStarts,
  pushChat,
  roomChannel,
  sendChat,
  setRoleCheat,
  stampEntries,
  viewFor,
} from "@mush2/shared";
import type { FakeReplay } from "./fakeSite.ts";
import { CHANNEL_NAME, NOW, REPLAY_ID, type Viewer, THREAD_NAME } from "./screens.ts";

const SEED = 1;
const DAY = 24 * 60 * 60_000;
/** Everyone starts here: it has people, a terminal (TERMINAL), equipment and doors. */
const ROOM = "LABORATORY";

const LINES = [
  "Short line.",
  "A longer filler line, long enough to wrap onto a second row on a phone and in the narrow desktop panel.",
  "A line with one very long word: fillerfillerfillerfillerfillerfillerfillerfillerfillerfiller.",
  "- [ ] first filler task\n- [x] second filler task",
];

const HUMAN: PlayerId = "p0";
const MUSH: PlayerId = "p1";
const DEAD: PlayerId = "p2";

function ok(result: ActionResult): GameState {
  if (!result.ok) throw new Error(`The made-up game was refused an input: ${result.error}`);
  return result.state;
}

function build(): GameState {
  const seats = baseLineup(DEFAULT_CONFIG).slice(0, 16).map((character, i) => ({ id: `p${i}`, name: `Player ${i}`, character, isBot: false }));
  let state = createGame(seats, { ...DEFAULT_CONFIG, mushCount: 1 }, SEED, { [MUSH]: "mush", [HUMAN]: "human", [DEAD]: "human" });
  for (const p of state.players.slice(0, 6)) p.room = ROOM;
  // The lines a chat channel gets, from the first few players in turn.
  const fill = (channel: ChannelId, from: readonly PlayerId[], count: number) => {
    for (let i = 0; i < count; i++) state = ok(sendChat(state, from[i % from.length]!, channel, LINES[i % LINES.length]!));
  };
  fill("global", [HUMAN, MUSH, "p3", "p4"], 12);
  fill(roomChannel(ROOM), [HUMAN, "p3"], 4);
  fill("mush", [MUSH], 4);
  state = ok(createThread(state, HUMAN, THREAD_NAME, undefined, LINES[1]));
  state = ok(createThread(state, "p3", "Filler", undefined, LINES[0]));
  fill(state.threads[0]!.id, [HUMAN, "p3"], 6);
  state = ok(createChannel(state, HUMAN, CHANNEL_NAME, ["p3", "p4"]));
  fill(state.channels[0]!.id, [HUMAN, "p3"], 6);
  killPlayer(state, state.players.find((p) => p.id === DEAD)!, "burnt");
  for (let i = 0; i < 4; i++) pushChat(state, "graveyard", { from: DEAD, isBot: false, text: LINES[i]! });
  // The server stamps the time on each line; the rules have no clock.
  for (const line of [...state.chat, ...state.log]) line.at = NOW - 10 * 60_000;
  return state;
}

/** The human as a Watchman (#713) with cameras in every room, one broken; and watching one with people and chat in it. */
function cameras(from: GameState): { watchman: PlayerView; watching: PlayerView } {
  const state = structuredClone(from);
  const away = "REFECTORY";
  state.players.find((p) => p.id === HUMAN)!.skills = ["watchman"];
  for (const id of ["p6", "p7"]) state.players.find((p) => p.id === id)!.room = away;
  for (const room of Object.keys(state.config.rooms)) {
    const here = (state.equipment[room] ??= []);
    if (!here.some((e) => e.type === CAMERA_EQUIPMENT)) here.push({ id: cameraEquipmentId(room), type: CAMERA_EQUIPMENT });
    if (room === "COMMAND_CENTER") here.find((e) => e.type === CAMERA_EQUIPMENT)!.broken = true;
  }
  let on = ok(applyAction(state, HUMAN, { type: "watch", room: away }));
  for (const by of ["p6", HUMAN, "p7", HUMAN]) on = ok(sendChat(on, by, roomChannel(away), LINES[1]!));
  for (const line of on.chat) line.at ??= NOW - 5 * 60_000;
  return { watchman: viewFor(state, HUMAN), watching: viewFor(on, HUMAN) };
}

/** The human at NERON's core, with no project session open, and in one two people have contributed to. */
function projects(from: GameState): { projects: PlayerView; session: PlayerView } {
  const state = structuredClone(from);
  for (const p of state.players) if (p.id === HUMAN || p.id === "p3") p.room = "NEXUS_ROOM";
  const work = { equipment: "NEXUS_ROOM:NERON_CORE", project: state.projectDeck[0]! };
  let on = ok(applyAction(state, HUMAN, { type: "start_project_session", ...work }));
  for (const by of [HUMAN, "p3", HUMAN]) on = ok(applyAction(on, by, { type: "project", ...work }));
  return { projects: viewFor(state, HUMAN), session: viewFor(on, HUMAN) };
}

/** The ship six days later, brought back to Sol: humans lost singly, several in one step, and close together in one cycle. */
function ended(from: GameState): PlayerView {
  let state = structuredClone(from);
  const role = (id: PlayerId, to: "mush" | "human") => {
    state = ok(setRoleCheat(state, id, to));
  };
  const at = (id: PlayerId) => state.players.find((p) => p.id === id)!;
  const steps: [cycle: number, () => void][] = [
    [6, () => role("p3", "mush")],
    [13, () => killPlayer(state, at("p4"), "burnt")],
    [13, () => killPlayer(state, at("p5"), "burnt")],
    [13, () => role("p6", "mush")],
    [21, () => role("p6", "human")],
    [
      30,
      () => {
        for (const id of ["p7", "p8", "p9", "p10"]) killPlayer(state, at(id), "asphyxia");
      },
    ],
    [31, () => killPlayer(state, at("p11"), "injury")],
  ];
  for (const [i, [cycle, happens]] of steps.entries()) {
    state.cycle = cycle;
    happens();
    stampEntries(state, NOW, 100 + i);
  }
  state.cycle = 45;
  endGame(state, "humans", "sol");
  return viewFor(state, HUMAN);
}

export function fakeViews(): Record<Viewer, PlayerView> {
  const state = build();
  return { ...cameras(state), ...projects(state), ended: ended(state), human: viewFor(state, HUMAN), mush: viewFor(state, MUSH), dead: viewFor(state, DEAD), spectator: publicSpectatorView(fullViewFor(state, seatStarts(state)), ROOM)! };
}

/** A replay of that ship: a day a chunk, each one step, with key moments of every group, some close together. */
export function fakeReplay(): FakeReplay {
  let state = stampEntries(build(), NOW - 7 * DAY, -1);
  const starts = seatStarts(state);
  const record: { at: number; history: HistoryStep }[] = [];
  const act = [
    () => (state = ok(setRoleCheat(state, "p3", "mush"))),
    () => killPlayer(state, state.players.find((p) => p.id === "p4")!, "burnt"),
    () => (state = ok(setRoleCheat(state, "p3", "human"))),
    () => recordPublicMoment(state, "projectDone", { project: state.projectDeck[0]! }),
    () => killPlayer(state, state.players.find((p) => p.id === "p5")!, "injury"),
    () => (state = ok(setRoleCheat(state, "p6", "mush"))),
  ];
  act.forEach((run, i) => {
    state = structuredClone(state);
    state.cycle += 8;
    run();
    // The last two are an hour apart, so they share a notch.
    const at = NOW - 6 * DAY + Math.min(i, 4) * DAY + (i > 4 ? DAY / 24 : 0);
    stampEntries(state, at, i);
    record.push({ at, history: { v: HISTORY_VERSION, full: fullViewFor(state, starts), build: { rulesVersion: "test", stateVersion: STATE_VERSION } } });
  });
  const chunks = chunkHistory(record);
  return {
    index: replayIndex({ roomId: REPLAY_ID, rulesVersion: "test", endedAt: NOW, starts, moments: state.keyMoments }, chunks.map((c) => c.info)),
    chunks: chunks.map((c) => c.entries),
  };
}
