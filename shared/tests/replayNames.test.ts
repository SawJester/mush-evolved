import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { withCrewNames } from "../src/finishedGames.ts";
import { type FullView, fullViewFor } from "../src/fullView.ts";
import type { CrewReveal } from "../src/types.ts";
import { blankStepNames } from "../src/replayNames.ts";
import { createGame } from "../src/rules.ts";
import { type HistoryStep, rebuildHistory } from "../src/viewHistory.ts";
import { diffView } from "../src/viewDiff.ts";

const seat = (i: number, character: "chun" | "hua" | "ian") => ({ id: `p${i}`, name: `Name ${i}`, isBot: false, character });

/** The full view as it was recorded before #968: with each player's name. */
function namedView(names: string[]): FullView {
  const game = createGame([seat(0, "chun"), seat(1, "hua"), seat(2, "ian")], { ...DEFAULT_CONFIG, mushCount: 1 }, 7);
  const full = fullViewFor(game, null);
  const players = full.players.slice(0, names.length).map((p, i) => ({ ...p, name: names[i]! }));
  return { ...full, players };
}

const withoutNames = (view: FullView) => ({ ...view, players: view.players.map((p) => ({ ...p, name: "" })) });

describe("replay names (#968)", () => {
  it("withCrewNames names each body by the seat playing it, and leaves out a name it doesn't know", () => {
    const crew = [{ id: "p0", name: null }, { id: "p1", name: null }] as unknown as CrewReveal[];
    // p1's mind is in body p0, and p0's in body p1.
    const bodies = [{ id: "p0", mind: "p1" }, { id: "p1", mind: "p0" }];
    expect(withCrewNames(crew, bodies, { p1: { name: "Bob" } })).toEqual([{ id: "p0", name: "Bob" }, { id: "p1" }]);
    expect(withCrewNames(crew, bodies, {})).toEqual([{ id: "p0" }, { id: "p1" }]);
  });

  it("fullViewFor leaves every name blank, and the state's as it was", () => {
    const game = createGame([seat(0, "chun"), seat(1, "hua"), seat(2, "ian")], { ...DEFAULT_CONFIG, mushCount: 1 }, 7);
    expect(fullViewFor(game, null).players.map((p) => p.name)).toEqual(["", "", ""]);
    expect(game.players.map((p) => p.name)).toEqual(["Name 0", "Name 1", "Name 2"]);
  });

  it("blankStepNames cleans copies, joins, a takeover and a whole new list, and rebuilds the same views without names", () => {
    const one = namedView(["Name 0"]);
    const joined = namedView(["Name 0", "Name 1"]);
    const takenOver = namedView(["Name 0", "Name taken"]);
    const replaced = { ...namedView(["Name reset 0", "Name reset 1"]), cycle: 9 };
    const change = (a: FullView, b: FullView): HistoryStep => ({ diff: diffView(a, b)! });
    const steps: HistoryStep[] = [
      { v: 1, base: one, diff: diffView(one, joined)! },
      change(joined, takenOver),
      change(takenOver, replaced),
      { diff: { k: "o", c: { players: { k: "s", v: joined.players } } } },
      { v: 1, full: takenOver },
      {},
    ];
    const cleaned = steps.map(blankStepNames);
    expect(JSON.stringify(cleaned)).not.toMatch(/"Name /);
    const views = rebuildHistory(steps).map((f) => withoutNames(f.view));
    expect(rebuildHistory(cleaned).map((f) => f.view)).toEqual(views);
  });
});
