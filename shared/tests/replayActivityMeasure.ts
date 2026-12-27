// The measured accuracy check for stepActivity (replayView.ts): a seeded random game is recorded the way the server
// records one, and every step's attributed seats are compared with the input that made it. Each game runs in its own
// test file (replayActivity.*.test.ts) so the two long games run in parallel.
import { expect } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { fullViewFor, seatStarts, type FullView, type SeatStarts } from "../src/fullView.ts";
import { applyInput, stampEntries, startGame, type GameSetup, type Input } from "../src/replay.ts";
import { chunkHistory } from "../src/replayChunks.ts";
import { stepActivity, type StepActivity } from "../src/replayView.ts";
import { STATE_VERSION } from "../src/normalizeState.ts";
import { historyStep, rebuildHistory, type BuildStamp, type HistoryStep } from "../src/viewHistory.ts";
import type { GameState, PlayerId } from "../src/types.ts";
import { play, seat } from "./randomGame.ts";

const BUILD: BuildStamp = { stateVersion: STATE_VERSION, rulesVersion: "test" };

/** Inputs that cannot be attributed to a seat from `FullView` alone (no actor field on the resulting state). */
const UNATTRIBUTABLE_INPUTS = new Set<Input["type"]>(["invite", "toggleCheckbox", "renameChannel", "renameItem", "cancelMinigame"]);

/** Inputs deliberately excluded from seat activity (server/cycle/ready/UI-only). */
const EXCLUDED_INPUTS = new Set<Input["type"]>([
  "cycle",
  "seen",
  "inactivate",
  "quarantine",
  "dropQueues",
  "retire",
  "acknowledgeTransfer",
  "acknowledgeConversion",
  "seeAnnouncement",
]);

/** Records a random game with its inputs, pre-step states, chunked history frames, and per-step activity. */
function recordAndMeasure(steps: number, seed: number, from: GameSetup) {
  const { record } = play(steps, seed, from);
  let state = startGame(from);
  let starts: SeatStarts | null = state.preselection ? null : seatStarts(state);
  const launch = fullViewFor(state, starts);
  let prev: FullView | null = null;
  let before = launch;
  const preStates: GameState[] = [];
  const postStates: GameState[] = [];
  const history = record.map(({ at, input }, i) => {
    preStates.push(state);
    const result = applyInput(state, input);
    if (!result.ok) throw new Error(result.error);
    state = stampEntries(result.state, at);
    if (!state.preselection) starts ??= seatStarts(state);
    const next = fullViewFor(state, starts);
    const loaded = before;
    const step = JSON.parse(
      JSON.stringify(historyStep(i % 400 === 211 ? null : prev, () => loaded, next, input.type === "cycle", BUILD)),
    ) as HistoryStep;
    postStates.push(state);
    prev = before = next;
    return { at, history: step };
  });
  const chunks = chunkHistory(history);
  const loaded = chunks.map((chunk, n, all) => {
    const frames = rebuildHistory(chunk.entries.map((e) => e.history));
    const prevChunk = n === 0 ? undefined : rebuildHistory(all[n - 1]!.entries.map((e) => e.history)).at(-1)!.view;
    return { chunk, frames, before: prevChunk };
  });
  const activities: StepActivity[] = loaded.flatMap(({ chunk, frames, before: b }) => stepActivity(frames, chunk.info.firstInput, b, chunk.info.from));
  return { record, preStates, postStates, loaded, activities };
}

/** Expected acting seats for a recorded input, given pre-step and post-step states. */
function expectedSeats(input: Input, pre: GameState, post: GameState): PlayerId[] | "unattributable" {
  if (UNATTRIBUTABLE_INPUTS.has(input.type)) return "unattributable";
  if (EXCLUDED_INPUTS.has(input.type)) return [];
  if (input.type === "action") {
    if (input.action.type === "ready") return [];
    if (input.action.type === "expo_plan") {
      // Setting the plan you already have (a random game's candidates do) changes nothing, so no frame can show it.
      const plans = (s: GameState) => JSON.stringify(s.players.find((p) => p.id === input.by)?.expoPlans);
      if (plans(pre) === plans(post)) return "unattributable";
    }
    const mind = pre.players.find((p) => p.id === input.by)?.mind ?? input.by;
    return [mind];
  }
  if (input.type === "tick") {
    // Players whose `current` bar was due and actually ran (not cleared by an earlier death/coma/throw_out in the same tick).
    const due = pre.players.filter((p) => p.current !== null && p.current.until <= input.at);
    const ran: PlayerId[] = [];
    for (const p of due) {
      const after = post.players.find((o) => o.id === p.id);
      if (!after) continue;
      const clearedByDeath = p.alive && !after.alive && !post.log.slice(pre.log.length).some((e) => e.actor === p.id);
      if (clearedByDeath) continue;
      ran.push(p.mind);
    }
    return [...new Set(ran)].sort();
  }
  if (input.type === "join") {
    return [input.seat.id];
  }
  if (input.type === "leave") {
    const mind = pre.players.find((p) => p.id === input.player)?.mind ?? input.player;
    return [mind];
  }
  // All remaining inputs carry `by`.
  const mind = pre.players.find((p) => p.id === input.by)?.mind ?? input.by;
  return [mind];
}

export const bigSetup: GameSetup = {
  seats: Array.from({ length: 16 }, (_, i) => seat(i)),
  config: { ...DEFAULT_CONFIG, manualCycles: true },
  seed: 335,
  rulesVersion: "test",
};

/** Plays `steps` inputs of a seeded game from `setup` and expects every attributable step to name the seats that acted. */
export function expectActivityMatches(setup: GameSetup, steps: number, seed: number): void {
  const { record, preStates, postStates, activities } = recordAndMeasure(steps, seed, setup);
  expect(activities.length).toBe(record.length);
  expect(activities.map((a) => a.step)).toEqual(record.map((_, i) => i));

  const mismatches: { step: number; type: string; action?: string; expected: PlayerId[]; actual: readonly PlayerId[] }[] = [];
  let attributed = 0;
  let skippedUnattributable = 0;
  for (let i = 0; i < record.length; i++) {
    const input = record[i]!.input;
    const expected = expectedSeats(input, preStates[i]!, postStates[i]!);
    if (expected === "unattributable") {
      skippedUnattributable++;
      continue;
    }
    const actual = [...activities[i]!.seats].sort();
    const expSorted = [...expected].sort();
    if (expSorted.length > 0) attributed++;
    if (JSON.stringify(actual) !== JSON.stringify(expSorted)) {
      mismatches.push({
        step: i,
        type: input.type,
        ...(input.type === "action" && { action: input.action.type }),
        expected: expSorted,
        actual,
      });
    }
  }
  expect(attributed).toBeGreaterThan(100);
  expect(skippedUnattributable).toBeGreaterThan(0);
  expect(mismatches).toEqual([]);
}
