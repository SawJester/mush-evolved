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
  createChannel,
  createGame,
  createThread,
  DEFAULT_CONFIG,
  endGame,
  type GameState,
  killPlayer,
  type PlayerId,
  type PlayerView,
  fullViewFor,
  publicSpectatorView,
  seatStarts,
  pushChat,
  roomChannel,
  sendChat,
  setRoleCheat,
  stampEntries,
  viewFor,
} from "@mush2/shared";
import { CHANNEL_NAME, NOW, type Viewer, THREAD_NAME } from "./screens.ts";

const SEED = 1;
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
