import { describe, expect, it } from "vitest";
import { CHARACTERS } from "../src/characters.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { SUCCESSION, TITLE_IDS } from "../src/titles.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiTitlesUrl } from "../src/wiki.ts";
import { wikiEquipmentPage } from "../src/wikiCatalog.ts";
import { WIKI_TITLE_PAGES, WIKI_TITLES_WITHOUT_PAGE, wikiCommanderFacts, wikiTitlePage, wikiTitlesFacts } from "../src/wikiTitles.ts";

describe("wiki title pages (#904)", () => {
  it("has a page for every title, or a reason for having none", () => {
    expect([...WIKI_TITLE_PAGES, ...Object.keys(WIKI_TITLES_WITHOUT_PAGE)].sort()).toEqual([...TITLE_IDS].sort());
  });

  it("builds its URLs, and links only a title with a page", () => {
    expect(wikiTitlesUrl("fr")).toBe("/wiki/fr/titles/");
    expect(wikiTitlePage("en", "commander")).toBe("/wiki/en/titles/commander/");
    for (const id of TITLE_IDS) expect(wikiTitlePage("en", id) !== undefined).toBe((WIKI_TITLE_PAGES as readonly string[]).includes(id));
  });

  it("lists every title with its whole line of succession and its terminal", () => {
    const { titles } = wikiTitlesFacts(DEFAULT_CONFIG);
    expect(titles.map((t) => t.id)).toEqual([...TITLE_IDS]);
    expect(titles.map((t) => t.terminal)).toEqual(["PILOT_MODULE", "NERON_BIOS_TERM", "COM_CENTER"]);
    for (const t of titles) {
      expect(t.line).toEqual(SUCCESSION[t.id]);
      expect([...t.line].sort()).toEqual(CHARACTERS.map((c) => c.id).sort());
      expect(wikiEquipmentPage("en", t.terminal)).toBeDefined();
    }
  });

  it("reads how titles move and what a hack takes from the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.coup.cost.ap = 9;
    config.anathema.cost.ap = 8;
    config.hack.successChance = 0.11;
    config.hack.cost.ap = 7;
    config.inactivity.inactiveAfterHours = 30;
    expect(wikiTitlesFacts(config)).toMatchObject({ coup: { ap: 9 }, anathemaAp: 8, hack: { ap: 7, chance: 0.11 }, inactiveAfterHours: 30 });
    expect(wikiTitlesFacts(config).coup.rooms.length).toBeGreaterThan(0);
  });

  it("reads the Commander's numbers from the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.navigation.turn.cost.ap = 4;
    config.navigation.leaveOrbit.fuel = 3;
    config.commanderMission.apGranted = 5;
    config.commanderMission.devotedBonusAp = 2;
    config.pilgred.edenCost.ap = 6;
    config.eden.compute.fragments = 7;
    expect(wikiCommanderFacts(config)).toMatchObject({ turnAp: 4, leaveOrbit: { fuel: 3 }, mission: { granted: 5, devotedAp: 7 }, edenAp: 6, compute: { fragments: 7 } });
    expect(wikiCommanderFacts(config).rooms.length).toBeGreaterThan(0);
  });

  it("puts every kind of hunter in one group by whether it follows a trip", () => {
    const { some, all, never } = wikiCommanderFacts(DEFAULT_CONFIG).hunters;
    expect([...some, ...all, ...never].sort()).toEqual(Object.keys(DEFAULT_CONFIG.hunters.types).sort());
    expect(some).toContain("hunter");
    expect(all).toEqual(["trax"]);
  });
});
