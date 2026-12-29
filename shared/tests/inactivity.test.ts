import { describe, expect, it } from "vitest";
import { baseLineup } from "../src/lineup.ts";
import { PRESELECTION } from "../src/config.ts";
import { killPlayer } from "../src/death.ts";
import { inactivityOf } from "../src/inactivity.ts";
import { dailyMoraleLoss } from "../src/modifiers.ts";
import { joinShip, preselectionDeadline } from "../src/preselection.ts";
import { applyInput } from "../src/replay.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { overheadStatuses, STATUS_PUBLIC } from "../src/statuses.ts";
import type { GameState, PlayerId, Seat } from "../src/types.ts";
import { makeSeats, must, mustApply, offered, option, pickSkill, player, testConfig, noAlternates } from "./support.ts";

const config = testConfig({ ship: { oxygen: { perCycle: 0 } } });
const { inactiveAfterHours, superAfterHours } = config.inactivity;
const HOUR = 3_600_000;
/** The server time everyone in a fresh ship() was last seen. */
const T0 = 1_000_000_000_000;
/** `hours` after T0, in server ms. */
const h = (hours: number) => T0 + hours * HOUR;

/** p0 to p3 (Andie isn't aboard, so the crew's first characters), all in one room, all seen at T0. */
function ship(seats: Seat[] = makeSeats(4)): GameState {
  const s = createGame(seats, config, 7);
  for (const p of s.players) p.room = "LABORATORY";
  return must(seen(s, T0, ...s.players.map((p) => p.id)));
}

/** A clock cycle change at server time `at`, with everyone's AP gauge full (unless `ap` says otherwise). */
function cycleAt(s: GameState, at: number, ap = (_id: PlayerId) => s.config.maxAp): GameState {
  for (const p of s.players) p.ap = ap(p.id);
  return must(applyInput(s, { type: "cycle", at }));
}

const status = (s: GameState, id: PlayerId) => inactivityOf(player(s, id));
const seen = (s: GameState, at: number, ...players: PlayerId[]) => applyInput(s, { type: "seen", players, at });

describe("inactivity", () => {
  it("starts counting from the first clock cycle for a player the server hasn't reported yet", () => {
    let s = createGame(makeSeats(2), config, 7);
    expect(s.players.map((p) => [p.lastSeenAt, p.inactivity])).toEqual([[undefined, undefined], [undefined, undefined]]);
    s = cycleAt(s, T0);
    expect(s.players.map((p) => [p.lastSeenAt, p.inactivity])).toEqual([[T0, undefined], [T0, undefined]]);
    expect(status(cycleAt(s, h(inactiveAfterHours)), "p0")).toBe("inactive");
  });

  it("makes a player inactive at the first cycle change 24 hours after they were last seen", () => {
    const s = ship();
    expect(status(cycleAt(s, h(inactiveAfterHours) - 1), "p0")).toBeNull();
    expect(status(cycleAt(s, h(inactiveAfterHours)), "p0")).toBe("inactive");
  });

  it("counts hours, not cycles", () => {
    // Eight cycle changes inside the 24 hours do nothing; a single one after them is enough.
    let s = ship();
    for (let i = 1; i <= 8; i++) s = cycleAt(s, h(i * 3) - 1);
    expect(status(s, "p0")).toBeNull();
    expect(status(cycleAt(ship(), h(inactiveAfterHours + 5)), "p0")).toBe("inactive");
  });

  it("makes a player inactive at 24 hours regardless of their AP", () => {
    const s = cycleAt(ship(), h(inactiveAfterHours), (id) => (id === "p1" ? 0 : config.maxAp));
    expect(status(s, "p0")).toBe("inactive");
    expect(status(s, "p1")).toBe("inactive");
  });

  it("makes them super inactive at the first cycle change 48 hours after they were last seen", () => {
    // Keep p3 active so total-inactivity destruction (#484) doesn't end the game first.
    let s = cycleAt(must(seen(ship(), h(inactiveAfterHours), "p3")), h(inactiveAfterHours));
    s = cycleAt(must(seen(s, h(superAfterHours) - 1, "p3")), h(superAfterHours) - 1);
    expect(status(s, "p0")).toBe("inactive");
    s = cycleAt(must(seen(s, h(superAfterHours), "p3")), h(superAfterHours));
    expect(status(s, "p0")).toBe("super_inactive");
  });

  it("goes straight to super inactive when the first cycle change happens after 48 hours, even below max AP", () => {
    const s = cycleAt(must(seen(ship(), h(superAfterHours), "p3")), h(superAfterHours), () => 0);
    expect(status(s, "p0")).toBe("super_inactive");
  });

  it("never makes a bot or the dead inactive", () => {
    const start = ship(makeSeats(4, "others"));
    player(start, "p0").alive = false;
    const s = cycleAt(start, h(superAfterHours + 1));
    expect(s.players.map((p) => p.inactivity)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it("never makes anyone inactive on a cycle that everyone ended by being ready (single player)", () => {
    let s = createGame(makeSeats(2, "others"), { ...config, manualCycles: true }, 3);
    for (const p of s.players) p.lastSeenAt = 0;
    const cycle = s.cycle;
    for (const id of ["p0", "p1"]) s = must(applyAction(s, id, { type: "ready" }));
    expect(s.cycle).toBe(cycle + 1);
    expect(s.players.map((p) => p.inactivity)).toEqual([undefined, undefined]);
  });

  it("clears either status at once when the player connects, and counts again from then", () => {
    for (const hours of [inactiveAfterHours, superAfterHours]) {
      // Keep p3 active so the ship stays alive while p0..p2 go inactive.
      const away = cycleAt(must(seen(ship(), h(hours), "p3")), h(hours));
      expect(status(away, "p0")).not.toBeNull();
      const s = must(seen(away, h(hours + 1), "p0"));
      expect(status(s, "p0")).toBeNull();
      expect(player(s, "p0").lastSeenAt).toBe(h(hours + 1));
      expect(status(s, "p1"), "only the player who connected").not.toBeNull();
      expect(status(cycleAt(must(seen(s, h(hours + inactiveAfterHours), "p3")), h(hours + inactiveAfterHours)), "p0")).toBeNull();
      expect(status(cycleAt(must(seen(s, h(hours + 1 + inactiveAfterHours), "p3")), h(hours + 1 + inactiveAfterHours)), "p0")).toBe("inactive");
    }
  });

  it("keeps a player connected through every cycle change active, and refuses a seen that changes nothing", () => {
    let s = ship();
    for (let at = h(3); at <= h(superAfterHours * 2); at += 3 * HOUR) s = cycleAt(must(seen(s, at, "p0")), at);
    expect(status(s, "p0")).toBeNull();
    expect(status(s, "p1")).toBe("super_inactive");
    expect(seen(s, h(superAfterHours * 2), "p0")).toEqual({ ok: false, error: "unchanged" });
  });

  it("marks the seats a cycle carries as seen at its time, as a seen just before it would (#607)", () => {
    // p0 and an inactive p1 are connected as the cycle ends 30 hours on; p2 and p3 aren't.
    const before = cycleAt(must(seen(ship(), h(inactiveAfterHours), "p3")), h(inactiveAfterHours));
    expect(status(before, "p1")).toBe("inactive");
    const at = h(30);
    for (const p of before.players) p.ap = before.config.maxAp;
    const one = must(applyInput(before, { type: "cycle", at, seen: ["p0", "p1"] }));
    const two = must(applyInput(must(seen(before, at, "p0", "p1")), { type: "cycle", at }));
    expect(one).toEqual(two);
    expect([player(one, "p0").lastSeenAt, status(one, "p1"), status(one, "p2")]).toEqual([at, null, "inactive"]);
    // Seen only moves forward: someone seen after the boundary (a cycle retried late) keeps that time.
    const late = must(applyInput(must(seen(before, at + 60_000, "p0")), { type: "cycle", at, seen: ["p0"] }));
    expect(player(late, "p0").lastSeenAt).toBe(at + 60_000);
    // A cycle that carries nobody is the plain cycle of older records.
    expect(applyInput(before, { type: "cycle", at, seen: [] })).toEqual(applyInput(before, { type: "cycle", at }));
  });

  it("makes a banned player's seat inactive at once, without the thresholds", () => {
    const s = must(applyInput(ship(), { type: "inactivate", player: "p0" }));
    expect(status(s, "p0")).toBe("inactive");
    expect(applyInput(s, { type: "inactivate", player: "p0" })).toEqual({ ok: false, error: "unchanged" });
  });

  /** The sleep lines in `id`'s view, as [key, name]. */
  const sleepLines = (s: GameState, id: PlayerId) =>
    viewFor(s, id).log.filter((e) => e.key === "fellAsleep" || e.key === "wokeUp").map((e) => [e.key, e.params?.name]);

  it("tells the room, and only the room, when someone goes inactive and when they come back (#875)", () => {
    const start = ship();
    player(start, "p2").room = "BRIDGE";
    const name = player(start, "p0").character;
    const asleep = cycleAt(must(seen(start, h(inactiveAfterHours), "p1", "p2", "p3")), h(inactiveAfterHours));
    expect(sleepLines(asleep, "p1")).toEqual([["fellAsleep", name]]);
    expect(sleepLines(asleep, "p2")).toEqual([]);
    const back = must(seen(asleep, h(inactiveAfterHours + 1), "p0"));
    expect(sleepLines(back, "p1")).toEqual([["fellAsleep", name], ["wokeUp", name]]);
    expect(sleepLines(back, "p2")).toEqual([]);
    // Nobody else's reconnecting says anything.
    expect(must(seen(back, h(inactiveAfterHours + 2), "p1")).log).toEqual(back.log);
  });

  it("logs nothing more for super inactive, and one line for a ban", () => {
    const line = (s: GameState) => s.log.filter((e) => e.key === "fellAsleep" && e.params?.name === player(s, "p0").character);
    let s = cycleAt(must(seen(ship(), h(inactiveAfterHours), "p1", "p2", "p3")), h(inactiveAfterHours));
    s = cycleAt(must(seen(s, h(superAfterHours), "p1", "p2", "p3")), h(superAfterHours));
    expect(status(s, "p0")).toBe("super_inactive");
    expect(line(s)).toHaveLength(1);
    expect(line(must(applyInput(ship(), { type: "inactivate", player: "p0" })))).toHaveLength(1);
  });

  it("logs no waking for the dead", () => {
    const s = cycleAt(must(seen(ship(), h(inactiveAfterHours), "p1", "p2", "p3")), h(inactiveAfterHours));
    player(s, "p0").alive = false;
    expect(must(seen(s, h(inactiveAfterHours + 1), "p0")).log.some((e) => e.key === "wokeUp")).toBe(false);
  });

  it("is a public status, the same for a human and a Mush, floating over the head", () => {
    // Keep p3 active (human) while p0..p2 (including a Mush) go inactive.
    const s = cycleAt(must(seen(ship(), h(inactiveAfterHours), "p3")), h(inactiveAfterHours));
    for (const id of ["p0", "p1", "p2"] as const) {
      const other = id === "p0" ? "p1" : "p0";
      expect(viewFor(s, other).players.find((p) => p.id === id)!.statuses).toContain("inactive");
      expect(viewFor(s, id).statuses).toContain("inactive");
    }
    expect([STATUS_PUBLIC.inactive, STATUS_PUBLIC.super_inactive]).toEqual([true, true]);
    expect(overheadStatuses(["inactive", "super_inactive"])).toEqual(["inactive", "super_inactive"]);
    // What the rules keep about it never goes out.
    const json = JSON.stringify(viewFor(s, "p0"));
    expect(json).not.toContain("lastSeenAt");
    expect(json).not.toContain(String(T0));
    expect(json).not.toContain('"inactivity"');
  });
});

describe("inactivity and titles", () => {
  const everyone = (): GameState => {
    const seats = baseLineup(config).map((c) => ({ id: `p-${c}`, name: c, isBot: false, character: c }));
    const s = createGame(seats, config, 1);
    return must(seen(s, T0, ...s.players.map((p) => p.id)));
  };
  const others = (s: GameState) => s.players.filter((p) => p.id !== "p-jinsu").map((p) => p.id);

  it("passes the title on when its holder goes inactive, and doesn't give it back on their return", () => {
    let s = everyone();
    expect(s.titles.commander).toBe("p-jinsu");
    // Everyone else is still connected; Jin Su isn't.
    s = cycleAt(must(seen(s, h(inactiveAfterHours), ...others(s))), h(inactiveAfterHours));
    expect(status(s, "p-jinsu")).toBe("inactive");
    expect(s.titles.commander).toBe("p-chao");
    expect(s.chat.some((m) => m.system?.key === "titlePassed" && m.system.params?.name === "chao")).toBe(true);
    s = must(seen(s, h(inactiveAfterHours + 1), "p-jinsu"));
    expect(s.titles.commander).toBe("p-chao");
  });

  it("passes it on at once for a ban", () => {
    const s = must(applyInput(everyone(), { type: "inactivate", player: "p-janice" }));
    expect(s.titles.neron_admin).toBe("p-raluca");
  });
});

describe("all living players inactive (#484)", () => {
  it("destroys the ship as a Mush win when the last active living player goes inactive at a cycle change", () => {
    let s = must(seen(ship(makeSeats(2)), h(inactiveAfterHours), "p1"));
    s = cycleAt(s, h(inactiveAfterHours));
    expect(s.phase).toBe("playing");
    expect(status(s, "p0")).toBe("inactive");
    expect(status(s, "p1")).toBeNull();

    // Now p1 also goes inactive: NERON destroys the ship and kills everyone.
    s = cycleAt(s, h(inactiveAfterHours * 2));
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
    expect(s.players.every((p) => !p.alive)).toBe(true);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyedInactive")).toBe(true);
    expect(viewFor(s, "p0").ending).toBe("ship_destroyed");
    expect(viewFor(s, "p0").crew?.every((c) => !c.alive)).toBe(true);
  });

  it("destroys the ship when the last active living player is inactivated by a ban", () => {
    let s = createGame(makeSeats(2), config, 1);
    s = must(applyInput(s, { type: "inactivate", player: "p0" }));
    expect(s.phase).toBe("playing");
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
    expect(s.players.every((p) => !p.alive)).toBe(true);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyedInactive")).toBe(true);
  });

  it("destroys the ship when the last active living player dies while remaining living crew are inactive", () => {
    // p0 (human, active), p1 (human, inactive), p2 (mush, inactive): p0 dies -> humans still alive, but all inactive.
    let s = createGame(makeSeats(3), config, 1, { p2: "mush" });
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    s = must(applyInput(s, { type: "inactivate", player: "p2" }));
    expect(s.phase).toBe("playing");
    killPlayer(s, player(s, "p0"), "injury");
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "ship_destroyed"]);
    expect(s.players.every((p) => !p.alive)).toBe(true);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyedInactive")).toBe(true);
  });

  it("ends as humans_dead rather than ship_destroyed if the dying active player was the last human", () => {
    // p0 (human, active), p1 (mush, inactive): p0 dies -> no living humans remain.
    let s = createGame(makeSeats(2), config, 1, { p1: "mush" });
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    killPlayer(s, player(s, "p0"), "injury");
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "humans_dead"]);
    expect(player(s, "p1").alive).toBe(true);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyedInactive")).toBe(false);
  });

  it("does not destroy the ship during pre-selection, but destroys it when selection ends if everyone is still inactive", () => {
    const preConfig = testConfig({
      ship: { oxygen: { perCycle: 0 } },
      preselection: { ...PRESELECTION, seats: 4, minPlayers: 2, endsOn: { day: 1, cycle: 4 } },
    });
    let s = createGame([], noAlternates(preConfig), 7);
    for (const seat of makeSeats(2)) s = must(joinShip(s, seat));
    s = must(seen(s, T0, "p0", "p1"));
    // Both go inactive during pre-selection (cycle 1 -> 2): game stays in pre-selection.
    s = cycleAt(s, h(inactiveAfterHours));
    expect(s.preselection).toBe(true);
    expect(s.phase).toBe("playing");
    expect(s.players.every((p) => p.alive && status(s, p.id) === "inactive")).toBe(true);

    // Advance to the pre-selection deadline: selectMush runs and sees everyone is inactive.
    const deadline = preselectionDeadline(s, preConfig.preselection!);
    let t = h(inactiveAfterHours);
    while (s.cycle < deadline) {
      t += 3 * HOUR;
      s = cycleAt(s, t);
    }
    expect([s.preselection, s.phase, s.winner, s.ending]).toEqual([false, "ended", "mush", "ship_destroyed"]);
    expect(s.players.every((p) => !p.alive)).toBe(true);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyedInactive")).toBe(true);
  });

  it("still ends as humans_dead when pre-selection ends below minPlayers even if everyone is inactive", () => {
    const preConfig = testConfig({
      ship: { oxygen: { perCycle: 0 } },
      preselection: { ...PRESELECTION, seats: 4, minPlayers: 3, endsOn: { day: 1, cycle: 3 } },
    });
    let s = createGame([], noAlternates(preConfig), 7);
    for (const seat of makeSeats(2)) s = must(joinShip(s, seat));
    s = must(seen(s, T0, "p0", "p1"));
    s = cycleAt(s, h(inactiveAfterHours));
    expect(s.phase).toBe("playing");
    s = cycleAt(s, h(inactiveAfterHours + 3));
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "humans_dead"]);
    expect(s.chat.some((m) => m.channel === "announcements" && m.system?.key === "shipDestroyedInactive")).toBe(false);
  });
});

describe("inactivity and Transfer", () => {
  it("offers no Transfer onto an inactive player, and refuses one", () => {
    // p0 is a Mush with Transfer; p1 is contaminated and has gone inactive.
    let s = createGame(makeSeats(4), config, 5, { p0: "mush" });
    for (const p of s.players) p.room = "LABORATORY";
    player(s, "p0").mushSkills.push("transfert");
    player(s, "p1").modifiers = []; // Chun's Immunity stops a Transfer
    s.contamination.p1 = 1;
    const transfer = { type: "body_transfer", target: "p1" } as const;
    expect(offered(s, "p0")).toContainEqual(transfer);
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    expect(offered(s, "p0")).not.toContainEqual(transfer);
    expect(applyAction(s, "p0", transfer).ok).toBe(false);
    // Back again, and the Transfer is possible.
    s = must(seen(s, T0, "p1"));
    expect(offered(s, "p0")).toContainEqual(transfer);
  });

  it("keeps each player's last connection with their mind, not the body", () => {
    // p0 (the Mush) was seen recently; p1, the victim, 20 hours ago.
    let s = ship();
    s = must(seen(s, h(20), "p0"));
    for (const p of s.players) p.role = p.id === "p0" ? "mush" : "human";
    player(s, "p0").mushSkills.push("transfert");
    player(s, "p1").modifiers = []; // Chun's Immunity stops a Transfer
    s.contamination.p1 = 1;
    s = mustApply(s, "p0", { type: "body_transfer", target: "p1" });
    // The victim now plays p0's body and carries their own old time; the Mush, in p1's body, their recent one.
    expect(player(s, "p0").lastSeenAt).toBe(T0);
    expect(player(s, "p1").lastSeenAt).toBe(h(20));
    // So at 24 hours the victim goes inactive in their new body, and the Mush doesn't.
    s = cycleAt(s, h(24));
    expect([status(s, "p0"), status(s, "p1")]).toEqual(["inactive", null]);
  });
});

describe("inactivity's effects", () => {
  it("ends the Outcast status", () => {
    let s = pickSkill(ship(), "p0", "juge");
    s = mustApply(s, "p0", { type: "anathema", target: "p1" });
    expect(viewFor(s, "p1").statuses).toContain("outcast");
    s = must(applyInput(s, { type: "inactivate", player: "p1" }));
    expect(player(s, "p1").outcastBy).toBeUndefined();
    expect(viewFor(s, "p1").statuses).not.toContain("outcast");
    // Only they are told (#868).
    expect(s.log.filter((e) => e.key === "outcastEnded").map((e) => e.visibleTo)).toEqual([["p1"]]);
  });

  it("makes a punch on an inactive target land 90% of the time", () => {
    const s = must(applyInput(ship(), { type: "inactivate", player: "p1" }));
    expect(option(s, "p0", { type: "punch", target: "p1" })!.chance).toBe(config.punch.inactiveTargetSuccessChance);
    expect(option(s, "p0", { type: "punch", target: "p2" })!.chance).toBe(config.punch.successChance);
  });

  it("makes Logistics skip super inactive crew, but not plain inactive ones", () => {
    // p0 has Logistics and stays connected; p1, the only roommate who could take the AP, is away `hours`.
    const give = (hours: number) => {
      let s = pickSkill(ship(makeSeats(2)), "p0", "logistics");
      s = cycleAt(must(seen(s, h(hours), "p0")), h(hours));
      expect(status(s, "p1")).not.toBeNull();
      const before = s.log.length;
      s = cycleAt(must(seen(s, h(hours + 3), "p0")), h(hours + 3), (id) => (id === "p1" ? 0 : config.maxAp));
      return { status: status(s, "p1"), gave: s.log.slice(before).some((e) => e.key === "logisticsGave") };
    };
    expect(give(inactiveAfterHours)).toEqual({ status: "inactive", gave: true });
    expect(give(superAfterHours)).toEqual({ status: "super_inactive", gave: false });
  });

  it("keeps an inactive player's passive effects, and hunger goes on", () => {
    // Seat p1 is Chun, with Mankind's Only Hope.
    let s = must(applyInput(ship(), { type: "inactivate", player: "p1" }));
    expect(dailyMoraleLoss(s, player(s, "p0"))).toBe(config.moralePerDay - config.mankindOnlyHope.moraleLossCut);
    const human = s.players.find((p) => p.role === "human" && p.id !== "p1")!.id;
    s = must(applyInput(s, { type: "inactivate", player: human }));
    player(s, human).satiety = 2;
    s = cycleAt(s, h(1), () => 0);
    expect(player(s, human).satiety).toBeLessThan(2);
  });

  it("forces players out of bed on cycle change when they go inactive or are already inactive, and on ban", () => {
    const bedIn = (s: GameState) => s.equipment.BEDROOM_A!.find((e) => e.type === "BED")!.id;
    // Going inactive at a clock cycle change gets them up silently and frees the bed; an active sleeper stays in bed.
    let s = ship();
    for (const p of s.players) p.room = "BEDROOM_A";
    const [b0, b1] = s.equipment.BEDROOM_A!.filter((e) => e.type === "BED").map((e) => e.id);
    s = mustApply(s, "p0", { type: "lie_down", equipment: b0! });
    s = mustApply(s, "p3", { type: "lie_down", equipment: b1! });
    const logBefore = s.log.length;
    s = cycleAt(must(seen(s, h(inactiveAfterHours), "p3")), h(inactiveAfterHours));
    expect([player(s, "p0").lyingIn, player(s, "p0").lyingSince, player(s, "p0").modifiers.includes("lying_down")]).toEqual([undefined, undefined, false]);
    expect(player(s, "p3").lyingIn).toBe(b1);
    // Only their going inactive is logged (#875), not the getting up.
    expect(s.log.slice(logBefore).map((e) => e.key)).toEqual(["fellAsleep", "fellAsleep", "fellAsleep"]);
    expect(applyAction(s, "p2", { type: "lie_down", equipment: b0! }).ok).toBe(true);

    // An already-inactive player in a bed (e.g. legacy state) is forced out before AP refill on cycle change.
    let legacy = ship();
    for (const p of legacy.players) p.room = "BEDROOM_A";
    const bed = bedIn(legacy);
    legacy = mustApply(legacy, "p0", { type: "lie_down", equipment: bed });
    player(legacy, "p0").inactivity = "inactive";
    legacy = cycleAt(must(seen(legacy, h(1), "p1", "p2", "p3")), h(1), () => 0);
    expect([player(legacy, "p0").lyingIn, player(legacy, "p0").modifiers.includes("lying_down")]).toEqual([undefined, false]);
    expect(player(legacy, "p0").ap).toBe(config.apPerCycle);

    // A ban (`inactivate`) also gets the player out of bed immediately.
    let banned = ship();
    for (const p of banned.players) p.room = "BEDROOM_A";
    banned = mustApply(banned, "p0", { type: "lie_down", equipment: bedIn(banned) });
    banned = must(applyInput(banned, { type: "inactivate", player: "p0" }));
    expect([player(banned, "p0").lyingIn, player(banned, "p0").modifiers.includes("lying_down")]).toEqual([undefined, false]);
  });
});
