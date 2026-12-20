// Equipment built by a completed research or project: the list the rules spawn from is the list the client presumes from.
import { describe, expect, it } from "vitest";
import { buildForResearch, presumedEquipment } from "../src/builtEquipment.ts";
import { completeProject } from "../src/projectEffects.ts";
import { createGame } from "../src/rules.ts";
import { makeSeats, testConfig } from "./support.ts";

const types = (list: readonly { type: string }[]) => list.map((e) => e.type).sort();

describe("presumedEquipment", () => {
  it("lists what completed researches and projects build, and nothing for unfinished ones", () => {
    expect(presumedEquipment(undefined, undefined)).toEqual([]);
    expect(types(presumedEquipment({ MYCOSCAN: 100, DRUG_DISPENSER: 99 }, { BEAT_BOX: 100, NEROX: 50 }))).toEqual(["BEAT_BOX", "MYCOSCAN"]);
  });

  it("matches what completing them builds", () => {
    const s = createGame(makeSeats(4), testConfig(), 3);
    const before = new Set(Object.values(s.equipment).flat().map((e) => e.id));
    for (const r of ["MYCOSCAN", "DRUG_DISPENSER", "SUPER_CALC"] as const) buildForResearch(s, r, "LABORATORY");
    for (const p of ["BEAT_BOX", "CALL_OF_DIRTY", "NEROX"] as const) completeProject(s, p);
    const added = Object.values(s.equipment).flat().filter((e) => !before.has(e.id));
    const all = Object.fromEntries(["MYCOSCAN", "DRUG_DISPENSER", "SUPER_CALC", "BEAT_BOX", "CALL_OF_DIRTY", "NEROX"].map((k) => [k, 100]));
    expect(types(presumedEquipment(all, all))).toEqual(types(added));
    expect(s.equipment.SICK_BAY?.some((e) => e.type === "DRUG_DISP")).toBe(true);
    expect(s.equipment.NEXUS_ROOM?.some((e) => e.type === "SUPER_CALC")).toBe(true);
  });

  it("builds each machine once", () => {
    const s = createGame(makeSeats(4), testConfig(), 3);
    buildForResearch(s, "MYCOSCAN", "LABORATORY");
    buildForResearch(s, "MYCOSCAN", "LABORATORY");
    expect(s.equipment.LABORATORY!.filter((e) => e.type === "MYCOSCAN")).toHaveLength(1);
  });
});
