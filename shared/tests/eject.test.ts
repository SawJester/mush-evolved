import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { chatChannels } from "../src/chat.ts";
import { destroyPatrolShip } from "../src/hunters.ts";
import { ITRACKIE_ITEM } from "../src/itemIds.ts";
import { patrolShip, shipsInFlight, spacePlace } from "../src/patrol.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, GameConfig, GameState } from "../src/types.ts";
import { costOf, giveITrackies, makeSeats, mustApply, offered, player, testConfig, type DeepPartial } from "./support.ts";

// A Mush with a spacesuit ejects from a flying patrol ship or the Pasiphae (owner, 2026-12-18, #390).

const LONGANE = patrolShip("PATROL_SHIP_A_0")!;
const PASIPHAE = patrolShip("PATROL_SHIP_AA_1")!;
const EJECT: Action = { type: "eject" };
const TERMINAL = "COMMAND_CENTER:PILOT_MODULE";
/** The actions allowed on a planet, and so in space. */
const ALLOWED = Object.entries(ACTIONS).flatMap(([type, def]) => (def.allowedOnPlanet ? [type] : []));

/** p0, a Mush with a spacesuit, flies Longane; p1 (human) waits in Bay Alpha; p2 (human) commands from the bridge. No odds by default. */
function game(overrides: DeepPartial<GameConfig> = {}): GameState {
  const s = createGame(makeSeats(3), testConfig({ patrol: { eject: { injuryChance: 0, dirtyChance: 0 } }, ...overrides }), 7);
  for (const p of s.players) p.role = "human";
  const p0 = player(s, "p0");
  p0.role = "mush";
  p0.room = LONGANE.id;
  s.patrolShips[LONGANE.id]!.out = true;
  player(s, "p1").room = LONGANE.bay;
  player(s, "p2").room = "COMMAND_CENTER";
  s.titles.commander = "p2";
  s.ship.combustion = 2;
  s.items.push({ id: "suit", type: "space_suit", at: { kind: "player", id: "p0" } });
  return s;
}

const ejects = (s: GameState, id = "p0") => offered(s, id).some((a) => a.type === "eject");

describe("eject numbers", () => {
  it("costs 1 AP, with a 25% injury and a 25% dirty chance", () => {
    const { cost, injuryChance, dirtyChance } = testConfig().patrol.eject;
    expect([cost.ap, injuryChance, dirtyChance]).toEqual([1, 0.25, 0.25]);
  });
});

describe("who can eject", () => {
  it("a Mush with a working spacesuit aboard a patrol ship or the Pasiphae in flight, for its AP", () => {
    const s = game();
    expect(ejects(s)).toBe(true);
    expect(costOf(s, "p0", EJECT)).toEqual({ ap: s.config.patrol.eject.cost.ap, mp: 0 });
    const pasiphae = game();
    player(pasiphae, "p0").room = PASIPHAE.id;
    pasiphae.patrolShips[PASIPHAE.id]!.out = true;
    expect(ejects(pasiphae)).toBe(true);
  });

  it("is hidden, not refused, for a human, without a suit, with a broken suit, docked, on a planet, or aboard the Daedalus", () => {
    const cases: ((s: GameState) => void)[] = [
      (s) => (player(s, "p0").role = "human"),
      (s) => (s.items = s.items.filter((i) => i.id !== "suit")),
      (s) => (s.items.find((i) => i.id === "suit")!.broken = true),
      (s) => (s.patrolShips[LONGANE.id]!.out = false),
      (s) => (s.patrolShips[LONGANE.id]!.onPlanet = "planet-1"),
      (s) => (player(s, "p0").room = "LABORATORY"),
    ];
    for (const change of cases) {
      const s = game();
      change(s);
      expect(ejects(s)).toBe(false);
      expect(viewFor(s, "p0").actions.some((o) => o.action.type === "eject")).toBe(false);
      expect(ACTIONS.eject!.check(s, player(s, "p0"), EJECT)).not.toBeNull();
    }
  });
});

describe("ejecting", () => {
  it("puts the player in their own space place with everything they carry; the empty ship stays in flight", () => {
    const s = game();
    s.items.push({ id: "drug", type: "drug_0", at: { kind: "player", id: "p0" } });
    const next = mustApply(s, "p0", EJECT);
    expect(player(next, "p0")).toMatchObject({ alive: true, room: spacePlace("p0"), ap: player(s, "p0").ap - s.config.patrol.eject.cost.ap });
    expect(next.items.filter((i) => i.at.kind === "player" && i.at.id === "p0").map((i) => i.id).sort()).toEqual(["drug", "suit"]);
    expect(shipsInFlight(next)).toEqual([LONGANE]);
    expect(next.patrolShips[LONGANE.id]).toMatchObject({ out: true, destroyed: false });
  });

  it("leaves no log line, no announcement and nothing in the action history", () => {
    const s = game();
    const next = mustApply(s, "p0", EJECT);
    expect(next.log.length).toBe(s.log.length);
    expect(next.chat.length).toBe(s.chat.length);
    expect(player(next, "p0").history).toEqual(player(s, "p0").history);
  });

  it("rolls the injury and dirt chances", () => {
    const next = mustApply(game({ patrol: { eject: { injuryChance: 1, dirtyChance: 1 } } }), "p0", EJECT);
    expect(player(next, "p0").statuses).toContain("dirty");
    expect(viewFor(next, "p0").log.some((e) => e.key === "randomInjury")).toBe(true);
  });
});

describe("in space", () => {
  it("allows only the actions allowed on a planet; eating needs the food in hand", () => {
    const s = mustApply(game(), "p0", EJECT);
    s.items.push({ id: "ration", type: "cooked_ration", at: { kind: "player", id: "p0" } });
    const types = offered(s, "p0").map((a) => a.type);
    expect(types.filter((t) => !ALLOWED.includes(t))).toEqual([]);
    expect(types).toContain("consume");
    expect(types).not.toContain("eject");
  });

  it("gives global chat only with a carried iTrackie: the flying-ship exception doesn't apply", () => {
    const s = mustApply(game(), "p0", EJECT);
    expect(chatChannels(s, player(s, "p0"))).not.toContain("global");
    s.items.push({ id: "it", type: ITRACKIE_ITEM, at: { kind: "player", id: "p0" }, owner: "p0" });
    expect(chatChannels(s, player(s, "p0"))).toContain("global");
  });

  // The vanishing dot (and ACTOPI's missing room) is a tell the owner accepted (2026-12-18): the player is shown nowhere.
  it("shows nobody where the ejected player is, ACTOPI and iTrackie included", () => {
    const s = giveITrackies(mustApply(game(), "p0", EJECT));
    s.bios.actopi = true;
    for (const id of ["p1", "p2"]) {
      const view = viewFor(s, id);
      expect(view.players.find((p) => p.id === "p0")).not.toHaveProperty("room");
      expect(view.players.find((p) => p.id === "p0")).toMatchObject({ alive: true });
      expect(view.unidentified).toEqual([]);
      expect(JSON.stringify(view)).not.toContain("SPACE:");
    }
    // Before ejecting, ACTOPI showed the pilot in the ship.
    const before = giveITrackies(game());
    before.bios.actopi = true;
    expect(viewFor(before, "p1").players.find((p) => p.id === "p0")).toMatchObject({ room: LONGANE.id });
  });

  it("dies on a jump (travel or leaving orbit), with what they carry; the empty ship is lost", () => {
    for (const jump of [{ type: "travel", equipment: TERMINAL }, { type: "leave_orbit", equipment: TERMINAL }] as Action[]) {
      const s = mustApply(game(), "p0", EJECT);
      if (jump.type === "leave_orbit") s.navigation.orbit = "planet-x";
      const next = mustApply(s, "p2", jump);
      expect(player(next, "p0")).toMatchObject({ alive: false, deathCause: "abandoned" });
      expect(next.items.some((i) => i.id === "suit")).toBe(false);
      expect(next.items.some((i) => i.at.kind === "room" && i.at.id === spacePlace("p0"))).toBe(false);
      expect(next.patrolShips[LONGANE.id]).toMatchObject({ destroyed: true });
    }
  });

  it("dies on a jump with Magnetic Net too, which brings the ship home empty", () => {
    const s = mustApply(game(), "p0", EJECT);
    s.projects.MAGNETIC_NET = 100;
    const next = mustApply(s, "p2", { type: "travel", equipment: TERMINAL });
    expect(player(next, "p0")).toMatchObject({ alive: false, deathCause: "abandoned" });
    expect(next.patrolShips[LONGANE.id]).toMatchObject({ out: false, destroyed: false });
    expect(next.log.some((e) => e.key === "patrolLanded")).toBe(false);
  });

  it("survives the empty ship being shot down", () => {
    const s = mustApply(game(), "p0", EJECT);
    destroyPatrolShip(s, LONGANE, "patrolDestroyed");
    expect(s.patrolShips[LONGANE.id]!.destroyed).toBe(true);
    expect(player(s, "p0")).toMatchObject({ alive: true, room: spacePlace("p0") });
  });
});
