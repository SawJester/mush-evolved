import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { addDisease } from "../src/diseases.ts";
import { fullViewFor, perspective, seatStarts } from "../src/fullView.ts";
import { landingWarning } from "../src/landingWarning.ts";
import { commandId, interfaceId, patrolShip } from "../src/patrol.ts";
import { PROJECT_COMPLETE } from "../src/projects.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { costOf, makeSeats, mustApply, option, player, testConfig } from "./support.ts";

// The landing warning (#832): the client asks before a pilot spends the AP they need to land.

const BAY = "SPACESHIP_BAY_A";
const LONGANE = patrolShip("PATROL_SHIP_A_0")!;
const PASIPHAE = patrolShip("PATROL_SHIP_AA_1")!;
const takeoff: Action = { type: "takeoff", equipment: interfaceId(LONGANE) };
const land: Action = { type: "land", equipment: commandId(LONGANE) };
const shoot: Action = { type: "patrol_attack", equipment: commandId(LONGANE), hunter: "h1" };
const joke = (text: string): Action => ({ type: "tell_joke", target: "p1", text });

/** p0, a human Pilot, in Bay Alpha with `ap`; p1 beside them. */
function docked(ap: number): GameState {
  const s = createGame(makeSeats(3), testConfig({ patrol: { cleanChance: 1 } }), 3);
  const p0 = player(s, "p0");
  p0.room = player(s, "p1").room = BAY;
  p0.skills = ["pilot"];
  p0.role = "human";
  p0.ap = ap;
  return s;
}

/** p0 in flight with `ap`, one hunter to shoot at. */
function flying(ap: number): GameState {
  const s = mustApply(docked(12), "p0", takeoff);
  player(s, "p0").ap = ap;
  s.hunters.list = [{ id: "h1", type: "hunter", hp: 6 } as GameState["hunters"]["list"][number]];
  return s;
}

const warn = (s: GameState, action: Action, sent: Action[] = []) => landingWarning(viewFor(s, "p0"), action, sent);
const queued = (action: Action) => ({ action, adjustment: { ap: 0, mp: 0 } });
const underWay = (action: Action) => ({ ...queued(action), since: 0, until: 1 });

describe("taking off", () => {
  it("warns below 4 AP at normal prices, with what is left, the landing cost and the wait", () => {
    expect(warn(docked(4), takeoff)).toBeNull();
    expect(warn(docked(3), takeoff)).toEqual({ left: 1, landing: 2, cycles: 1 });
    expect(warn(docked(2), takeoff)).toEqual({ left: 0, landing: 2, cycles: 2 });
  });

  it("warns for the Pasiphae too, and with the critical items choice already made", () => {
    const s = docked(3);
    player(s, "p0").room = PASIPHAE.bay;
    expect(warn(s, { type: "takeoff", equipment: interfaceId(PASIPHAE) })).toMatchObject({ left: 1 });
    expect(warn(docked(3), { ...takeoff, critical: "leave" } as Action)).toMatchObject({ left: 1 });
  });

  it("counts surcharges on both prices, and the Takeoff thruster's discount", () => {
    const sick = docked(5);
    addDisease(sick, player(sick, "p0"), "slight_nausea_disease");
    expect(warn(sick, takeoff)).toEqual({ left: 2, landing: 3, cycles: 1 });
    addDisease(sick, player(sick, "p0"), "gastroenteritis_disease");
    expect(warn(sick, takeoff)).toEqual({ left: 1, landing: 4, cycles: 3 });
    const thruster = docked(3);
    thruster.projects.PATROL_SHIP_LAUNCHER = PROJECT_COMPLETE;
    expect(warn(thruster, takeoff)).toBeNull();
  });

  it("offers the price landing really has once out, only on takeoffs and only in the pilot's own view", () => {
    for (const diseases of [[], ["slight_nausea_disease"], ["slight_nausea_disease", "gastroenteritis_disease"]] as const) {
      const s = docked(12);
      for (const d of diseases) addDisease(s, player(s, "p0"), d);
      expect(option(s, "p0", takeoff)!.landAp).toBe(costOf(mustApply(s, "p0", takeoff), "p0", land)!.ap);
      expect(viewFor(s, "p0").actions.filter((o) => o.landAp !== undefined).every((o) => o.action.type === "takeoff")).toBe(true);
      // The other player in the bay sees their own price: healthy, so the normal one.
      expect(option(s, "p1", { type: "takeoff" })?.landAp).toBe(s.config.patrol.land.cost.ap);
    }
  });

  it("is priced the same in a replay, whose state has no RNG", () => {
    const s = docked(12);
    const actions = perspective(fullViewFor(s, seatStarts(s)), "p0").actions;
    expect(actions.some((o) => o.landAp !== undefined)).toBe(true);
    expect(actions).toEqual(viewFor(s, "p0").actions);
  });

  it("never warns about anything else aboard", () => {
    const s = docked(1);
    for (const { action } of viewFor(s, "p0").actions) if (action.type !== "takeoff") expect(warn(s, action)).toBeNull();
  });
});

describe("in flight", () => {
  it("warns when the action leaves less than landing costs, even when already short", () => {
    expect(warn(flying(3), shoot)).toBeNull();
    expect(warn(flying(2), shoot)).toEqual({ left: 1, landing: 2, cycles: 1 });
    expect(warn(flying(1), shoot)).toEqual({ left: 0, landing: 2, cycles: 2 });
  });

  it("uses the landing price with surcharges", () => {
    const s = flying(3);
    addDisease(s, player(s, "p0"), "gastroenteritis_disease");
    expect(warn(s, shoot)).toEqual({ left: 2, landing: 3, cycles: 1 });
  });

  it("recognises a text action whatever was written", () => {
    const s = flying(3);
    player(s, "p0").skills.push("optimistic");
    player(s, "p1").room = LONGANE.id;
    expect(warn(s, joke("Knock knock"))).toMatchObject({ left: 1 });
  });

  it("never warns for free actions, Land, Land on planet or Eject", () => {
    const s = flying(0);
    const view = viewFor(s, "p0");
    const extra = (action: Action) => ({ ...view.actions[0]!, action, cost: { ap: 1, mp: 0 } });
    const planet: Action = { type: "land_on_planet", equipment: commandId(LONGANE) };
    const withAll = { ...view, actions: [...view.actions, extra(planet), extra({ type: "eject" })] };
    expect(landingWarning(withAll, land)).toBeNull();
    expect(landingWarning(withAll, planet)).toBeNull();
    expect(landingWarning(withAll, { type: "eject" })).toBeNull();
    const free = view.actions.filter((o) => o.cost.ap === 0);
    expect(free.length).toBeGreaterThan(0);
    for (const { action } of free) expect(landingWarning(view, action)).toBeNull();
  });

  it("never warns for the Icarus", () => {
    const view = viewFor(docked(1), "p0");
    const action: Action = { type: "icarus_takeoff" };
    expect(landingWarning({ ...view, actions: [{ ...view.actions[0]!, action, cost: { ap: 1, mp: 0 } }] }, action)).toBeNull();
  });

  it("does not warn while a skill point pays, and does once the points are used up", () => {
    const s = flying(2);
    player(s, "p0").resources.shoot = 1;
    expect(option(s, "p0", shoot)).toMatchObject({ cost: { ap: 0, paidBy: "shoot" }, apWithoutPoint: s.config.patrol.shot.cost.ap });
    expect(warn(s, shoot)).toBeNull();
    expect(warn(s, shoot, [shoot])).toMatchObject({ left: 1 });
  });
});

describe("actions ahead", () => {
  it("counts shots sent that the view doesn't show yet", () => {
    expect(warn(flying(4), shoot, [shoot])).toBeNull();
    expect(warn(flying(4), shoot, [shoot, shoot])).toMatchObject({ left: 1 });
  });

  it("counts the action under way and those queued", () => {
    const s = flying(6);
    const p0 = player(s, "p0");
    p0.skills.push("optimistic");
    player(s, "p1").room = LONGANE.id;
    expect(warn(s, shoot)).toBeNull();
    p0.current = underWay(joke("one"));
    expect(warn(s, shoot)).toBeNull();
    p0.queue = [queued(joke("two"))];
    expect(warn(s, shoot)).toMatchObject({ left: 1 });
  });

  it("leaves out an action ahead that can't be paid or is gone, as the server drops it", () => {
    expect(warn(flying(3), shoot, [{ ...shoot, hunter: "gone" } as Action])).toBeNull();
    // 1 AP: the first shot takes it, the second is dropped.
    expect(warn(flying(1), shoot, [shoot, shoot])).toEqual({ left: 0, landing: 2, cycles: 2 });
  });

  it("with Land under way, still warns about an instant shot that would take its AP, but not about what waits for it", () => {
    const s = flying(2);
    const p0 = player(s, "p0");
    p0.skills.push("optimistic");
    player(s, "p1").room = LONGANE.id;
    p0.current = underWay(land);
    expect(ACTIONS.patrol_attack.timed).toBe(false);
    expect(warn(s, shoot)).toMatchObject({ left: 1 });
    expect(ACTIONS.tell_joke.timed).toBe(true);
    expect(warn(s, joke("after"))).toBeNull();
  });
});
