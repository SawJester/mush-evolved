// The record of humans left behind the end screen's graph (#912).
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { fullViewFor, perspective, seatStarts, stateOfFull } from "../src/fullView.ts";
import { cloneState } from "../src/helpers.ts";
import { convert, cure } from "../src/infection.ts";
import { swapMinds } from "../src/mind.ts";
import { normalizeHumansLeft } from "../src/normalizeState.ts";
import { joinShip, leaveShip } from "../src/preselection.ts";
import { applyInput, stampEntries } from "../src/replay.ts";
import { createGame, setRoleCheat, viewFor } from "../src/rules.ts";
import type { GameState, HumansLeft } from "../src/types.ts";
import { endGame } from "../src/victory.ts";
import { makeSeats, must, noAlternates, player, testConfig } from "./support.ts";

const ship = (n = 5) => createGame(makeSeats(n), testConfig({}), 1, { p0: "mush" });
const left = (s: GameState) => s.humansLeft!.moments.reduce((n, m) => n + (m.kind === "cured" ? 1 : -1), s.humansLeft!.start);
const living = (s: GameState) => s.players.filter((p) => p.alive && p.role === "human").length;
const kinds = (h: HumansLeft) => h.moments.map((m) => [m.kind, m.mind]);

describe("the record of humans left", () => {
  it("starts at everyone aboard at selection, the Mush its first moments", () => {
    const s = ship();
    expect(s.humansLeft!.start).toBe(5);
    expect(kinds(s.humansLeft!)).toEqual(s.players.filter((p) => p.role === "mush").map((p) => ["chosen", p.mind]));
    expect(left(s)).toBe(living(s));
  });

  it("is empty through pre-selection and starts when the ship fills, unclaimed bodies included", () => {
    const rules = { ...PRESELECTION, seats: 4 };
    let s = createGame([], noAlternates({ ...DEFAULT_CONFIG, preselection: rules }), 7, {});
    const seats = makeSeats(5);
    for (const seat of seats.slice(0, 3)) s = must(joinShip(s, seat));
    s = must(leaveShip(s, "p2"));
    expect(s.humansLeft).toBeNull();
    for (const seat of seats.slice(3)) s = must(joinShip(s, seat));
    expect(s.preselection).toBe(false);
    expect(player(s, "p2").unclaimed).toBe(true);
    expect(s.humansLeft!.start).toBe(5);
    expect(s.humansLeft!.moments.length).toBeGreaterThan(0);
    expect(s.humansLeft!.moments.every((m) => m.kind === "chosen")).toBe(true);
    expect(left(s)).toBe(living(s));
    killPlayer(s, player(s, "p2"), "injury");
    expect(s.humansLeft!.moments.at(-1)).toMatchObject({ kind: "died", mind: "p2" });
  });

  it("counts a human's death and conversion down and a cure up, and ignores a Mush's death and a cured contamination", () => {
    const s = ship();
    s.humansLeft!.moments = s.humansLeft!.moments.filter((m) => m.kind === "chosen");
    const from = s.humansLeft!.moments.length;
    convert(s, player(s, "p1"));
    cure(s, player(s, "p1"));
    s.contamination.p2 = 1;
    cure(s, player(s, "p2"));
    killPlayer(s, player(s, "p2"), "assassinated", player(s, "p0"));
    killPlayer(s, player(s, "p0"), "injury");
    expect(kinds(s.humansLeft!).slice(from)).toEqual([["converted", "p1"], ["cured", "p1"], ["died", "p2"]]);
    expect(left(s)).toBe(living(s));
    // Never the killer, nor anything beyond who, what and when.
    expect(s.humansLeft!.moments.at(-1)).toEqual({ kind: "died", cycle: s.cycle, mind: "p2", character: player(s, "p2").character });
  });

  it("follows the dev role cheat, and keeps the count through a Transfer, naming the seat in the body it played", () => {
    let s = ship();
    s = must(setRoleCheat(s, "p1", "mush"));
    s = must(setRoleCheat(s, "p1", "human"));
    s = must(setRoleCheat(s, "p1", "human"));
    expect(left(s)).toBe(living(s));
    s = cloneState(s);
    swapMinds(s, player(s, "p0"), player(s, "p1"));
    expect(left(s)).toBe(living(s));
    killPlayer(s, player(s, "p0"), "injury");
    expect(s.humansLeft!.moments.at(-1)).toMatchObject({ kind: "died", mind: "p1", character: player(s, "p0").character });
  });

  it("is stamped with the input that moved it, once", () => {
    let s = stampEntries(ship(), 1, -1);
    s = cloneState(s);
    killPlayer(s, player(s, "p1"), "injury");
    stampEntries(s, 2, 4);
    s = cloneState(s);
    killPlayer(s, player(s, "p2"), "injury");
    stampEntries(s, 3, 9);
    expect(s.humansLeft!.moments.filter((m) => m.kind === "chosen").every((m) => m.input === -1)).toBe(true);
    expect(s.humansLeft!.moments.filter((m) => m.kind === "died").map((m) => m.input)).toEqual([4, 9]);
  });

  it("stays absent in a game whose selection came before it was kept", () => {
    const s = ship();
    s.humansLeft = null;
    killPlayer(s, player(s, "p1"), "injury");
    endGame(s, "humans", "sol");
    expect(s.humansLeft).toBeNull();
    expect(viewFor(s, "p0").humansLeft).toBeNull();
    const { humansLeft: _, ...old } = fullViewFor(s, seatStarts(s));
    expect(stateOfFull(old as ReturnType<typeof fullViewFor>).humansLeft ?? null).toBeNull();
  });

  it("survives storage", () => {
    const h = stampEntries(ship(), 1, -1).humansLeft!;
    expect(normalizeHumansLeft(JSON.parse(JSON.stringify(h)))).toEqual(h);
  });
});

describe("who sees the record", () => {
  it("nobody while the game runs, the dead included, then every seat and replay once it ends", () => {
    const s = ship();
    killPlayer(s, player(s, "p1"), "injury");
    const seats = s.players.map((p) => p.id);
    for (const id of seats) expect(viewFor(s, id).humansLeft).toBeNull();
    endGame(s, "humans", "sol");
    for (const id of seats) expect(viewFor(s, id).humansLeft).toEqual(s.humansLeft);
    expect(perspective(fullViewFor(s, seatStarts(s)), "p2").humansLeft).toEqual(s.humansLeft);
  });

  it("nobody on a ship staff retired", () => {
    const res = applyInput(ship(), { type: "retire" });
    const s = must(res);
    for (const p of s.players) expect(viewFor(s, p.id).humansLeft).toBeNull();
  });
});
