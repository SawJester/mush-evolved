import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { REBEL_BASES } from "../src/rebelBases.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiRebelBasesUrl, wikiRebelBaseUrl } from "../src/wiki.ts";
import { wikiEquipmentPage, wikiItemPage } from "../src/wikiCatalog.ts";
import { wikiRebelBases, wikiRebelNumbers } from "../src/wikiRebels.ts";

describe("wiki rebel base pages (#900)", () => {
  it("covers every base in calling order, at a URL each", () => {
    const bases = wikiRebelBases(DEFAULT_CONFIG);
    expect(bases.map((b) => b.id)).toEqual([...REBEL_BASES]);
    expect(bases.map((b) => b.order)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(wikiRebelBaseUrl("en", "LUYTEN_CETI")).toBe("/wiki/en/rebel_bases/luyten_ceti/");
    expect(wikiRebelBasesUrl("fr")).toBe("/wiki/fr/rebel_bases/");
  });

  it("links only to things with a page", () => {
    for (const { id, items, equipment } of wikiRebelBases(DEFAULT_CONFIG)) {
      for (const type of items) expect(wikiItemPage("en", { type }), `${id} ${type}`).toBeDefined();
      for (const type of equipment) expect(wikiEquipmentPage("en", type), `${id} ${type}`).toBeDefined();
    }
    for (const type of ["COM_CENTER", "STELLAR_ANTENNA"]) expect(wikiEquipmentPage("en", type), type).toBeDefined();
  });

  it("reads its numbers from the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.comms.rebel.cost.ap = 5;
    config.comms.rebel.gainMax = 33;
    config.comms.rebel.windowMax = 21;
    config.antenna.brokenApSurcharge = 4;
    expect(wikiRebelNumbers(config)).toMatchObject({ ap: 5, gainMax: 33, windowMax: 21, antennaAp: 4 });
  });
});
