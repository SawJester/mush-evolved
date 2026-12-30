import { describe, expect, it } from "vitest";
import { NERON_MESSAGE_KEYS } from "../src/chat.ts";
import { NERON_WIKI, neronWikiPage } from "../src/neronWiki.ts";

const url = (key: string, params?: Record<string, string>, lang = "en") => neronWikiPage(lang, key, params)?.url;

describe("a NERON announcement's wiki page (#959)", () => {
  it("is found, or its absence explained, for every announcement and nothing else", () => {
    expect(Object.keys(NERON_WIKI).sort()).toEqual([...NERON_MESSAGE_KEYS].sort());
    for (const [key, entry] of Object.entries(NERON_WIKI)) {
      if (typeof entry === "function") expect(url(key, { equipment: "BED", item: "knife", title: "commander", base: "WOLF" }), key).toBeDefined();
      else {
        const why = "story" in entry ? entry.story : entry.reason;
        expect(why, key).toBeTruthy();
        expect(url(key), key).toBeUndefined();
      }
    }
  });

  it("is the most specific page there is", () => {
    expect(url("equipmentBroken", { equipment: "OXYGEN_TANK" })).toBe("/wiki/en/incidents/oxygen_leak/");
    expect(url("equipmentBroken", { equipment: "FUEL_TANK" })).toBe("/wiki/en/incidents/fuel_leak/");
    expect(url("equipmentBroken", { equipment: "ASTRO_MODULE" })).toBe("/wiki/en/equipment/astro_module/");
    expect(url("itemBroken", { item: "blaster" })).toBe("/wiki/en/items/blaster/");
    expect(url("rebelCalling", { base: "LUYTEN_CETI" })).toBe("/wiki/en/rebel_bases/luyten_ceti/");
    expect(url("titlePassed", { name: "chun", title: "commander" })).toBe("/wiki/en/titles/commander/");
  });

  it("falls back to a general page for a thing with none of its own", () => {
    expect(url("equipmentBroken", { equipment: "SUPERKUBE" })).toBe("/wiki/en/incidents/equipment_breakdown/");
    expect(url("itemBroken", { item: "no_longer_an_item" })).toBe("/wiki/en/incidents/equipment_breakdown/");
    expect(url("itemBroken")).toBe("/wiki/en/incidents/equipment_breakdown/");
    expect(url("titleVacant", { title: "comms_officer" })).toBe("/wiki/en/titles/");
  });

  it("is about the thing reported, the same as when it broke", () => {
    const report = { name: "chun", room: "BRIDGE" };
    expect(url("fireReported", report)).toBe(url("fireStarted"));
    expect(url("equipmentReported", { ...report, equipment: "OXYGEN_TANK" })).toBe(url("equipmentBroken", { equipment: "OXYGEN_TANK" }));
    expect(url("doorReported", { ...report, other: "LABORATORY" })).toBe("/wiki/en/incidents/stuck_door/");
  });

  it("doesn't tell the Pheromodem's two answers apart", () => {
    expect(url("pheromodemYes")).toBe(url("pheromodemNo"));
  });

  it("is in the reader's language, and only for announcements", () => {
    expect(url("fireStarted", undefined, "fr")).toBe("/wiki/fr/incidents/fire/");
    expect(url("examined", { item: "blaster" })).toBeUndefined();
  });
});
