import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { ANY_CONSUMABLE, RESEARCH_IDS, RESEARCH_REQUIRES, researchStatus } from "../src/research.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiEquipmentPage, wikiItemPage } from "../src/wikiCatalog.ts";
import { WIKI_RESEARCH_IDS, wikiResearchBasics, wikiResearchFacts, wikiResearchPage, wikiResearchUrl } from "../src/wikiResearch.ts";
import { WIKI_ROOMS } from "../src/wikiRooms.ts";

const facts = (id: (typeof RESEARCH_IDS)[number], config: GameConfig = DEFAULT_CONFIG as GameConfig, seed = 1) => wikiResearchFacts(config, id, seed);

describe("wiki research pages (#899)", () => {
  it("has a page for every research with an effect, and none for the others", () => {
    for (const id of RESEARCH_IDS) expect(wikiResearchPage("en", id) !== undefined, id).toBe(researchStatus(id) !== "none");
    expect(wikiResearchPage("fr", "MYCOSCAN")).toBe("/wiki/fr/research/mycoscan/");
    expect(wikiResearchUrl("es")).toBe("/wiki/es/research/");
  });

  it("links every needed and produced item, equipment and room to a real page", () => {
    for (const id of WIKI_RESEARCH_IDS) {
      const { needs, consumes, items, equipment } = facts(id);
      for (const need of needs) if (typeof need === "object" && need.item !== ANY_CONSUMABLE) expect(wikiItemPage("en", { type: need.item }), need.item).toBeDefined();
      for (const type of consumes) expect(needs).toContainEqual({ item: type });
      for (const { type, room } of items) {
        expect(wikiItemPage("en", { type }), type).toBeDefined();
        expect(WIKI_ROOMS).toContain(room);
      }
      for (const { type, room } of equipment) {
        expect(wikiEquipmentPage("en", type), type).toBeDefined();
        expect(WIKI_ROOMS).toContain(room);
      }
    }
  });

  it("gives the same facts whatever the seed", () => {
    for (const id of WIKI_RESEARCH_IDS) expect(facts(id, undefined, 2)).toEqual(facts(id));
  });

  it("finds what completing a research leaves", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.research.steroidsYield = 7;
    expect(facts("STEROIDS", config).items).toEqual([{ type: "steroids", count: 7, room: "LABORATORY" }]);
    expect(facts("NATAMY_GUN")).toMatchObject({ consumes: ["blaster"], items: [{ type: "natamy_riffle", count: 1 }] });
    expect(facts("MUSHICIDE_SOAP").items).toEqual([{ type: "super_soap", count: 1, room: "LABORATORY" }]);
    expect(facts("MYCO_ALARM").items).toEqual([{ type: "myco_alarm", count: 3, room: "LABORATORY" }]);
    expect(facts("MYCOSCAN").equipment).toEqual([{ type: "MYCOSCAN", room: "LABORATORY" }]);
    expect(facts("DRUG_DISPENSER").equipment).toEqual([{ type: "DRUG_DISP", room: "SICK_BAY" }]);
    expect(facts("ANTISPORE_GAZ")).toMatchObject({ items: [], equipment: [] });
  });

  it("works out a sample's worth with the rules' formula", () => {
    // Efficiency 6, +4 per skill, then up to half as much again.
    expect(facts("STEROIDS").efficiency).toBe(12);
    expect(facts("MYCO_ALARM").gains).toEqual([
      { skills: 0, min: 6, max: 9 },
      { skills: 1, min: 10, max: 15 },
      { skills: 2, min: 14, max: 21 },
      { skills: 3, min: 18, max: 27 },
    ]);
    // The page says a sample is worth the efficiency before its random part: true only while the difficulty is 10.
    expect(DEFAULT_CONFIG.research.progress.mod).toBe(10);
  });

  it("gives the glory each research pays", () => {
    expect(facts("ANTI_MUSH_SERUM").glory).toEqual({ points: 16, chun: 4, finola: 3 });
    expect(facts("STEROIDS").glory).toEqual({});
    for (const id of WIKI_RESEARCH_IDS) expect(facts(id).glory.chun !== undefined, id).toBe(RESEARCH_REQUIRES[id]?.chun === true);
  });

  it("reads the overview's numbers from the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.research.spoilChance = 0.3;
    config.research.contaminate.cost.ap = 5;
    config.research.progress.relayPenalty = 6;
    expect(wikiResearchBasics(config)).toMatchObject({ room: "LABORATORY", spoilChance: 0.3, contaminateAp: 5, repeatPenalty: 6 });
    expect(wikiResearchBasics(config).sabotageAp).toBeGreaterThan(0);
  });
});
