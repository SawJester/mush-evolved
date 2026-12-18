// View history (#384): every step's full view rebuilt from stored steps, and build stamps. Split from replay.test.ts
// so its long random game runs in parallel with the others.
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { startGame } from "../src/replay.ts";
import { fullViewFor, seatStarts, type FullView, type SeatStarts } from "../src/fullView.ts";
import { HISTORY_VERSION, HistoryError, historyStep, readFrame, rebuildHistory, type BuildStamp, type HistoryStep } from "../src/viewHistory.ts";
import { MIN_STATE_VERSION, normalizeFullView, STATE_VERSION } from "../src/normalizeState.ts";
import type { GameState } from "../src/types.ts";
import { play, seedsFrom, replayGames } from "./randomGame.ts";

/** The build the tests record history as. */
const BUILD: BuildStamp = { stateVersion: STATE_VERSION, rulesVersion: "test" };

describe("view history", () => {
  it("rebuilds the full view at every step of a random game from its stored steps, through JSON", () => {
    for (const [from, steps, seed] of replayGames()) {
      let starts: SeatStarts | null = null;
      let prev: FullView | null = null;
      let before = fullViewFor(startGame(from), null);
      const views: FullView[] = [];
      const history: HistoryStep[] = [];
      let i = 0;
      play(steps, seed, from, (s) => {
        if (starts === null && !s.preselection) starts = seatStarts(s);
        const next = fullViewFor(s, starts);
        // A room restart every 100 inputs, and a full copy every 50, as a cycle would.
        const restarted = i % 100 === 37;
        const loaded = before;
        history.push(JSON.parse(JSON.stringify(historyStep(restarted ? null : prev, () => loaded, next, i % 50 === 0, BUILD))) as HistoryStep);
        views.push(next);
        prev = before = next;
        i++;
      });
      const frames = rebuildHistory(history);
      expect(frames).toHaveLength(views.length);
      frames.forEach(({ view }, n) => {
        if (!isDeepStrictEqual(view, views[n]) && !isDeepStrictEqual(JSON.parse(JSON.stringify(view)), JSON.parse(JSON.stringify(views[n])))) {
          expect(view, `step ${n}`).toEqual(views[n]);
        }
      });
    }
  }, 20_000 * seedsFrom(1).length);

  it("stamps the build on every copy, and each frame carries the stamp of the copy it continues from (#384)", () => {
    const [a, b, c] = [play(5, 2).state, play(10, 2).state, play(15, 2).state].map((s) => fullViewFor(s, null)) as [FullView, FullView, FullView];
    const older: BuildStamp = { stateVersion: STATE_VERSION, rulesVersion: "old" };
    const full = historyStep(null, () => a, a, true, older);
    const change = historyStep(a, () => a, b, false, older);
    const base = historyStep(null, () => b, c, false, BUILD);
    expect(full).toMatchObject({ full: a, build: older });
    expect(change).not.toHaveProperty("build");
    expect(base).toMatchObject({ base: b, build: BUILD });
    expect(rebuildHistory([full, change, base]).map((f) => f.build)).toEqual([older, older, BUILD]);
    // Copies recorded before stamps existed.
    const { build: _f, ...unstampedFull } = full as { v: number; full: FullView; build?: BuildStamp };
    const { build: _b, ...unstampedBase } = base as { v: number; base: FullView; build?: BuildStamp };
    expect(rebuildHistory([unstampedFull, change, unstampedBase]).map((f) => f.build)).toEqual([null, null, null]);
  });

  it("reads a frame in this build's shape, once, without changing it (#384)", () => {
    const view = JSON.parse(JSON.stringify(fullViewFor(play(40, 3).state, null))) as FullView;
    const before = JSON.parse(JSON.stringify(view)) as FullView;
    const read = readFrame({ view, build: BUILD });
    expect(read).toEqual(normalizeFullView(view));
    expect(readFrame({ view, build: BUILD })).toBe(read);
    expect(view).toEqual(before);
    // A frame recorded before stamps is read as the oldest version this build reads.
    const unstamped = JSON.parse(JSON.stringify(view)) as FullView;
    expect(readFrame({ view: unstamped, build: null })).toEqual(read);
    expect(MIN_STATE_VERSION).toBeLessThanOrEqual(STATE_VERSION);
  });

  it("turns a frame this build can't read into a HistoryError: too new, or a shape the normalizers reject (#384)", () => {
    const view = fullViewFor(play(5, 2).state, null);
    expect(() => readFrame({ view, build: { stateVersion: STATE_VERSION + 1, rulesVersion: "next" } })).toThrow(HistoryError);
    const { players: _players, ...broken } = view;
    expect(() => readFrame({ view: broken as FullView, build: BUILD })).toThrow(/FullView|GameState|players/);
    expect(() => readFrame({ view: broken as FullView, build: BUILD })).toThrow(HistoryError);
  });

  it("refuses a history in another format version, or a change with nothing before it", () => {
    const { state } = play(5, 2);
    const full = fullViewFor(state, null);
    expect(() => rebuildHistory([{ v: HISTORY_VERSION + 1, full }])).toThrow(HistoryError);
    expect(() => rebuildHistory([{ diff: { k: "s", v: full } }])).toThrow(HistoryError);
  });
});
