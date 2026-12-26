import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, PRESELECTION } from "../src/config.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { joinShip, leaveShip, preselectionDeadline } from "../src/preselection.ts";
import { applyInput } from "../src/replay.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import { statusesOf } from "../src/statuses.ts";
import type { GameConfig, GameState, PreselectionRules, Seat } from "../src/types.ts";
import { makeSeats, must, nextCycle, noHunters, noIncidents, player, noAlternates } from "./support.ts";

// Leaving the ship during pre-selection, and taking the body over (#529, owner 2026-11-28).

const SMALL: PreselectionRules = { ...PRESELECTION, seats: 4 };
const config: GameConfig = noHunters(noIncidents({ ...DEFAULT_CONFIG, preselection: SMALL, ship: { ...DEFAULT_CONFIG.ship, oxygen: { ...DEFAULT_CONFIG.ship.oxygen, perCycle: 0 } } }));

function ship(n: number, rules: PreselectionRules = SMALL, seed = 7): GameState {
  let s = createGame([], noAlternates({ ...config, preselection: rules }), seed);
  for (const seat of makeSeats(n)) s = must(joinShip(s, seat));
  return s;
}
function toDeadline(s: GameState): GameState {
  const deadline = preselectionDeadline(s, s.config.preselection!);
  while (s.cycle < deadline) s = nextCycle(s);
  return s;
}
/** The seat a new account takes `id`'s body with. */
function taker(s: GameState, id: string, name = "Newcomer"): Seat {
  const p = player(s, id);
  return { id, name, isBot: false, character: p.character };
}
const carried = (s: GameState, id: string) => s.items.filter((i) => i.at.kind === "player" && i.at.id === id);
const mush = (s: GameState) => s.players.filter((p) => p.role === "mush").map((p) => p.id);

describe("leaving the ship", () => {
  it("leaves the body unclaimed and inactive where it stands, dropping what it carries but its own items, with a room-only line naming the character", () => {
    let s = ship(3);
    const room = player(s, "p1").room;
    // Its own items stay on the body: the private iTrackie, an owned blaster.
    const kept = carried(s, "p1").map((i) => i.id);
    expect(s.items.filter((i) => kept.includes(i.id)).map((i) => i.privateTo)).toContain("p1");
    s.items.push({ id: "item-900", type: "customized_blaster", at: { kind: "player", id: "p1" }, owner: "p1" });
    kept.push("item-900");
    s.items.push({ id: "item-901", type: "camera", at: { kind: "player", id: "p1" }, hiddenBy: "p1" }, { id: "item-902", type: "blaster", at: { kind: "player", id: "p1" } });
    const items = ["item-901", "item-902"];
    s = must(leaveShip(s, "p1"));
    const p = player(s, "p1");
    expect([p.unclaimed, p.inactivity, p.room, p.alive, p.current, p.queue]).toEqual([true, "inactive", room, true, null, []]);
    expect(statusesOf(s, p)).toEqual(expect.arrayContaining(["unclaimed", "inactive"]));
    expect(carried(s, "p1").map((i) => i.id).sort()).toEqual(kept.sort());
    for (const id of items) {
      const item = s.items.find((i) => i.id === id)!;
      expect(item.at).toEqual({ kind: "room", id: room });
      expect(item.hiddenBy).toBeUndefined();
    }
    const line = s.log.at(-1)!;
    expect([line.key, line.params, line.room, line.visibleTo]).toEqual(["leftShip", { name: p.character }, room, "all"]);
    // Still on the ship's books: same seat, same character, still in pre-selection.
    expect(s.players.map((q) => q.id)).toEqual(["p0", "p1", "p2"]);
    expect(s.preselection).toBe(true);
  });

  it("is public: everyone sees the body unclaimed, wherever they are", () => {
    const s = must(leaveShip(ship(3), "p1"));
    expect(viewFor(s, "p0").players.find((o) => o.id === "p1")!.unclaimed).toBe(true);
    expect(viewFor(s, "p0").players.find((o) => o.id === "p2")!.unclaimed).toBeUndefined();
  });

  it("goes through the replay's `leave` input", () => {
    const s = must(applyInput(ship(3), { type: "leave", player: "p2" }));
    expect(player(s, "p2").unclaimed).toBe(true);
  });

  it("is refused after selection, in single player, for the dead, for an unclaimed body and for nobody", () => {
    const selected = ship(4);
    expect(selected.preselection).toBe(false);
    expect(leaveShip(selected, "p0")).toEqual({ ok: false, error: "ship_closed" });
    expect(leaveShip(createGame(makeSeats(3), noIncidents(DEFAULT_CONFIG), 1), "p0")).toEqual({ ok: false, error: "ship_closed" });
    const s = ship(3);
    player(s, "p0").alive = false;
    expect(leaveShip(s, "p0")).toEqual({ ok: false, error: "dead" });
    const left = must(leaveShip(s, "p1"));
    expect(leaveShip(left, "p1")).toEqual({ ok: false, error: "unclaimed" });
    expect(leaveShip(left, "p9")).toEqual({ ok: false, error: "no_player" });
  });

  it("never wakes the body when the server reports its seat seen", () => {
    const s = must(applyInput(must(leaveShip(ship(3), "p1")), { type: "seen", players: ["p0", "p1"], at: 5 }));
    expect([player(s, "p1").inactivity, player(s, "p1").lastSeenAt]).toEqual(["inactive", undefined]);
  });

  it("gets the player up from their bed silently, freeing the bed for others", () => {
    let s = ship(3);
    for (const p of s.players) p.room = "BEDROOM_A";
    const bed = s.equipment.BEDROOM_A!.find((e) => e.type === "BED")!.id;
    s = must(applyAction(s, "p1", { type: "lie_down", equipment: bed }));
    expect(player(s, "p1").lyingIn).toBe(bed);
    const logLen = s.log.length;
    s = must(leaveShip(s, "p1"));
    const p = player(s, "p1");
    expect([p.lyingIn, p.lyingSince, p.modifiers.includes("lying_down")]).toEqual([undefined, undefined, false]);
    expect(s.log.slice(logLen).map((e) => e.key)).toEqual(["leftShip"]);
    expect(applyAction(s, "p0", { type: "lie_down", equipment: bed }).ok).toBe(true);
  });
});

describe("taking over an unclaimed body", () => {
  it("continues the body where it was left: same seat, stats, skills and room, both statuses gone, the new name", () => {
    let s = ship(3);
    s = nextCycle(s);
    player(s, "p1").skills = ["technician"];
    player(s, "p1").morale = 7;
    s = must(leaveShip(s, "p1"));
    const before = player(s, "p1");
    s = must(joinShip(s, taker(s, "p1")));
    const p = player(s, "p1");
    expect([p.unclaimed, p.inactivity, p.lastSeenAt, p.name]).toEqual([undefined, undefined, undefined, "Newcomer"]);
    expect([p.skills, p.morale, p.room, p.hp, p.ap, p.character]).toEqual([before.skills, before.morale, before.room, before.hp, before.ap, before.character]);
    expect(statusesOf(s, p)).not.toContain("unclaimed");
    expect(statusesOf(s, p)).not.toContain("inactive");
    expect(s.players).toHaveLength(3);
    // The iTrackie it kept, and no second start inventory.
    expect(carried(s, "p1").map((i) => i.type)).toEqual([ITRACKIE_ITEM]);
    const line = s.log.at(-1)!;
    expect(s.log.filter((e) => e.key === "crewAwoke" && e.params?.name === p.character)).toHaveLength(1); // only from the first join
    expect([line.key, line.params, line.room, line.visibleTo]).toEqual(["tookOverBody", { name: p.character }, p.room, "all"]);
  });

  it("needs the body's own seat id, and a claimed character still refuses", () => {
    const s = must(leaveShip(ship(3), "p1"));
    expect(joinShip(s, { ...taker(s, "p1"), id: "p3" })).toEqual({ ok: false, error: "duplicate_seat" });
    expect(joinShip(s, { ...taker(s, "p0"), id: "p3" })).toEqual({ ok: false, error: "character_taken" });
  });

  it("can be the same account taking its own body back", () => {
    let s = must(leaveShip(ship(3), "p1"));
    s = must(joinShip(s, taker(s, "p1", "Player 1")));
    expect(player(s, "p1").name).toBe("Player 1");
    expect(must(leaveShip(s, "p1")).players.find((p) => p.id === "p1")!.unclaimed).toBe(true);
  });

  it("gives the taker exactly the seat's view, with no account name in the lines", () => {
    let s = must(leaveShip(ship(3), "p1"));
    s = must(joinShip(s, taker(s, "p1")));
    // The view depends on the seat alone: had the leaver come back instead, they would see exactly the same.
    const view = viewFor(s, "p1");
    const asLeaver = JSON.parse(JSON.stringify(s)) as GameState;
    player(asLeaver, "p1").name = "Player 1";
    expect(view).toEqual(viewFor(asLeaver, "p1"));
    expect(JSON.stringify(view)).not.toContain("Newcomer");
    expect(JSON.stringify(view)).not.toContain("Player 1");
    for (const e of s.log.filter((l) => l.key === "leftShip" || l.key === "tookOverBody")) expect(e.params).toEqual({ name: player(s, "p1").character });
    // Others see neither name either.
    expect(JSON.stringify(viewFor(s, "p0"))).not.toContain("Newcomer");
  });
});

describe("unclaimed bodies in the counts", () => {
  it("don't fill a seat: a 4-seat ship with one unclaimed body takes a fourth new joiner without selecting", () => {
    let s = must(leaveShip(ship(3), "p1"));
    s = must(joinShip(s, makeSeats(4)[3]!));
    expect([s.players.length, s.preselection]).toEqual([4, true]);
    // Taking the body over makes 4 claimed: the ship fills.
    s = must(joinShip(s, taker(s, "p1")));
    expect(s.preselection).toBe(false);
  });

  it("don't count toward the Mush count", () => {
    const rules = { ...PRESELECTION, seats: 16 };
    const nine = ship(rules.twoMushAbove + 1, rules);
    expect(mush(toDeadline(nine))).toHaveLength(2);
    expect(mush(toDeadline(must(leaveShip(nine, "p0"))))).toHaveLength(1);
  });

  it("don't count toward the stopgap, which kills every human, unclaimed bodies too", () => {
    const s = toDeadline(must(leaveShip(ship(3), "p2")));
    expect([s.phase, s.winner, s.ending]).toEqual(["ended", "mush", "humans_dead"]);
    expect(player(s, "p2").alive).toBe(false);
  });
});

describe("selection with unclaimed bodies", () => {
  it("never picks one as Mush; it stays aboard for good as an inactive human", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rules = { ...PRESELECTION, seats: 16 };
      let s = ship(6, rules, seed);
      for (const id of ["p0", "p1", "p2"]) s = must(leaveShip(s, id));
      s = toDeadline(s);
      expect(s.preselection).toBe(false);
      expect(s.phase).toBe("playing");
      for (const id of ["p0", "p1", "p2"]) {
        const p = player(s, id);
        expect([p.role, p.alive, p.unclaimed, p.inactivity === undefined]).toEqual(["human", true, true, false]);
      }
      expect(joinShip(s, taker(s, "p0"))).toEqual({ ok: false, error: "ship_closed" });
    }
  });
});
