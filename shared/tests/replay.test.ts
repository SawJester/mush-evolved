import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { rebuildGame, replayGame, type Input } from "../src/replay.ts";
import { swapMinds } from "../src/mind.ts";
import { viewFor } from "../src/rules.ts";
import { fullViewFor, perspective, seatStarts, type FullView, type SeatStarts } from "../src/fullView.ts";
import { applyDiff, diffView, type ViewDiff } from "../src/viewDiff.ts";
import { HistoryError } from "../src/viewHistory.ts";
import type { GameState, PlayerView, SeatView } from "../src/types.ts";
import { play, preselectionSetup, seedsFrom, setup, slowRun, replayGames } from "./randomGame.ts";

describe("replay", () => {
  // CI only (npm run test:slow): it plays a 2,000-input game and replays it, about 3s a seed alone, and timed out under
  // verify's full-suite load. The cheaper replay checks below still run everywhere.
  it.runIf(slowRun)("rebuilds the same game from the setup and the stored inputs", () => {
    for (const seed of seedsFrom(1)) {
      const { state, record } = play(2000, seed);
      const inputs = record.map((r) => r.input);
      expect(state.cycle, "the game got past a day").toBeGreaterThan(DEFAULT_CONFIG.cyclesPerDay);
      // Every input type the rules take, but cheats (cheats.test.ts), pre-selection's join (below), quarantine (quarantine.test.ts: a kill reshapes the seeded games), createThread and sharePlanet (not
      // generated) and acknowledgeTransfer (generated, but random play rarely transfers a body for it to accept).
      for (const type of ["chat", "createChannel", "invite", "leaveChannel", "tick", "cycle", "clearQueue", "walk", "toggleCheckbox", "action", "seen", "inactivate", "announce", "seeAnnouncement"]) {
        expect(inputs.some((i) => i.type === type), type).toBe(true);
      }
      // Through JSON, as the server stores it.
      const stored = JSON.parse(JSON.stringify(inputs)) as Input[];
      expect(replayGame(setup, stored)).toEqual(state);
    }
  }, 15_000 * seedsFrom(1).length);

  it("rebuilds a ship launched empty in pre-selection, through every join and the Mush pick", () => {
    const { state, record } = play(1500, 5, preselectionSetup);
    const count = (type: string) => record.filter((r) => r.input.type === type).length;
    // Leaving (#529) frees a seat that a later join takes over.
    expect(count("leave"), "someone left the ship").toBeGreaterThan(0);
    expect(count("join") - count("leave")).toBe(8);
    expect(state.preselection, "the ship filled and picked its Mush").toBeFalsy();
    expect(record.some((r) => r.input.type === "join" && r.input.doubled !== undefined), "the filling join carried doubled seats (#689)").toBe(true);
    expect(replayGame(preselectionSetup, JSON.parse(JSON.stringify(record.map((r) => r.input))) as Input[])).toEqual(state);
  });

  it("refuses a record that the rules no longer accept", () => {
    const inputs = play(50, 9).record.map((r) => r.input);
    const tampered: Input[] = [{ by: "p0", type: "action", action: { type: "move", to: "NOWHERE" }, at: 0 }, ...inputs];
    expect(() => replayGame(setup, tampered)).toThrow(/diverged at input 0/);
  });
});

describe("rebuildGame", () => {
  it("stamps log and chat entries with their input's server time, as the server does", () => {
    const { record } = play(300, 5);
    const launched = { ...setup, launchedAt: 1234 };
    const rebuilt = rebuildGame(launched, record);
    expect(rebuilt.chat[0]!.at).toBe(1234);
    const firstChat = record.find((r) => r.input.type === "chat")!;
    expect(rebuilt.chat.find((m) => m.from !== null)!.at).toBe(firstChat.at);
    expect([...rebuilt.log, ...rebuilt.chat].every((e) => e.at !== undefined)).toBe(true);
    // The same game otherwise.
    const unstamped = JSON.parse(JSON.stringify(replayGame(launched, record.map((r) => r.input)))) as GameState;
    const strip = (s: GameState) => JSON.parse(JSON.stringify(s, (k, v) => ((k === "at" || k === "input") && typeof v === "number" ? undefined : v))) as GameState;
    expect(strip(rebuilt)).toEqual(strip(unstamped));
  });
});


/** A seat view as the live game sends it: the same, without log ids. */
const live = (v: SeatView): PlayerView => ({ ...v, log: v.log.map(({ id: _id, ...line }) => line), chat: v.chat.map(({ id: _id, ...line }) => line) });

/** The live view as a replay rebuilds it: an ended game's crew has no account names, which the viewer looks up (#968). */
const withoutCrewNames = (v: PlayerView): PlayerView => ({ ...v, crew: v.crew && v.crew.map((member) => ({ ...member, name: null })) });

describe("perspective", () => {
  // CI only (npm run test:slow), like the rebuild test above: about 7s a seed, over verify's budget.
  it.runIf(slowRun)("gives every seat its own view at every step of a random game, from the full view", () => {
    const cycles: number[] = [];
    for (const [from, steps, seed] of replayGames()) {
      let starts: SeatStarts | null = null;
      const { state } = play(steps, seed, from, (s) => {
        // As the server notes them: the moment the Mush are chosen.
        if (starts === null && !s.preselection) starts = seatStarts(s);
        // Through JSON, as history is stored.
        const full = JSON.parse(JSON.stringify(fullViewFor(s, starts))) as FullView;
        // Every seat at every step (#382).
        for (const p of s.players) {
          const [rebuilt, real] = [perspective(full, p.mind), viewFor(s, p.id)];
          // The fast check first; expect only to show the difference.
          const expected = withoutCrewNames(real);
          if (!isDeepStrictEqual(live(rebuilt), expected)) expect(live(rebuilt)).toStrictEqual(expected);
          // The replay keys lines by id; the live view must never carry one (a gap would show a hidden line).
          if (rebuilt.log.some((e) => typeof e.id !== "number")) expect(rebuilt.log).toEqual([]);
          if (real.log.some((e) => "id" in e)) expect(real.log).toEqual([]);
          // Chat the same way: by channel and seq (#355).
          if (rebuilt.chat.some((m) => typeof m.id !== "number")) expect(rebuilt.chat).toEqual([]);
          if (real.chat.some((m) => "id" in m)) expect(real.chat).toEqual([]);
        }
      });
      expect(state.preselection, "the Mush were chosen").toBe(false);
      if (from === setup) cycles.push(state.cycle);
    }
    // The first seed always does; a slow run's extra seeds may stop short of it.
    expect(Math.max(...cycles), "a game got past a day").toBeGreaterThan(DEFAULT_CONFIG.cyclesPerDay);
  }, 30_000 * seedsFrom(1).length);

  it("follows the seat (mind) across a Transfer, not the old body", () => {
    const { state } = play(50, 6);
    const starts = seatStarts(state);
    const [a, b] = [state.players[0]!, state.players[1]!];
    swapMinds(state, a, b);
    const full = fullViewFor(state, starts);
    // Seat p0 now plays body p1, and seat p1 plays body p0.
    expect(live(perspective(full, "p0"))).toEqual(viewFor(state, "p1"));
    expect(live(perspective(full, "p1"))).toEqual(viewFor(state, "p0"));
  });

  it("holds everything but the RNG, in a copy", () => {
    const { state } = play(300, 7);
    const full = fullViewFor(state, seatStarts(state));
    expect("rng" in full).toBe(false);
    expect(full.players.map((p) => p.role)).toEqual(state.players.map((p) => p.role));
    expect(full.starts?.[state.players[0]!.mind]).toEqual({ role: state.players[0]!.role, character: state.players[0]!.character });
    full.players[0]!.hp = -99;
    expect(state.players[0]!.hp).not.toBe(-99);
  });

  it("is null on starts before the Mush are chosen", () => {
    const { state } = play(3, 8, preselectionSetup);
    expect(state.preselection).toBe(true);
    expect(fullViewFor(state, null).starts).toBeNull();
  });

  it("throws HistoryError when an older full view's shape is incompatible with viewFor", () => {
    const { state } = play(5, 2);
    const full = fullViewFor(state, seatStarts(state));
    // Simulate an older FullView missing a nested config block that viewFor reads.
    delete (full as { config?: unknown }).config;
    expect(() => perspective(full, "p0")).toThrow(HistoryError);
    // An unknown seat still throws the ordinary error.
    expect(() => perspective(fullViewFor(state, seatStarts(state)), "p99")).toThrow("Unknown player p99");
  });
});

describe("viewDiff", () => {
  const roundTrip = (prev: unknown, next: unknown) => {
    const diff = JSON.parse(JSON.stringify(diffView(prev, next) ?? null)) as ViewDiff | null;
    return applyDiff(prev, diff ?? undefined);
  };

  it("finds no change between equal values, with undefined keys counting as missing", () => {
    expect(diffView({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBeUndefined();
    expect(diffView({ a: 1, b: undefined }, { a: 1 })).toBeUndefined();
  });

  it("stores a growing list as an append", () => {
    const prev = { log: [{ id: 1 }, { id: 2 }] };
    const next = { log: [{ id: 1 }, { id: 2 }, { id: 3 }] };
    expect(diffView(prev, next)).toEqual({ k: "o", c: { log: { k: "a", a: [{ id: 3 }] } } });
    expect(roundTrip(prev, next)).toEqual(next);
  });

  it("stores a trim from the middle (chat's per-channel cap) as a removal, plus the append", () => {
    const prev = [{ c: "a", n: 1 }, { c: "b", n: 2 }, { c: "a", n: 3 }, { c: "b", n: 4 }];
    const next = [{ c: "a", n: 1 }, { c: "a", n: 3 }, { c: "b", n: 4 }, { c: "b", n: 5 }];
    expect(diffView(prev, next)).toEqual({ k: "a", r: [1], a: [{ c: "b", n: 5 }] });
    expect(roundTrip(prev, next)).toEqual(next);
  });

  it("stores a trim from the front, an edit in place and a truncation", () => {
    for (const [prev, next] of [
      [[1, 2, 3, 4, 5], [3, 4, 5, 6]],
      [[{ x: 1 }, { x: 2 }, { x: 3 }], [{ x: 1 }, { x: 9 }, { x: 3 }]],
      [[1, 2, 3, 4], [1, 2]],
      [[1, 2], [3, 4, 5]],
      [[], [1]],
      [[1], []],
    ]) {
      expect(roundTrip(prev, next), JSON.stringify([prev, next])).toEqual(next);
    }
    expect(diffView([1, 2, 3, 4, 5], [3, 4, 5, 6])).toEqual({ k: "a", r: [0, 1], a: [6] });
  });

  it("replaces values whose type changed, and removes keys", () => {
    for (const [prev, next] of [
      [{ a: 1, b: 2 }, { a: 1 }],
      [{ a: [1] }, { a: { 0: 1 } }],
      [{ a: null }, { a: { b: 1 } }],
      [1, "1"],
    ]) {
      expect(roundTrip(prev, next), JSON.stringify([prev, next])).toEqual(next);
    }
  });

  it("never changes the value it applies to", () => {
    const prev = { list: [{ x: 1 }, { x: 2 }], o: { y: 1 } };
    const before = structuredClone(prev);
    applyDiff(prev, diffView(prev, { list: [{ x: 5 }], o: { z: 2 } }));
    expect(prev).toEqual(before);
  });
});
