import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION, resolveConfig } from "../src/config.ts";
import { BOOK_ITEM, ITRACKIE_ITEM } from "../src/itemIds.ts";
import { newComms } from "../src/comms.ts";
import { doubledSeats, doubleTicketAccounts, drawMush, joinShip, leaveShip, preselectionDeadline, selectsMush } from "../src/preselection.ts";
import { applyInput, replayGame, type Input } from "../src/replay.ts";
import { fullViewFor, seatStarts } from "../src/fullView.ts";
import { cloneState } from "../src/helpers.ts";
import { rollShuffle, streamFor } from "../src/rng.ts";
import { hasImmunityTrait } from "../src/statuses.ts";
import { createGame, newCycle, viewFor } from "../src/rules.ts";
import type { GameConfig, GameState, PreselectionRules } from "../src/types.ts";
import { makeSeats, must, nextCycle, noHunters, noIncidents, offered, player, noAlternates } from "./support.ts";

/** Most tests use a small ship so it fills after a few joins. */
const SMALL: PreselectionRules = { ...PRESELECTION, seats: 4 };
const config: GameConfig = noHunters(noIncidents({ ...DEFAULT_CONFIG, preselection: SMALL, bios: { ...DEFAULT_CONFIG.bios, crazyChance: 0 }, ship: { ...DEFAULT_CONFIG.ship, oxygen: { ...DEFAULT_CONFIG.ship.oxygen, perCycle: 0 } } }));

/** A ship launched empty in pre-selection (on day 1 cycle `startCycle`), then joined by the first `n` seats of makeSeats. */
function ship(n: number, rules: PreselectionRules = SMALL, seed = 7, startCycle = 1): GameState {
  let s = createGame([], noAlternates({ ...config, preselection: rules }), seed, {}, startCycle);
  for (const seat of makeSeats(n)) s = must(joinShip(s, seat));
  return s;
}
const mush = (s: GameState) => s.players.filter((p) => p.role === "mush").map((p) => p.id);
/** Cycles until the deadline cycle has begun. */
function toDeadline(s: GameState): GameState {
  const deadline = preselectionDeadline(s, s.config.preselection!);
  while (s.cycle < deadline) s = nextCycle(s);
  return s;
}

describe("a ship in pre-selection", () => {
  it("launches empty, with nobody Mush, no titles and no rebel call yet", () => {
    const s = createGame([], noAlternates(config), 1);
    expect(s.players).toEqual([]);
    expect(s.preselection).toBe(true);
    expect(Object.values(s.titles).every((t) => t === null)).toBe(true);
    expect(s.comms).toEqual(newComms(s.config, s.comms.startBlueprints));
  });

  it("seats a joiner as a human with the start inventory, waking in the cycle they join", () => {
    let s = nextCycle(ship(1));
    s = must(joinShip(s, makeSeats(2)[1]!));
    const p = player(s, "p1");
    expect([p.role, p.alpha, p.ap, p.hp, p.room, p.satietyZeroSince]).toEqual(["human", false, config.startAp, config.startHp, config.startRoom, s.cycle]);
    expect(s.items.filter((i) => i.at.kind === "player" && i.at.id === "p1").map((i) => i.type)).toEqual([ITRACKIE_ITEM]);
    expect(new Set(s.items.map((i) => i.id)).size).toBe(s.items.length);
    expect(viewFor(s, "p1").preselection).toBe(true);
    // One public line each in the start room, naming only the character (#869).
    expect(s.log.filter((e) => e.key === "crewAwoke").map((e) => [e.params, e.room, e.visibleTo])).toEqual(s.players.map((q) => [{ name: q.character }, config.startRoom, "all"]));
  });

  it("names the lineup's characters nobody aboard plays as sleepers, and none once the Mush are chosen", () => {
    let s = ship(2);
    const aboard = s.players.map((p) => p.character);
    expect(viewFor(s, "p0").sleepers).toEqual(s.lineup.filter((c) => !aboard.includes(c)));
    s = ship(4);
    expect(s.preselection).toBe(false);
    expect(viewFor(s, "p0").sleepers).toEqual([]);
  });

  it("sets every living player's AP to selectionAp when the Mush are chosen, whatever they had", () => {
    let s = ship(3);
    player(s, "p0").ap = 12;
    player(s, "p1").ap = 0;
    s = must(joinShip(s, makeSeats(4)[3]!));
    expect(s.preselection).toBe(false);
    expect(s.players.map((p) => p.ap)).toEqual([7, 7, 7, 7]);
    // At the deadline too, after the cycle's own AP gain.
    let t = ship(2);
    player(t, "p0").ap = 11;
    t = toDeadline(t);
    expect(t.preselection).toBe(false);
    expect(t.players.map((p) => p.ap)).toEqual([7, 7]);
  });

  it("cleans everyone when the Mush are chosen, and nobody before", () => {
    const dirty = (state: GameState) => state.players.filter((p) => p.statuses.includes("dirty")).map((p) => p.id);
    let s = ship(3);
    for (const p of s.players) p.statuses.push("dirty");
    s = nextCycle(s);
    expect(dirty(s)).toEqual(["p0", "p1", "p2"]);
    s = must(joinShip(s, makeSeats(4)[3]!));
    expect(s.preselection).toBe(false);
    expect(dirty(s)).toEqual([]);
    // At the deadline too.
    let t = ship(2);
    for (const p of t.players) p.statuses.push("dirty");
    t = toDeadline(t);
    expect(t.preselection).toBe(false);
    expect(dirty(t)).toEqual([]);
  });

  it("refuses a character already aboard, a seat id already taken, and leaves the state alone", () => {
    const s = ship(2);
    const before = JSON.stringify(s);
    expect(joinShip(s, { ...makeSeats(3)[2]!, character: "chao" })).toEqual({ ok: false, error: "character_taken" });
    expect(joinShip(s, { ...makeSeats(3)[2]!, id: "p0" })).toEqual({ ok: false, error: "duplicate_seat" });
    expect(JSON.stringify(s)).toBe(before);
  });

  it("refuses joiners on a ship launched without pre-selection", () => {
    const s = createGame(makeSeats(3), noIncidents(DEFAULT_CONFIG), 1);
    expect(joinShip(s, makeSeats(4)[3]!)).toEqual({ ok: false, error: "ship_closed" });
  });

  it("offers no combat and no spore actions", () => {
    let s = ship(3);
    expect(offered(s, "p0").some((a) => a.type === "punch")).toBe(false);
    // Even a Mush made early (the dev role cheat) can't extract or spike yet.
    player(s, "p0").role = "mush";
    expect(offered(s, "p0").some((a) => a.type === "extract_spore" || a.type === "spike")).toBe(false);
    s.items.push({ id: "w", type: "knife", at: { kind: "player", id: "p1" } });
    expect(offered(s, "p1").some((a) => a.type === "attack")).toBe(false);
    s = { ...s, preselection: false };
    expect(offered(s, "p1").some((a) => a.type === "attack" || a.type === "punch")).toBe(true);
  });
});

describe("Mush selection", () => {
  it("happens when the ship fills: 1 Mush, an alpha, titles issued, the rebel base calls", () => {
    const s3 = ship(3);
    expect(s3.preselection).toBe(true);
    const s = must(joinShip(s3, makeSeats(4)[3]!));
    expect(s.preselection).toBe(false);
    expect(mush(s)).toHaveLength(1);
    const m = player(s, mush(s)[0]!);
    expect(m.alpha).toBe(true);
    expect(Object.values(s.titles).some((t) => t !== null)).toBe(true);
    expect(s.signals.list.some((sig) => sig.kind === "rebel")).toBe(true);
    expect(joinShip(s, makeSeats(5)[4]!)).toEqual({ ok: false, error: "ship_closed" });
  });

  it("leaves the new Mush's satiety and empty-stomach count as they were", () => {
    for (const stomach of [{ satiety: 0, satietyZeroSince: -5 }, { satiety: 4, satietyZeroSince: null }]) {
      const s3 = ship(3);
      for (const p of s3.players) Object.assign(p, stomach);
      const s = must(joinShip(s3, makeSeats(4)[3]!));
      expect(mush(s)[0]).not.toBe("p3"); // someone aboard before, not the fresh joiner (seed 7)
      expect(player(s, mush(s)[0]!)).toMatchObject(stomach);
    }
  });

  it("tells the Mush privately and the crew only that the Mush were chosen", () => {
    const s = ship(4);
    const [m] = mush(s);
    for (const p of s.players) {
      const view = viewFor(s, p.id);
      expect(view.log.some((e) => e.key === "chosenMush")).toBe(p.id === m);
      expect(view.you.convertedNotice === true).toBe(p.id === m); // the pop-up with their goal
      expect(view.chat.filter((c) => c.system?.key === "mushChosen").map((c) => c.system)).toEqual([{ key: "mushChosen" }]);
      expect(view.chat.filter((c) => c.channel === "announcements" && c.system?.key === "neronStartGame").map((c) => c.system)).toEqual([{ key: "neronStartGame" }]);
      expect(view.chat.some((c) => c.channel === "mush" && c.system?.key === "neronStartGame")).toBe(false);
      // Nobody else learns who it is: other seats carry no role.
      expect(view.players.some((o) => "role" in o || "alpha" in o)).toBe(false);
    }
  });

  it("is the same for the same seed and inputs (replays)", () => {
    const run = () => {
      let s = createGame([], noAlternates(config), 42);
      for (const seat of makeSeats(4)) s = must(applyInput(s, { type: "join", seat } satisfies Input));
      return mush(s);
    };
    expect(run()).toEqual(run());
  });

  it("happens on the seat count's last join: a 4-seat ship's 4th, not a 16-seat ship's", () => {
    expect([ship(3).preselection, ship(4).preselection]).toEqual([true, false]);
    const big = ship(15, PRESELECTION);
    expect(big.preselection).toBe(true);
    expect(must(joinShip(big, makeSeats(16)[15]!)).preselection).toBe(false);
  });

  it("happens at the last cycle of the deadline day: day 1 for a 1-day ship, day 5 for a 5-day one", () => {
    for (const day of [1, 5]) {
      const rules = { ...SMALL, endsOn: { day, cycle: DEFAULT_CONFIG.cyclesPerDay } };
      const last = day * DEFAULT_CONFIG.cyclesPerDay;
      expect(preselectionDeadline(ship(0, rules), rules)).toBe(last);
      // Skips ahead: an idle crew starves long before day 5.
      let s = { ...ship(3, rules), cycle: last - 2 };
      s = nextCycle(s);
      expect(s.preselection).toBe(true);
      s = nextCycle(s);
      expect([s.cycle, s.preselection]).toEqual([last, false]);
    }
  });

  it("happens when day 3 cycle 8 begins if the ship hasn't filled, whatever cycle it launched in", () => {
    for (const startCycle of [1, 5]) {
      let s = ship(3, SMALL, 7, startCycle);
      const deadline = preselectionDeadline(s, SMALL);
      while (s.cycle < deadline - 1) s = nextCycle(s);
      expect(s.preselection).toBe(true);
      s = nextCycle(s);
      expect([s.cycle, s.preselection, mush(s).length, s.phase]).toEqual([deadline, false, 1, "playing"]);
    }
  });

  it("gives 2 Mush to more than `twoMushAbove` players", () => {
    const rules = { ...PRESELECTION, seats: 16 };
    expect(mush(toDeadline(ship(rules.twoMushAbove, rules)))).toHaveLength(1);
    expect(mush(toDeadline(ship(rules.twoMushAbove + 1, rules)))).toHaveLength(2);
  });

  it("with a fixed Mush count, picks that many from a full ship", () => {
    for (const mushCount of [1, 2, 3]) {
      const rules = { ...PRESELECTION, seats: 16, mushCount };
      expect(mush(toDeadline(ship(9, rules)))).toHaveLength(mushCount);
    }
  });

  it("lowers a fixed count to the players aboard minus 2, with at least 1", () => {
    const rules = { ...PRESELECTION, seats: 16, mushCount: 3 };
    for (const [aboard, wanted] of [[5, 3], [4, 2], [2, 1]] as const) {
      expect(mush(toDeadline(ship(aboard, rules)))).toHaveLength(wanted);
    }
  });

  it("counts a Mush made by the dev role cheat toward the count", () => {
    for (const mushCount of ["auto", 2] as const) {
      const s = ship(9, { ...PRESELECTION, seats: 16, mushCount });
      player(s, "p4").role = "mush";
      const after = toDeadline(s);
      expect(mush(after)).toHaveLength(2);
      expect(mush(after)).toContain("p4");
    }
  });

  it("treats a stored ship's rules without a Mush count as Auto", () => {
    const { mushCount: _, ...old } = PRESELECTION;
    const rules = resolveConfig({ preselection: old as PreselectionRules }).preselection!;
    expect(rules.mushCount).toBe("auto");
    expect(mush(toDeadline(ship(9, rules)))).toHaveLength(2);
  });

  it("with fewer than `minPlayers` aboard, kills every human at once: the Mush win (stopgap)", () => {
    for (const n of [1, 2]) {
      const s = toDeadline(ship(n));
      expect(mush(s)).toHaveLength(1);
      expect(s.players.filter((p) => p.alive).map((p) => p.id)).toEqual(mush(s));
      expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "humans_dead"]);
    }
    expect(toDeadline(ship(3)).phase).toBe("playing");
  });

  it("issues no titles before selection, even when someone dies", () => {
    const s = ship(2);
    const quiet = JSON.stringify(s.titles);
    player(s, "p0").hp = 1;
    player(s, "p0").satietyZeroSince = -100; // starving
    const after = nextCycle(s);
    expect(player(after, "p0").alive).toBe(false);
    expect(JSON.stringify(after.titles)).toBe(quiet);
  });

  it("spawns the Mush sample only upon Mush selection (full ship or deadline), in any of the 27 rooms", () => {
    const allRooms = new Set(Object.keys(DEFAULT_CONFIG.rooms).filter((r) => !r.startsWith("PATROL_") && r !== "ICARUS_CRAFT"));
    const sEmpty = createGame([], noAlternates(config), 7);
    expect(sEmpty.items.filter((i) => i.type === "mush_sample")).toHaveLength(0);
    const s3 = ship(3);
    expect(s3.items.filter((i) => i.type === "mush_sample")).toHaveLength(0);
    // Full ship triggers selection and spawns 1 Mush sample.
    const sFull = must(joinShip(s3, makeSeats(4)[3]!));
    const fullSamples = sFull.items.filter((i) => i.type === "mush_sample");
    expect(fullSamples).toHaveLength(1);
    expect(fullSamples[0]!.at.kind === "room" && allRooms.has(fullSamples[0]!.at.id)).toBe(true);
    // Deadline triggers selection and spawns 1 Mush sample.
    const sDeadline = toDeadline(ship(3, SMALL, 11));
    const deadlineSamples = sDeadline.items.filter((i) => i.type === "mush_sample");
    expect(deadlineSamples).toHaveLength(1);
    expect(deadlineSamples[0]!.at.kind === "room" && allRooms.has(deadlineSamples[0]!.at.id)).toBe(true);
  });

  it("spawns the apprentron only upon Mush selection, in a storage room, teaching a skill from its pool", () => {
    const storageRooms = new Set(DEFAULT_CONFIG.snoop.rooms);
    const pool = new Set(Object.keys(DEFAULT_CONFIG.startItems.find((i) => i.type === BOOK_ITEM)!.teachesWeights!));
    const s3 = ship(3);
    expect(s3.items.filter((i) => i.type === BOOK_ITEM)).toHaveLength(0);
    for (const s of [must(joinShip(s3, makeSeats(4)[3]!)), toDeadline(ship(3, SMALL, 11))]) {
      const books = s.items.filter((i) => i.type === BOOK_ITEM);
      expect(books).toHaveLength(1);
      expect(books[0]!.at.kind === "room" && storageRooms.has(books[0]!.at.id)).toBe(true);
      expect(pool.has(books[0]!.teaches!)).toBe(true);
    }
  });
});

describe("the Mush draw with doubled seats (#689)", () => {
  const BIG: PreselectionRules = { ...PRESELECTION, seats: 16 };
  const last = makeSeats(16)[15]!;

  it("with no seat doubled, picks what the plain shuffle of the eligible humans picked", () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const s = ship(15, BIG, seed);
      // The draw before #689: shuffle the eligible humans, take the first `wanted`.
      for (const wanted of [1, 2, 3]) {
        const ref = cloneState(s);
        const expected = rollShuffle(ref, ref.players).slice(0, wanted).map((p) => p.id);
        for (const doubled of [[], ["nobody"]]) {
          const trial = cloneState(s);
          expect(drawMush(trial, trial.players, wanted, doubled).map((p) => p.id)).toEqual(expected);
          expect(trial.rng).toEqual(ref.rng);
        }
      }
      // Through the filling join: no `doubled` and an empty one are the same game.
      expect(must(joinShip(s, last, []))).toEqual(must(joinShip(s, last)));
    }
  });

  it("picks a doubled seat about as often as two tickets predict", () => {
    const s = ship(15, BIG);
    const eligible = s.players.filter((p) => !hasImmunityTrait(p)).length + 1;
    expect(eligible).toBe(15); // Chun (p1) can't be picked
    // 16 tickets, 2 Mush: picked unless the first two names drawn are others.
    const predicted = 1 - ((eligible - 1) / (eligible + 1)) * ((eligible - 2) / eligible);
    const trials = 600;
    let doubledHits = 0;
    let plainHits = 0;
    for (let i = 0; i < trials; i++) {
      const trial = cloneState(s);
      trial.rng = streamFor(i, "draw");
      if (mush(must(joinShip(trial, last, ["p5"]))).includes("p5")) doubledHits++;
      if (mush(must(joinShip(trial, last))).includes("p5")) plainHits++;
    }
    expect(Math.abs(doubledHits / trials - predicted)).toBeLessThan(0.05);
    expect(Math.abs(plainHits / trials - 2 / eligible)).toBeLessThan(0.05);
  });

  it("never picks an immune, unclaimed or already-Mush seat, even doubled", () => {
    const [, , , p3, p4] = makeSeats(5);
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      // p1 is Chun (immunity); p2 leaves before the ship fills, so its body is unclaimed at selection.
      expect(mush(must(joinShip(ship(3, SMALL, seed), p3!, ["p1"])))).not.toContain("p1");
      let s = must(leaveShip(ship(3, SMALL, seed), "p2"));
      s = must(joinShip(s, p3!));
      s = must(joinShip(s, p4!, ["p1", "p2"]));
      expect([s.preselection, mush(s).length]).toEqual([false, 1]);
      expect(mush(s).filter((id) => id === "p1" || id === "p2")).toEqual([]);
    }
    // A Mush made by the dev role cheat keeps counting once, doubled or not.
    let s = ship(9, { ...BIG, mushCount: 2 });
    player(s, "p4").role = "mush";
    const deadline = preselectionDeadline(s, s.config.preselection!);
    while (s.cycle < deadline - 1) s = nextCycle(s);
    const after = must(newCycle(s, undefined, undefined, ["p4"]));
    expect(mush(after)).toHaveLength(2);
    expect(mush(after)).toContain("p4");
  });

  it("takes the doubled seats from the deadline cycle too", () => {
    let s = ship(3);
    const deadline = preselectionDeadline(s, SMALL);
    while (s.cycle < deadline - 1) s = nextCycle(s);
    let hits = 0;
    for (let i = 0; i < 60; i++) {
      const trial = cloneState(s);
      trial.rng = streamFor(i, "deadline");
      const after = must(applyInput(trial, { type: "cycle", at: 0, doubled: ["p2"] }));
      expect(after.preselection).toBe(false);
      if (mush(after).includes("p2")) hits++;
    }
    // p0 and p2 are eligible (p1 is Chun): p2 holds 2 of 3 tickets.
    expect(hits).toBeGreaterThan(30);
  });

  it("says which inputs select: the filling join (a takeover too) and the deadline cycle", () => {
    const three = ship(3);
    const seat = makeSeats(4)[3]!;
    expect(selectsMush(ship(2), "join")).toBe(false);
    expect(selectsMush(three, "join")).toBe(true);
    expect(selectsMush(three, "cycle")).toBe(false);
    // A takeover of an unclaimed body fills the ship as well.
    let left = must(joinShip(three, seat));
    expect(selectsMush(left, "join")).toBe(false); // already selected
    left = must(joinShip(must(leaveShip(ship(3), "p2")), seat));
    const body = player(left, "p2");
    const takeover = { ...makeSeats(3)[2]!, character: body.character };
    expect(selectsMush(left, "join")).toBe(true);
    expect(must(joinShip(left, takeover)).preselection).toBe(false);
    // The cycle that reaches the deadline, and not the one before.
    let s = ship(3);
    const deadline = preselectionDeadline(s, SMALL);
    while (s.cycle < deadline - 2) s = nextCycle(s);
    expect(selectsMush(s, "cycle")).toBe(false);
    s = nextCycle(s);
    expect(selectsMush(s, "cycle")).toBe(true);
    expect(must(newCycle(s)).preselection).toBe(false);
    // A ship launched without pre-selection never does.
    expect(selectsMush(createGame(makeSeats(3), noIncidents(DEFAULT_CONFIG), 1), "cycle")).toBe(false);
  });

  it("names the accounts to read only for an input that selects, a joining seat counted", () => {
    const three = ship(3);
    expect(doubleTicketAccounts(ship(2), "join", { p0: "a", p1: "b" })).toBeNull();
    expect(doubleTicketAccounts(three, "join", {})).toBeNull();
    expect(doubleTicketAccounts(three, "join", { p0: "a", p1: "b", p3: "c" })?.sort()).toEqual(["a", "b", "c"]);
    expect(doubleTicketAccounts(three, "join", { p0: "a", p1: "a" })).toEqual(["a"]);
    expect(doubleTicketAccounts(three, "cycle", { p0: "a" })).toBeNull();
  });

  it("doubles every seat of an account that has the setting on, ignoring unknown accounts", () => {
    expect(doubledSeats({ p0: "a", p1: "b", p2: "a" }, new Set(["a", "zz"])).sort()).toEqual(["p0", "p2"]);
    expect(doubledSeats({ p0: "a" }, new Set())).toEqual([]);
  });

  it("rebuilds the same Mush from the record, and keeps the doubled seats out of the state and every view", () => {
    const inputs: Input[] = makeSeats(16).map((seat, i) => (i === 15 ? { type: "join", seat, doubled: ["p5", "p9"] } : { type: "join", seat }));
    const setupConfig = noAlternates({ ...config, preselection: BIG });
    const play = () => {
      let s = createGame([], setupConfig, 11);
      for (const input of inputs) s = must(applyInput(s, input));
      return s;
    };
    const s = play();
    expect(s.preselection).toBe(false);
    expect(replayGame({ seats: [], config: setupConfig, seed: 11 }, JSON.parse(JSON.stringify(inputs)) as Input[])).toEqual(s);
    expect(JSON.stringify(s)).not.toContain("doubled");
    expect(JSON.stringify(fullViewFor(s, seatStarts(s)))).not.toContain("doubled");
    for (const p of s.players) expect(JSON.stringify(viewFor(s, p.id))).not.toContain("doubled");
  });
});
