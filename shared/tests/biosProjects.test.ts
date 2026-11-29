// NERON BIOS Projects tab (#539): the NERON Admin switches finished ongoing projects off and on.

import { describe, expect, it } from "vitest";
import { turretRechargePerCycle } from "../src/hunters.ts";
import { BIOS_EXEMPT_PROJECTS, isToggleableProject, loseProject, neronParticipationCycle, ONE_TIME_PROJECTS, toggleableProjects } from "../src/projectEffects.ts";
import { PROJECT_COMPLETE, projectActive, projectDone, type ProjectId } from "../src/projects.ts";
import { parseGameMessage } from "../src/protocol.ts";
import { firesDetected } from "../src/reports.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, GameState } from "../src/types.ts";
import { clone, costOf, makeSeats, must, offered, QUIET_CONFIG } from "./support.ts";

const TERMINAL = "NEXUS_ROOM:NERON_BIOS_TERM";
const toggle = (project: ProjectId, value: boolean): Action => ({ type: "set_bios", equipment: TERMINAL, option: "project", project, value });

/** Three players in the Nexus; p0 is the NERON Admin. FIRE_SENSOR and TURRET_EXTRA_FIRERATE are finished. */
function ship(): GameState {
  const s = createGame(makeSeats(3), QUIET_CONFIG, 7);
  for (const p of s.players) p.room = "NEXUS_ROOM";
  s.titles.neron_admin = "p0";
  s.projects.FIRE_SENSOR = PROJECT_COMPLETE;
  s.projects.TURRET_EXTRA_FIRERATE = PROJECT_COMPLETE;
  return s;
}

const projectOffers = (s: GameState, id: string) => offered(s, id).filter((a) => a.type === "set_bios" && a.option === "project");

describe("NERON BIOS projects", () => {
  it("lists every ongoing project but the one-time ones and the exempt ones", () => {
    expect(BIOS_EXEMPT_PROJECTS).toEqual(["NOISE_REDUCER", "AUXILIARY_TERMINAL", "ICARUS_LARGER_BAY", "PLASMA_SHIELD"]);
    for (const id of [...ONE_TIME_PROJECTS, ...BIOS_EXEMPT_PROJECTS]) expect(isToggleableProject(id)).toBe(false);
    expect(isToggleableProject("FIRE_SENSOR")).toBe(true);
  });

  it("offers the NERON Admin a free switch for each finished toggleable project, on by default", () => {
    const s = ship();
    s.projects.NOISE_REDUCER = PROJECT_COMPLETE;
    s.projects.FOOD_RETAILER = PROJECT_COMPLETE;
    s.projects.DOOR_SENSOR = 50;
    expect(toggleableProjects(s)).toEqual(["TURRET_EXTRA_FIRERATE", "FIRE_SENSOR"]);
    expect(projectOffers(s, "p0")).toEqual([toggle("TURRET_EXTRA_FIRERATE", false), toggle("FIRE_SENSOR", false)]);
    expect(projectOffers(s, "p1")).toEqual([]);
    expect(costOf(s, "p0", toggle("FIRE_SENSOR", false))).toEqual({ ap: 0, mp: 0 });
  });

  it("parses the project option and rejects an unknown project or a non-boolean value", () => {
    const action = toggle("FIRE_SENSOR", false);
    expect(parseGameMessage(JSON.stringify({ type: "action", action }))).toEqual({ type: "action", action });
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { ...action, project: "NOPE" } }))).toBeNull();
    expect(parseGameMessage(JSON.stringify({ type: "action", action: { ...action, value: "off" } }))).toBeNull();
  });

  it("switching off stops the effect but keeps the project finished; switching on resumes it", () => {
    const s = ship();
    const base = s.config.turrets.rechargePerCycle;
    expect(firesDetected(s)).toBe(true);
    expect(turretRechargePerCycle(s)).toBeGreaterThan(base);
    const off = must(applyAction(must(applyAction(s, "p0", toggle("FIRE_SENSOR", false))), "p0", toggle("TURRET_EXTRA_FIRERATE", false)));
    expect(off.bios.disabledProjects).toEqual(["FIRE_SENSOR", "TURRET_EXTRA_FIRERATE"]);
    expect(projectDone(off, "FIRE_SENSOR")).toBe(true);
    expect(projectActive(off, "FIRE_SENSOR")).toBe(false);
    expect(firesDetected(off)).toBe(false);
    expect(turretRechargePerCycle(off)).toBe(base);
    expect(projectOffers(off, "p0")).toEqual([toggle("TURRET_EXTRA_FIRERATE", true), toggle("FIRE_SENSOR", true)]);
    const on = must(applyAction(off, "p0", toggle("FIRE_SENSOR", true)));
    expect(on.bios.disabledProjects).toEqual(["TURRET_EXTRA_FIRERATE"]);
    expect(firesDetected(on)).toBe(true);
  });

  it("switching NERON participation off stops it advancing offered projects", () => {
    const s = ship();
    s.projects.NERON_PROJECT_THREAD = PROJECT_COMPLETE;
    const off = must(applyAction(s, "p0", toggle("NERON_PROJECT_THREAD", false)));
    for (const id of off.projectDeck.slice(0, 3)) off.projects[id] = 10;
    const before = clone(off);
    neronParticipationCycle(off);
    expect(off.projects).toEqual(before.projects);
  });

  it("refuses exempt, one-time, unfinished and unchanged projects, and non-admins, leaving state unchanged", () => {
    const s = ship();
    s.projects.NOISE_REDUCER = PROJECT_COMPLETE;
    s.projects.PLASMA_SHIELD = PROJECT_COMPLETE;
    s.projects.FOOD_RETAILER = PROJECT_COMPLETE;
    const before = clone(s);
    for (const action of [
      toggle("NOISE_REDUCER", false),
      toggle("PLASMA_SHIELD", false),
      toggle("FOOD_RETAILER", false),
      toggle("DOOR_SENSOR", false),
      toggle("FIRE_SENSOR", true),
    ]) {
      expect(applyAction(s, "p0", action).ok).toBe(false);
    }
    expect(applyAction(s, "p1", toggle("FIRE_SENSOR", false)).ok).toBe(false);
    expect(s).toEqual(before);
  });

  it("logs a line only the actor sees", () => {
    const s = must(applyAction(ship(), "p0", toggle("FIRE_SENSOR", false)));
    expect(s.log.at(-1)).toMatchObject({ key: "biosProjectOff", params: { project: "FIRE_SENSOR" }, visibleTo: ["p0"] });
    expect(viewFor(s, "p1").log.some((e) => e.key.startsWith("biosProject"))).toBe(false);
    const back = must(applyAction(s, "p0", toggle("FIRE_SENSOR", true)));
    expect(back.log.at(-1)).toMatchObject({ key: "biosProjectOn", visibleTo: ["p0"] });
  });

  it("a merchant taking a switched-off project clears it from the list", () => {
    const s = must(applyAction(ship(), "p0", toggle("FIRE_SENSOR", false)));
    loseProject(s, "FIRE_SENSOR");
    expect(s.bios.disabledProjects).toEqual([]);
  });

  it("shows the switched-off projects only to the living at a BIOS terminal", () => {
    const s = must(applyAction(ship(), "p0", toggle("FIRE_SENSOR", false)));
    expect(viewFor(s, "p1").bios?.disabledProjects).toEqual(["FIRE_SENSOR"]);
    s.players[2]!.room = "BRIDGE";
    const away = viewFor(s, "p2");
    expect(away.bios).toBeNull();
    expect(JSON.stringify(away)).not.toContain("disabledProjects");
    // Still finished on the ship-wide tracker.
    expect(away.projects.FIRE_SENSOR).toBe(PROJECT_COMPLETE);
  });
});
