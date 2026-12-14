import { describe, expect, it } from "vitest";
import { PRESELECTION } from "../src/config.ts";
import { joinShip, kickInactive, leaveShip, preselectionDeadline } from "../src/preselection.ts";
import { applyInput } from "../src/replay.ts";
import { createGame } from "../src/rules.ts";
import type { GameState, PlayerId, PreselectionRules } from "../src/types.ts";
import { makeSeats, must, noAlternates, player, testConfig } from "./support.ts";

// Pre-selection kicks players inactive a whole cycle, from day 3 cycle 2 until the deadline (#714, owner 2026-12-13).

const RULES: PreselectionRules = { ...PRESELECTION, seats: 8, minPlayers: 1 };
const config = noAlternates(testConfig({ ship: { oxygen: { perCycle: 0 } }, preselection: RULES }));
const HOUR = 3_600_000;
const CYCLE = config.cycleHours * HOUR;
const T0 = 1_000_000_000_000;
/** When global cycle `n` begins, in server ms (cycle 1 at T0). */
const startOf = (n: number) => T0 + (n - 1) * CYCLE;
/** The global cycle of a day and cycle of the calendar. */
const cycleOf = (day: number, cycle: number) => (day - 1) * config.cyclesPerDay + cycle;
const KICK_FROM = cycleOf(RULES.inactiveKickFrom.day, RULES.inactiveKickFrom.cycle);
/** The cycle a player last seen at cycle `n`'s start goes inactive at. */
const goesInactiveAt = (n: number) => n + (config.inactivity.inactiveAfterHours * HOUR) / CYCLE;

/** p0 to p5 aboard (two seats free), all seen as cycle 1 begins. */
function ship(n = 6): GameState {
  let s = createGame([], config, 7);
  for (const seat of makeSeats(n)) s = must(joinShip(s, seat));
  return must(applyInput(s, { type: "seen", players: s.players.map((p) => p.id), at: T0 }));
}

/** Clock cycle changes up to the start of cycle `to`; `active` are connected through each. */
function until(s: GameState, to: number, active: (cycle: number) => PlayerId[] = () => ["p0"]): GameState {
  while (s.cycle < to) {
    const next = s.cycle + 1;
    s = must(applyInput(s, { type: "cycle", at: startOf(next), seen: active(next) }));
  }
  return s;
}

const unclaimed = (s: GameState, id: PlayerId) => player(s, id).unclaimed === true;
/** Everyone but p0 stops connecting after cycle 1; `also` stay connected through `last`. */
const others = (also: PlayerId[], last: number) => (cycle: number) => (cycle <= last ? ["p0", ...also] : ["p0"]);

describe("the pre-selection kick for inactivity", () => {
  it("starts at day 3, cycle 2 by default", () => {
    expect(PRESELECTION.inactiveKickFrom).toEqual({ day: 3, cycle: 2 });
  });

  it("never kicks before the window, then kicks at the change into its first cycle", () => {
    // Inactive long before day 3.
    expect(goesInactiveAt(1)).toBeLessThan(KICK_FROM - 1);
    let s = until(ship(), KICK_FROM - 1);
    expect(player(s, "p1").inactivity).toBeDefined();
    expect(unclaimed(s, "p1")).toBe(false);
    s = until(s, KICK_FROM);
    for (const id of ["p1", "p2", "p3", "p4", "p5"]) expect(unclaimed(s, id)).toBe(true);
    expect(unclaimed(s, "p0")).toBe(false);
    expect(s.preselection).toBe(true);
  });

  it("leaves the body as Leave ship does, with the same room line", () => {
    const before = until(ship(), KICK_FROM - 1);
    const left = must(leaveShip(before, "p1"));
    const s = until(before, KICK_FROM);
    const p = player(s, "p1");
    expect([p.unclaimed, p.inactivity, p.current, p.queue, p.room]).toEqual([true, player(before, "p1").inactivity, null, [], player(left, "p1").room]);
    const line = s.log.find((e) => e.key === "leftShip" && e.params?.name === p.character)!;
    expect([line.room, line.visibleTo]).toEqual([p.room, "all"]);
  });

  it("keeps a super inactive player super inactive", () => {
    const before = until(ship(), KICK_FROM - 1);
    expect(player(before, "p1").inactivity).toBe("super_inactive");
    const s = until(before, KICK_FROM);
    expect([unclaimed(s, "p1"), player(s, "p1").inactivity]).toEqual([true, "super_inactive"]);
  });

  it("waits a whole cycle for a player who goes inactive at a cycle change", () => {
    // p1 goes inactive exactly at the change into the window's first cycle.
    const lastSeen = KICK_FROM - (goesInactiveAt(1) - 1);
    let s = until(ship(), KICK_FROM, others(["p1"], lastSeen));
    expect(player(s, "p1").inactivity).toBeDefined();
    expect(unclaimed(s, "p1")).toBe(false);
    s = until(s, KICK_FROM + 1, others(["p1"], lastSeen));
    expect(unclaimed(s, "p1")).toBe(true);
  });

  it("waits a whole cycle for a player made inactive partway through one", () => {
    const keep = (c: number) => ["p0", "p1", "p2", "p3", "p4", "p5"].slice(0, c > KICK_FROM ? 2 : 6);
    let s = until(ship(), KICK_FROM, keep);
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    s = until(s, KICK_FROM + 1, () => ["p0"]);
    expect(unclaimed(s, "p1")).toBe(false);
    s = until(s, KICK_FROM + 2, () => ["p0"]);
    expect(unclaimed(s, "p1")).toBe(true);
  });

  it("starts over when the player connects", () => {
    let s = until(ship(), KICK_FROM - 1);
    expect(player(s, "p1").inactivity).toBeDefined();
    s = must(applyInput(s, { type: "seen", players: ["p1"], at: startOf(KICK_FROM - 1) + HOUR }));
    expect(player(s, "p1").inactiveFrom).toBeUndefined();
    s = until(s, KICK_FROM);
    expect(unclaimed(s, "p1")).toBe(false);
    expect(unclaimed(s, "p2")).toBe(true);
  });

  it("kicks at the change into the cycle before the deadline, never at the deadline's", () => {
    const deadline = preselectionDeadline(ship(), RULES);
    const all = ["p0", "p1", "p2", "p3", "p4", "p5"];
    let s = until(ship(), deadline - 3, () => all);
    // p1 made inactive partway through the cycle three before the deadline, p2 partway through the next one.
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    s = until(s, deadline - 2, () => all.filter((id) => id !== "p1"));
    s = must(applyInput(s, { type: "inactivate", player: "p2" }));
    expect(unclaimed(s, "p1")).toBe(false);
    s = until(s, deadline - 1, () => all.filter((id) => id !== "p1" && id !== "p2"));
    expect(unclaimed(s, "p1")).toBe(true);
    expect(unclaimed(s, "p2")).toBe(false);
    s = until(s, deadline, () => all.filter((id) => id !== "p1" && id !== "p2"));
    expect(s.preselection).toBe(false);
    expect(unclaimed(s, "p2")).toBe(false);
    expect(player(s, "p2").inactivity).toBe("inactive");
    // After selection an inactive player stays aboard.
    s = until(s, deadline + 2, () => ["p0"]);
    expect(unclaimed(s, "p2")).toBe(false);
  });

  it("never kicks once a full ship has picked the Mush early", () => {
    let s = ship(RULES.seats);
    expect(s.preselection).toBe(false);
    s = until(s, KICK_FROM + 1);
    expect(player(s, "p1").inactivity).toBeDefined();
    expect(s.players.some((p) => p.unclaimed)).toBe(false);
  });

  it("skips unclaimed bodies, the dead, and ships without pre-selection", () => {
    const s = until(ship(), KICK_FROM - 1);
    const left = must(leaveShip(s, "p1"));
    left.players.find((p) => p.id === "p2")!.alive = false;
    left.cycle = KICK_FROM;
    expect(kickInactive(left)).toEqual(["p3", "p4", "p5"]);
    const single = createGame(makeSeats(2), testConfig(), 1);
    for (const p of single.players) Object.assign(p, { inactivity: "inactive", inactiveFrom: 1 });
    single.cycle = KICK_FROM;
    expect(kickInactive(single)).toEqual([]);
  });

  it("kicks the same players when the record is replayed", () => {
    const a = until(ship(), KICK_FROM + 1);
    const b = until(ship(), KICK_FROM + 1);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
