// Recording and replaying games (decided 2026-10-14, docs/rules/rules-design.md
// "Replays"). A game is its setup plus the ordered inputs the server accepted;
// the rules are pure, so running the inputs again rebuilds every state.
// Every state change must go through applyInput, or it won't be in the record.

import type { GameClientMessage, RoomMessageType } from "./protocol.ts";
import { joinShip, leaveShip } from "./preselection.ts";
import { acknowledgeConversion, acknowledgeTransfer, renamePlayer } from "./mind.ts";
import { postAnnouncement, seeAnnouncement } from "./announcement.ts";
import { cancelMinigame, guessHangmanLetter, guessHangmanWord, scheduleMinigame, submitShipName, voteShipName } from "./minigames.ts";
import { applyKube } from "./kube.ts";
import { cheatRoomCheat, createGame, newCycle, setCheat, setRoleCheat, type ActionResult } from "./rules.ts";
import { clearQueue, dropQueues, queueAction, tick } from "./queue.ts";
import { settleSpots, walk } from "./spot.ts";
import { activeHackOn, spoofChat } from "./radioPiracy.ts";
import { createChannel, createThread, inviteToChannel, leaveChannel, renameChannel, sendChat, takeChatOutbox, toggleCheckbox } from "./chat.ts";
import { sharePlanet } from "./sharedPlanets.ts";
import { sharePlants } from "./sharedPlants.ts";
import { sharePilgred } from "./sharedPilgred.ts";
import { shareProjects } from "./sharedProjects.ts";
import { shareTrade } from "./sharedTrades.ts";
import { postPlan } from "./plans.ts";
import { renameItem } from "./rename.ts";
import { pruneReports } from "./reports.ts";
import { settleWatching } from "./watching.ts";
import { inactivate, seen } from "./inactivity.ts";
import { quarantine } from "./quarantine.ts";
import { retireGame } from "./victory.ts";
import type { ConfigOverrides, GameConfig, GameState, PlayerId, Role, Seat } from "./types.ts";
import type { CharacterId } from "./characters.ts";
import type { HistoryStep } from "./viewHistory.ts";

/** What createGame needed, plus which rules produced the game. */
export interface GameSetup {
  seats: Seat[];
  /** The config at launch. A live game resolves its config again on each load, so it can drift from this. */
  config: GameConfig;
  /** What the launch asked for, which `config` was resolved from (provenance only). Missing on older games. */
  overrides?: ConfigOverrides;
  seed: number;
  /** The NPCs' own seed (npcs.ts), drawn apart from `seed` so a drone's name says nothing of it. Missing on older games. */
  npcSeed?: number;
  /**
   * Build of the rules that ran this game (a commit hash in production, "dev"
   * locally). Replaying under other rules can diverge; checking out this
   * commit rebuilds the game exactly.
   */
  rulesVersion: string;
  /** Testing only: seats whose role was forced from the lobby (needs ALLOW_CHEATS). */
  forcedRoles?: Record<PlayerId, Role>;
  /** The cycle of day 1 the ship launched in, from the UTC clock (#24). 1 if left out. */
  startCycle?: number;
  /** Server time it launched (ms), which stamps the first log lines. Missing on older games. */
  launchedAt?: number;
  /** The lineup its lobby drew before anyone picked (lineup.ts). Missing on older games and single player: rolled from `seed`. */
  lineup?: CharacterId[];
}

/** One entry of the server's record: an input and the server time it was accepted (ms). */
export interface RecordedInput {
  at: number;
  input: Input;
  /** The text as typed, when moderation changed it. Moderators only. */
  raw?: string;
  /**
   * A `chat` input's message id (`ChatMessage.id`), so a report can cite it after the message's page has left the
   * state (#355) or its private channel is gone (#292). Ids are never reused. Missing on older games.
   */
  chatId?: number;
  /** The input's change to the full view, for the replay (#335, viewHistory.ts). Missing on older games. */
  history?: HistoryStep;
}

/**
 * One accepted change to the game. Chat and channel names hold the text after
 * moderation, which is what the rules saw. An action carries the server time
 * it arrived (`at`), and `tick` is the server saying time has reached `at`
 * (queue.ts); the rules read no clock of their own. `cycle` is the server's
 * clock passing a cycle boundary at `at` (#24). Other server-driven inputs (scheduled
 * plans) will join this union without a `by`.
 */
export type Input =
  // Never the model key messages (BYOK): every input is recorded, and a key must never be stored. Nor the Leave ship
  // message itself, which the server turns into a `leave` input, nor a chat page request (read-only), nor a
  // private note (#503), which lives in the room's storage and never in the record.
  | (Exclude<GameClientMessage, { type: "action" | RoomMessageType }> & { by: PlayerId })
  | (Extract<GameClientMessage, { type: "action" }> & { by: PlayerId; at: number })
  | { type: "tick"; at: number }
  // `seen`: the bodies connected as the cycle ends (#607), marked seen at `at` before it ends, in the same input.
  // `doubled` (on `cycle` and `join`, #689): the seats with two tickets in the Mush draw, attached by the server only to
  // an input that selects (`selectsMush`). Server-only: the rules never store it.
  | { type: "cycle"; at: number; seen?: PlayerId[]; doubled?: PlayerId[] }
  | { type: "join"; seat: Seat; doubled?: PlayerId[] }
  // The server: this seat's player leaves the ship during pre-selection, leaving the body unclaimed (#529).
  | { type: "leave"; player: PlayerId }
  // The server: these bodies are connected now (inactivity.ts, #145).
  | { type: "seen"; players: PlayerId[]; at: number }
  // The server: this body's player goes inactive at once (a banned account, #23). Nothing sends it until bans exist.
  | { type: "inactivate"; player: PlayerId }
  // The server: a moderator kicked this body's player (#616). `GameRoom.kick` sends it (#659).
  | { type: "quarantine"; player: PlayerId }
  // The server: a moderator reset this seat's player's name (#658). Renames the body the seat plays now.
  | { type: "renamePlayer"; player: PlayerId; name: string }
  // The server: a restart dropped every action under way and queued (#384), as the load did.
  | { type: "dropQueues" }
  // The server: an admin force-ended the ship (#353). No winner, no role reveal; recorded for moderator replay only.
  | { type: "retire" };

export function startGame(setup: GameSetup): GameState {
  return settleSpots(createGame(setup.seats, setup.config, setup.seed, setup.forcedRoles, setup.startCycle, setup.npcSeed, setup.lineup));
}

/** The single entry point for changing a game. */
export function applyInput(state: GameState, input: Input): ActionResult {
  const result = applyInputOnly(state, input);
  // Reports last until their problem is fixed, however it got fixed (reports.ts, #444).
  // A Watchman's watching ends when they left their room or a camera went, however that happened (watching.ts, #713).
  // Bodies, drones and hostiles get their cells last, wherever the input left them (spot.ts, #800).
  return result.ok ? { ok: true, state: settleSpots(settleWatching(pruneReports(result.state))) } : result;
}

function applyInputOnly(state: GameState, input: Input): ActionResult {
  switch (input.type) {
    case "action":
      return queueAction(state, input.by, input.action, input.at);
    case "clearQueue":
      return clearQueue(state, input.by);
    case "acknowledgeTransfer":
      return acknowledgeTransfer(state, input.by);
    case "acknowledgeConversion":
      return acknowledgeConversion(state, input.by);
    case "seeAnnouncement":
      return seeAnnouncement(state, input.by, input.id);
    case "announce":
      return postAnnouncement(state, input.by, input.text, input.source);
    case "scheduleMinigame":
      return scheduleMinigame(state, input.by, input.minigame, input.word);
    case "cancelMinigame":
      return cancelMinigame(state, input.by);
    case "submitShipName":
      return submitShipName(state, input.by, input.name);
    case "voteShipName":
      return voteShipName(state, input.by, input.picks);
    case "hangmanLetter":
      return guessHangmanLetter(state, input.by, input.letter);
    case "hangmanWord":
      return guessHangmanWord(state, input.by, input.word);
    case "tick":
      return tick(state, input.at);
    case "cycle":
      return newCycle(state, input.at, input.seen, input.doubled);
    case "join":
      return joinShip(state, input.seat, input.doubled);
    case "leave":
      return leaveShip(state, input.player);
    case "seen":
      return seen(state, input.players, input.at);
    case "inactivate":
      return inactivate(state, input.player);
    case "quarantine":
      return quarantine(state, input.player);
    case "renamePlayer":
      return renamePlayer(state, input.player, input.name);
    case "dropQueues":
      return dropQueues(state);
    case "retire":
      return retireGame(state);
    case "chat":
      if (input.as !== undefined) return activeHackOn(state, input.by, input.as) ? spoofChat(state, input.by, input.channel, input.text) : { ok: false, error: "cant_post" };
      return sendChat(state, input.by, input.channel, input.text);
    case "toggleCheckbox":
      return toggleCheckbox(state, input.by, input.channel, input.seq, input.line);
    case "createChannel":
      return createChannel(state, input.by, input.name, input.members);
    case "createThread":
      return createThread(state, input.by, input.name, input.from, input.text);
    case "sharePlanet":
      return sharePlanet(state, input.by, input.planet, input.sectors, input.text);
    case "sharePlants":
      return sharePlants(state, input.by, input.plants, input.text);
    case "sharePilgred":
      return sharePilgred(state, input.by, input.percent, input.text);
    case "shareProjects":
      return shareProjects(state, input.by);
    case "shareTrade":
      return shareTrade(state, input.by, input.signal);
    case "invite":
      return inviteToChannel(state, input.by, input.channel, input.player);
    case "leaveChannel":
      return leaveChannel(state, input.by, input.channel);
    case "renameChannel":
      return renameChannel(state, input.by, input.channel, input.name);
    case "postPlan":
      return postPlan(state, input.by, input.plan);
    case "renameItem":
      return renameItem(state, input.by, input.item, input.name);
    case "cheat":
      return setCheat(state, input.by, input.cheat, input.on);
    case "walk":
      return walk(state, input.by, input.x, input.y, input.sitting, input.behind, input.facing);
    case "roleCheat":
      return setRoleCheat(state, input.by, input.role);
    case "cheatRoom":
      return cheatRoomCheat(state, input.by);
    case "kube":
      return applyKube(state, input.by, input.op, input.arg);
  }
}

/**
 * Rebuilds a game from its record. Every recorded input was accepted when it
 * happened, so a rejection here means the rules aren't the ones that ran the
 * game (or aren't deterministic), and the replay can't be trusted.
 */
export function replayGame(setup: GameSetup, inputs: readonly Input[]): GameState {
  let state = startGame(setup);
  for (const [i, input] of inputs.entries()) {
    const result = applyInput(state, input);
    if (!result.ok) throw new Error(`Replay diverged at input ${i} (${input.type}): ${result.error}`);
    state = result.state;
    // The server stores sealed pages and empties the outbox after every input; a replay does the same.
    takeChatOutbox(state);
  }
  return state;
}

/**
 * Gives the log and chat entries the rules just appended the server time `at`.
 * The rules have no clock, so the server stamps each new state, and a rebuild
 * stamps it the same way. Both lists only grow at the end, so walk back until
 * we reach one already stamped. Changes `state` in place.
 *
 * `input` is the position in the record of the input just applied (-1 for the launch), stamped the same way on the
 * moments the end screen's graph links to the replay (#912) and on the key moments (#913). Without it they stay unlinked.
 */
export function stampEntries(state: GameState, at: number, input?: number): GameState {
  const moments = state.humansLeft?.moments ?? [];
  if (input !== undefined) for (let i = moments.length - 1; i >= 0 && moments[i]!.input === undefined; i--) moments[i]!.input = input;
  for (const list of [state.log, state.chat]) {
    for (let i = list.length - 1; i >= 0 && list[i]!.at === undefined; i--) list[i]!.at = at;
  }
  const key = state.keyMoments ?? [];
  for (let i = key.length - 1; i >= 0 && key[i]!.at === undefined; i--) {
    key[i]!.at = at;
    if (input !== undefined) key[i]!.input = input;
  }
  // A page sealed by the input that filled it (a burst of system messages) holds copies the walk above didn't reach.
  for (const page of state.chatOutbox.sealed) for (const m of page.messages) m.at ??= at;
  return state;
}

/**
 * Rebuilds the exact state the server stored, timestamps included, from its record (#167). Exact only if neither the
 * rules code nor `DEFAULT_CONFIG` changed while the game was live: a live game resolves its config again on each load.
 */
export function rebuildGame(setup: GameSetup, record: readonly RecordedInput[]): GameState {
  let state = stampEntries(startGame(setup), setup.launchedAt ?? 0, -1);
  for (const [i, { at, input }] of record.entries()) {
    const result = applyInput(state, input);
    if (!result.ok) throw new Error(`Rebuild diverged at input ${i} (${input.type}): ${result.error}`);
    state = stampEntries(result.state, at, i);
    takeChatOutbox(state);
  }
  return state;
}
