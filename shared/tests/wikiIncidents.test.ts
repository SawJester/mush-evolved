import { describe, expect, it } from "vitest";
import { breakEquipment } from "../src/breakage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { INCIDENT_IDS, incidentPointsForDay } from "../src/incidents.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiIncidentsUrl, wikiUrl } from "../src/wiki.ts";
import { wikiEquipmentPage, wikiItemPage, wikiProbeShip } from "../src/wikiCatalog.ts";
import { WIKI_INCIDENTS, wikiBreakables, wikiIncidentBudget, wikiIncidentCost, wikiIncidentLists, wikiIncidentNumbers } from "../src/wikiIncidents.ts";

const editedConfig = () => structuredClone(DEFAULT_CONFIG) as GameConfig;

describe("wiki incident pages (#949)", () => {
  it("covers every incident, at a URL each", () => {
    expect([...WIKI_INCIDENTS]).toEqual([...INCIDENT_IDS]);
    expect(wikiUrl("en", "incidents", "oxygen_leak")).toBe("/wiki/en/incidents/oxygen_leak/");
    expect(wikiIncidentsUrl("fr")).toBe("/wiki/fr/incidents/");
  });

  it("reads its numbers from the config", () => {
    const config = editedConfig();
    config.incidents.tremor.damage = [5, 9];
    config.fire.spreadChance = 0.77;
    config.repair.oxygenLeak = 6;
    expect(wikiIncidentNumbers(config)).toMatchObject({ tremorMin: 5, tremorMax: 9, oxygenLeak: 6, chances: { spread: 0.77 } });
  });

  it("reads each incident's points and the daily budget from the config", () => {
    const config = editedConfig();
    config.incidents.catalog.fire.cost = 7;
    expect(wikiIncidentCost(config, "fire")).toBe(7);

    const { days, lastDay, growth } = wikiIncidentBudget(config);
    expect(days[0]).toEqual({ day: 1, points: incidentPointsForDay(config, 1) });
    expect(days).toHaveLength(lastDay);
    for (const later of [1, 2, 5, 10]) {
      expect(incidentPointsForDay(config, lastDay + later)).toBe(days.at(-1)!.points + later * growth);
    }
  });

  it("lists everything that can break, each with a page, and no door", () => {
    const breakables = wikiBreakables(DEFAULT_CONFIG);
    expect(breakables.map((b) => b.type).sort()).toEqual(Object.keys(DEFAULT_CONFIG.repair.chance).filter((type) => type !== "DOOR").sort());
    for (const { type } of breakables) {
      expect(wikiEquipmentPage("en", type), type).toBeDefined();
      const { state, player } = wikiProbeShip(DEFAULT_CONFIG, { kind: "equipment", type });
      const probe = state.equipment[player.room]!.at(-1)!;
      breakEquipment(state, probe);
      expect(probe.broken, type).toBe(true);
    }
    const { breakdownItems, overloadItems } = wikiIncidentLists(DEFAULT_CONFIG);
    expect(breakdownItems).toContain("myco_alarm");
    expect(overloadItems).toContain("support_drone");
    for (const type of [...breakdownItems, ...overloadItems]) expect(wikiItemPage("en", { type }), type).toBeDefined();
  });
});
