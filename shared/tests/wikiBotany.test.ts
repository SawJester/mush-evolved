import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { plantControllerWorking, sickenablePlants } from "../src/botany.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { PROJECT_COMPLETE, projectStatus } from "../src/projects.ts";
import { createGame } from "../src/rules.ts";
import type { GameConfig, GameState, PlayerState } from "../src/types.ts";
import { wikiUrl } from "../src/wiki.ts";
import { BOTANY_ACTIONS, WIKI_PLANT_PROJECTS, wikiBotanyActions, wikiBotanyNumbers } from "../src/wikiBotany.ts";
import { WIKI_PLANT_PROBE, wikiProbeAction, wikiProbeShip } from "../src/wikiCatalog.ts";
import { WIKI_INCIDENTS } from "../src/wikiIncidents.ts";
import { WIKI_BOTANY_PAGE, WIKI_MECHANICS_PAGES, wikiIncidentMechanics, wikiMechanicsIncidents } from "../src/wikiMechanics.ts";
import { makeSeats, nextCycle, testConfig } from "./support.ts";

const editedConfig = () => structuredClone(DEFAULT_CONFIG) as GameConfig;
const { botany } = DEFAULT_CONFIG;

describe("wiki botany page (#907)", () => {
  it("reads each action's price and risks from the rules", () => {
    expect(wikiBotanyActions(DEFAULT_CONFIG)).toEqual([
      { action: "sow", ap: botany.sow.cost.ap, dirtyChance: botany.dirtyChance, injuryChance: 0 },
      { action: "water", ap: botany.water.cost.ap, dirtyChance: botany.dirtyChance, injuryChance: 0 },
      { action: "treat", ap: botany.treat.cost.ap, dirtyChance: botany.dirtyChance, injuryChance: botany.treat.injuryChance },
      { action: "graft", ap: botany.graft.cost.ap, dirtyChance: botany.graft.dirtyChance, injuryChance: 0, requires: { skill: "botanic" } },
    ]);
    const config = editedConfig();
    config.botany.water.cost.ap = 3;
    expect(wikiBotanyActions(config).find(({ action }) => action === "water")?.ap).toBe(3);
  });

  it("is right that a gardening point pays for every one of them, outside the garden too", () => {
    for (const entry of BOTANY_ACTIONS) {
      const { state, player } = wikiProbeShip(DEFAULT_CONFIG, WIKI_PLANT_PROBE);
      if (entry.action === "sow") delete state.items.at(-1)!.plant;
      player.resources.garden = 1;
      expect(player.room).not.toBe(botany.gardenRoom);
      const def = ACTIONS[entry.action] as unknown as { cost(s: GameState, p: PlayerState, a: unknown): unknown };
      expect(def.cost(state, player, wikiProbeAction(entry, player.id)), entry.action).toMatchObject({ ap: 0, paidBy: "garden" });
    }
  });

  it("reads its numbers from the config, and gives no grow time but the banana's", () => {
    const config = editedConfig();
    config.botany.diseaseDeathCycles = 9;
    config.startBrokenEquipment = [];
    expect(wikiBotanyNumbers(config)).toMatchObject({ deathCycles: 9, terminalStartsBroken: false });
    expect(wikiBotanyNumbers(DEFAULT_CONFIG).terminalStartsBroken).toBe(true);
    expect(Object.keys(botany.growCycles)).toEqual(["fruit_banana"]);
  });

  it("is the same whatever the seed", () => {
    expect(wikiBotanyActions(DEFAULT_CONFIG, 7)).toEqual(wikiBotanyActions(DEFAULT_CONFIG, 1234));
  });
});

describe("the NERON projects on the botany page", () => {
  /** A garden with a young and an adult plant and the project done, at the last cycle of the day. */
  function garden(project: string, working: boolean): GameState {
    const config = testConfig({ mushCount: 0, startItems: DEFAULT_CONFIG.startItems, project: { heatLamp: { extraFruitChance: 1 } } });
    const state = createGame(makeSeats(3), config, 3);
    const terminal = state.equipment[botany.gardenRoom]!.find((e) => e.type === "PLANT_CONTROLLER")!;
    terminal.broken = !working;
    state.projects[project as keyof typeof state.projects] = PROJECT_COMPLETE;
    state.items.find((item) => item.plant)!.plant!.age = 0;
    state.cycle = config.cyclesPerDay;
    expect(plantControllerWorking(state)).toBe(working);
    return state;
  }
  /** What the project can change: which plants can fall sick, how far the young one grew and the fruit made in a day. */
  function outcome(project: string, working: boolean) {
    const state = garden(project, working);
    const next = nextCycle(state);
    return {
      sickenable: sickenablePlants(state).length,
      age: next.items.find((item) => item.plant)?.plant?.age,
      fruit: next.items.filter((item) => item.type === "fruit_banana").length,
    };
  }

  it("are built, and need the Hydroponics center except the extra hydropots", () => {
    for (const id of WIKI_PLANT_PROJECTS) {
      expect(projectStatus(id), id).toBe("full");
      const changes = JSON.stringify(outcome(id, true)) !== JSON.stringify(outcome(id, false));
      expect(changes, id).toBe(id !== "EXTRA_HYDROPONPOTS");
    }
  });
});

describe("wiki mechanics pages and their incidents", () => {
  it("links Plant disease and the botany page both ways", () => {
    expect(wikiMechanicsIncidents(WIKI_BOTANY_PAGE)).toEqual(["plant_disease"]);
    expect(wikiIncidentMechanics("plant_disease")).toEqual([WIKI_BOTANY_PAGE]);
    expect(wikiUrl("fr", "mechanics", WIKI_BOTANY_PAGE)).toBe("/wiki/fr/mechanics/botany/");
  });

  it("never links one way only", () => {
    for (const id of WIKI_INCIDENTS) {
      for (const page of WIKI_MECHANICS_PAGES) {
        expect(wikiMechanicsIncidents(page).includes(id), `${page} ${id}`).toBe(wikiIncidentMechanics(id).includes(page));
      }
    }
  });
});
