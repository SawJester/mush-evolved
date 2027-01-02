// The Breakage and repair page's facts (#951): every way the rules break a thing is listed, its numbers follow the config,
// and what the page says shielding does and doesn't stop is what the rules do.

import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { jellyCycle, breakRandomThings } from "../src/breakage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { INCIDENT_IDS, type IncidentId } from "../src/incidents.ts";
import { projectStatus } from "../src/projects.ts";
import { createGame } from "../src/rules.ts";
import type { GameConfig, GameState } from "../src/types.ts";
import { WIKI_INCIDENTS } from "../src/wikiIncidents.ts";
import { wikiIncidentMechanics, wikiMechanicsIncidents } from "../src/wikiMechanics.ts";
import { WIKI_BREAK_CAUSES, WIKI_REPAIR_PAGE, WIKI_REPAIR_TOOLS, wikiExplosives, wikiRepairExample, wikiRepairNumbers, type WikiBreakCause } from "../src/wikiRepair.ts";
import { src } from "./actionSource.ts";
import { makeSeats, nextCycle, testConfig } from "./support.ts";

const editedConfig = () => structuredClone(DEFAULT_CONFIG) as GameConfig;
const causes: readonly WikiBreakCause[] = WIKI_BREAK_CAUSES;
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const files = readdirSync(fileURLToPath(new URL("../src", import.meta.url)), { recursive: true, encoding: "utf8" }).filter((path) => path.endsWith(".ts"));
const filesWith = (pattern: RegExp) => files.filter((path) => pattern.test(withoutComments(src(path)))).sort();

describe("the wiki's Breakage and repair page (#951)", () => {
  it("covers every place in the rules that breaks something", () => {
    // A new file here is a new cause: add it to WIKI_BREAK_CAUSES, or to this list if it isn't one.
    expect(filesWith(/(?<!function )\b(breakEquipment|breakItem|breakDoor|breakRandomThings)\(/)).toEqual([
      "actions/attack.ts", // weapon, explosion
      "actions/sabotage.ts",
      "actions/sabotage_door.ts",
      "breakage.ts", // jelly
      "doors.ts", // the doors broken at the start
      "fire.ts",
      "incidents.ts", // breakdown, tanks, overload, door
      "invertebrateShell.ts", // explosion
      "kube.ts", // the cheat room
    ]);
  });

  it("covers every place that reads the shielding", () => {
    expect(filesWith(/shield \/ 100|\bisFortified\(/)).toEqual([
      "actions/dismantle.ts",
      "actions/sabotage.ts",
      "incidents.ts",
    ]);
  });

  it("lists the same incidents as the causes, linked both ways", () => {
    const listed = wikiMechanicsIncidents(WIKI_REPAIR_PAGE);
    expect(causes.flatMap((cause) => cause.incidents ?? []).sort()).toEqual([...listed].sort());
    for (const id of WIKI_INCIDENTS) expect(wikiIncidentMechanics(id).includes(WIKI_REPAIR_PAGE), id).toBe(listed.includes(id));
  });

  it("works the example out with the rules' own chance", () => {
    const { repair, failureMultiplier } = DEFAULT_CONFIG;
    const { base, afterFailures, asTechnician, withTool, failures } = wikiRepairExample(DEFAULT_CONFIG);
    expect(base).toBe(repair.chance.PILOT_MODULE);
    expect(afterFailures).toBeCloseTo(base * failureMultiplier ** failures);
    expect(asTechnician).toBeCloseTo(afterFailures * repair.engineerFactor);
    expect(withTool).toBeCloseTo(asTechnician * repair.wrenchFactor);
    // Under the cap, or the last step would show the cap and not the factor.
    expect(withTool).toBeLessThan(wikiRepairNumbers(DEFAULT_CONFIG).chances.most);
  });

  it("follows the config", () => {
    const config = editedConfig();
    config.repair.chance.DOOR = 0.4;
    config.repair.chance.PILOT_MODULE = 0.1;
    config.reinforce.gain.metal_scraps = 12;
    config.engineer.capPoints = 7;
    expect(wikiRepairNumbers(config)).toMatchObject({ metal: 12, pointsCap: 7, chances: { door: 0.4 } });
    expect(wikiRepairExample(config).base).toBe(0.1);
  });

  it("names the tools, the explosives, the skills and the projects the rules use", () => {
    expect([...WIKI_REPAIR_TOOLS].sort()).toEqual(["alien_can_opener", "wrench"]);
    expect(wikiExplosives(DEFAULT_CONFIG).sort()).toEqual(["grenade", "insectoid_shell", "missile_launcher"]);
    expect(filesWith(/engineerPointsPerDay: \(/)).toEqual(["modifiers/skills/engineer.ts", "modifiers/skills/maintenance_agent.ts"]);
    for (const id of ["EQUIPMENT_SENSOR", "DOOR_SENSOR", "BRIC_BROC"] as const) expect(projectStatus(id), id).toBe("full");
  });
});

describe("what shielding stops, as the page says", () => {
  /** A ship where only `incident` can strike, and everything aboard has full shielding. */
  function shieldedShip(incident?: IncidentId): GameState {
    const config = structuredClone(testConfig({ mushCount: 0 })) as GameConfig;
    for (const id of INCIDENT_IDS) config.incidents.catalog[id].weight = id === incident ? 1 : 0;
    config.incidents.rollPoints = 1;
    config.fire.breakChance = 1;
    config.fire.spreadChance = 0;
    config.startBrokenEquipment = [];
    const state = createGame(makeSeats(3), config, 3);
    state.items = [];
    for (const equipment of Object.values(state.equipment).flat()) equipment.shield = 100;
    state.incidentPoints = incident ? config.incidents.catalog[incident].cost : 0;
    return state;
  }
  const broken = (state: GameState) => Object.values(state.equipment).flat().filter((equipment) => equipment.broken).length;
  const ROOM = "REFECTORY";

  for (const cause of causes) {
    for (const id of cause.incidents ?? []) {
      if (id === "stuck_door" || id === "fire") continue; // A door has no shielding, and a fire breaks things later.
      it(`${id}: ${cause.shielded ? "stopped" : "not stopped"}`, () => {
        const state = shieldedShip(id);
        expect(broken(nextCycle(state)) > 0).toBe(!cause.shielded);
      });
    }
  }

  it("fire, explosions and green jelly: not stopped", () => {
    const burning = shieldedShip();
    burning.fires.push(ROOM);
    expect(broken(nextCycle(burning))).toBeGreaterThan(0);

    const blasted = shieldedShip();
    breakRandomThings(blasted, ROOM, 2);
    expect(broken(blasted)).toBe(2);

    const jellied = shieldedShip();
    jellied.equipment[ROOM]!.find((equipment) => equipment.type === "KITCHEN")!.jelly = 1;
    jellyCycle(jellied);
    expect(broken(jellied)).toBe(1);
  });
});
