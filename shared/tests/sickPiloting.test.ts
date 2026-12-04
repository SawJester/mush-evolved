import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { addDisease } from "../src/diseases.ts";
import { commandId, interfaceId, patrolShip } from "../src/patrol.ts";
import { createGame } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { costOf, makeSeats, mustApply, player, testConfig } from "./support.ts";

// Slight Nausea and Gastroenteritis (owner, 2026-12-03): +1 AP each on a human's Take off, Land, Land on planet and
// Icarus launch, stacking; a Mush pays nothing extra; the patrol ship's shot is not piloting. They no longer ground.

const BAY = "SPACESHIP_BAY_A";
const LONGANE = patrolShip("PATROL_SHIP_A_0")!;
const takeoff: Action = { type: "takeoff", equipment: interfaceId(LONGANE) };
const land: Action = { type: "land", equipment: commandId(LONGANE) };
const SICK = ["slight_nausea_disease", "gastroenteritis_disease"] as const;

/** p0 (a human Pilot) in Bay Alpha. */
function ship(): GameState {
  const s = createGame(makeSeats(3), testConfig({ patrol: { cleanChance: 1 } }), 3);
  const p0 = player(s, "p0");
  p0.room = BAY;
  p0.skills = ["pilot"];
  p0.role = "human";
  return s;
}

/** What `action` would cost p0, straight from the action's own price (offered or not). */
const priceOf = (s: GameState, action: Action) => ACTIONS[action.type]!.cost(s, player(s, "p0"), action as never).ap;

describe("sick piloting", () => {
  it("pins the surcharge", () => {
    expect(DEFAULT_CONFIG.patrol.sickPilotingApSurcharge).toBe(1);
  });

  for (const disease of SICK) {
    it(`${disease} makes Take off, Land, Land on planet and the Icarus launch cost more for a human, but not the shot`, () => {
      const s = ship();
      const surcharge = s.config.patrol.sickPilotingApSurcharge;
      const piloting: Action[] = [takeoff, land, { type: "land_on_planet", equipment: commandId(LONGANE) }, { type: "icarus_takeoff" }];
      const shot: Action = { type: "patrol_attack", equipment: commandId(LONGANE), hunter: "h1" };
      const before = [...piloting, shot].map((a) => priceOf(s, a));
      addDisease(s, player(s, "p0"), disease);
      expect([...piloting, shot].map((a) => priceOf(s, a))).toEqual([...before.slice(0, 4).map((ap) => ap + surcharge), before[4]]);
    });
  }

  it("stacks when a human has both, and is still offered and can be flown", () => {
    const s = ship();
    const { patrol } = s.config;
    for (const d of SICK) addDisease(s, player(s, "p0"), d);
    expect(costOf(s, "p0", takeoff)).toEqual({ ap: patrol.takeoff.cost.ap + 2 * patrol.sickPilotingApSurcharge, mp: 0 });
    player(s, "p0").ap = 10;
    const out = mustApply(s, "p0", takeoff);
    expect(player(out, "p0").ap).toBe(10 - patrol.takeoff.cost.ap - 2 * patrol.sickPilotingApSurcharge);
    expect(costOf(out, "p0", land)?.ap).toBe(patrol.land.cost.ap + 2 * patrol.sickPilotingApSurcharge);
  });

  it("costs a Mush nothing extra", () => {
    const s = ship();
    player(s, "p0").role = "mush";
    for (const d of SICK) addDisease(s, player(s, "p0"), d);
    expect(costOf(s, "p0", takeoff)?.ap).toBe(s.config.patrol.takeoff.cost.ap);
  });

  it("refuses an unaffordable sick takeoff and leaves the state unchanged", () => {
    const s = ship();
    addDisease(s, player(s, "p0"), "slight_nausea_disease");
    player(s, "p0").ap = s.config.patrol.takeoff.cost.ap;
    const before = JSON.stringify(s);
    expect(ACTIONS.takeoff.check(s, player(s, "p0"), takeoff as never)).not.toBeNull();
    expect(JSON.stringify(s)).toBe(before);
  });
});
