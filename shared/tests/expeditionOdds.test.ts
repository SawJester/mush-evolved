import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { sectorEventOdds, sectorPickWeight, type ExpeditionCrew } from "../src/expeditionOdds.ts";
import { PLANET_TAGS } from "../src/planets.ts";

const rules = DEFAULT_CONFIG.expedition;
const { gear } = rules;
const nobody: ExpeditionCrew = { carried: new Set(), allHaveCompass: false, tracker: false, diplomat: false };
/** The lines that can be drawn, as [kind, weight]. */
const odds = (sector: string, crew: Partial<ExpeditionCrew> = {}, sabotaged = false) =>
  sectorEventOdds(rules, sector, rules.events[sector as keyof typeof rules.events], { ...nobody, ...crew }, sabotaged)
    .filter((o) => o.weight > 0)
    .map((o) => [o.kind, o.weight]);

describe("expedition odds", () => {
  it("are the table's own weights for a crew with nothing", () => {
    for (const [sector, table] of Object.entries(rules.events)) expect(odds(sector)).toEqual(table.map((e) => [e.kind, e.weight]));
  });

  it("one compass cancels Again; Lost needs one each", () => {
    const one = { carried: new Set([gear.compass]) };
    expect(odds("FOREST", one).map(([kind]) => kind)).toEqual(["harvest", "disease", "lost"]);
    expect(odds("FOREST", { ...one, allHaveCompass: true }).map(([kind]) => kind)).toEqual(["harvest", "disease"]);
  });

  it("a Tracker cancels Found dead, and the Babel module multiplies Artifact in its sector only", () => {
    expect(odds("LOST", { tracker: true }).map(([kind]) => kind)).not.toContain("foundDead");
    const babel = { carried: new Set([gear.babel.item]) };
    expect(odds("INTELLIGENT", babel)).toContainEqual(["artifact", 2 * gear.babel.artifactFactor]);
    expect(odds("RUINS", babel)).toEqual(odds("RUINS"));
  });

  it("an avoided Fight keeps its weight: New Sector in Intelligent life, Nothing elsewhere for a diplomat only", () => {
    const flag = { carried: new Set([gear.whiteFlag.item]) };
    expect(odds("INTELLIGENT", flag)[0]).toEqual(["newSector", 4]);
    expect(odds("INTELLIGENT", { diplomat: true })[0]).toEqual(["newSector", 4]);
    expect(odds("PREDATOR", flag)[0]).toEqual(["fight", 4]);
    expect(odds("PREDATOR", { diplomat: true })[0]).toEqual(["nothing", 4]);
  });

  it("sabotage leaves only negative events, without an avoided Fight", () => {
    expect(odds("CRISTAL_FIELD", {}, true)).toEqual([["mushTrap", 4]]);
    expect(odds("RUINS", {}, true)).toEqual([["accident", 1]]);
    expect(odds("PREDATOR", { diplomat: true }, true)).toEqual([["accident", 3]]);
    expect(odds("FRUIT_TREES", {}, true)).toEqual([]);
  });

  it("a finder multiplies its own tags' pick weight", () => {
    const [finder] = gear.finders;
    const carried = new Set([finder!.item]);
    expect(sectorPickWeight(rules, "HYDROCARBON", carried)).toBe(PLANET_TAGS.HYDROCARBON.explo * finder!.factor);
    expect(sectorPickWeight(rules, "FOREST", carried)).toBe(PLANET_TAGS.FOREST.explo);
  });
});
