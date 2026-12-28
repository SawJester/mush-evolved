import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { PLANET_TAGS } from "../src/planets.ts";
import { SKILLS } from "../src/skills.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiSectorsUrl, wikiSectorUrl } from "../src/wiki.ts";
import { wikiItemPage } from "../src/wikiCatalog.ts";
import { WIKI_DISEASE_IDS } from "../src/wikiDiseases.ts";
import { WIKI_SECTORS, wikiCreatures, wikiExpeditionFacts, wikiSectorFacts, type WikiSectorEvent } from "../src/wikiSectors.ts";

const facts = (tag: (typeof WIKI_SECTORS)[number], config: GameConfig = DEFAULT_CONFIG as GameConfig) => wikiSectorFacts(config, tag);
const sum = (events: readonly WikiSectorEvent[], field: "chance" | "sabotaged") => events.reduce((n, e) => n + e[field], 0);
const chance = (events: readonly WikiSectorEvent[], kind: string, field: "chance" | "sabotaged" = "chance") =>
  sum(events.filter((e) => e.kind === kind), field);

describe("wiki expedition sectors (#892)", () => {
  it("covers every sector, at a URL each", () => {
    expect([...WIKI_SECTORS].sort()).toEqual(Object.keys(PLANET_TAGS).sort());
    expect(wikiSectorUrl("en", "FRUIT_TREES")).toBe("/wiki/en/sectors/fruit_trees/");
    expect(wikiSectorsUrl("fr")).toBe("/wiki/fr/sectors/");
  });

  it("gives chances that add up to 100%, sabotaged or not, whatever the crew has", () => {
    for (const tag of WIKI_SECTORS) {
      const { events, oddsChanges } = facts(tag);
      for (const table of [events, ...oddsChanges.map((c) => c.events)]) {
        expect(sum(table, "chance"), tag).toBeCloseTo(1);
        expect(sum(table, "sabotaged"), tag).toBeCloseTo(1);
      }
    }
  });

  it("merges the lines with the same result, but not different amounts", () => {
    const ocean = facts("OCEAN").events;
    expect(ocean.filter((e) => e.kind === "nothing")).toHaveLength(1);
    expect(chance(ocean, "nothing")).toBeCloseTo(0.6);
    expect(facts("OXYGEN").events.filter((e) => e.kind === "oxygen").map((e) => e.amount)).toEqual([24, 16, 8]);
  });

  it("shows what Sabotage leaves", () => {
    expect(chance(facts("CRISTAL_FIELD").events, "mushTrap", "sabotaged")).toBe(1);
    expect(chance(facts("RUINS").events, "fight", "sabotaged")).toBe(0);
    expect(facts("FRUIT_TREES").events.find((e) => e.kind === "nothing")).toMatchObject({ sabotaged: 1 });
  });

  it("lists the gear and skills that change the odds", () => {
    const who = (tag: (typeof WIKI_SECTORS)[number]) => facts(tag).oddsChanges.map((c) => [...c.items, ...c.skills, ...(c.everyone ? ["everyone"] : [])]);
    const { compass, whiteFlag, babel } = DEFAULT_CONFIG.expedition.gear;
    expect(who("FOREST")).toEqual([[compass], [compass, "everyone"]]);
    expect(who("DESERT")).toEqual([[compass]]);
    expect(who("OCEAN")).toEqual([[compass, "everyone"]]);
    expect(who("INTELLIGENT")).toEqual([[whiteFlag.item, "diplomacy", "skilful"], [babel.item]]);
    expect(who("PREDATOR")).toEqual([["diplomacy", "skilful"]]);
    expect(who("LOST")).toEqual([[compass], ["hunt"]]);
    expect(who("COLD")).toEqual([[compass, "everyone"]]);
    expect(who("HOT")).toEqual([]);
  });

  it("lists the gear and skills that change the results, only where the event exists", () => {
    const ids = (tag: (typeof WIKI_SECTORS)[number]) => facts(tag).effects.map((e) => e.id);
    expect(ids("CAVE")).toEqual(["rope", "drill", "damage"]);
    expect(ids("HOT")).toEqual(["harvest", "damage"]);
    expect(ids("MANKAROG")).toEqual(["damage", "killedLast", "resistDisease"]);
    expect(ids("CRISTAL_FIELD")).toEqual(["damage", "notLost", "resistDisease", "resistSpore"]);
    expect(ids("OXYGEN")).toEqual([]);
  });

  it("compares a sector with the average one", () => {
    const real = WIKI_SECTORS.filter((tag) => tag !== "LOST").map((tag) => facts(tag));
    for (const field of ["generated", "revealed", "explored"] as const) expect(real.reduce((n, f) => n + f[field]!, 0) / real.length).toBeCloseTo(1);
    expect(facts("DESERT").generated! / facts("FOREST").generated!).toBeCloseTo(1.5);
    expect(facts("LOST")).toMatchObject({ max: 0, explored: expect.any(Number) });
    expect(facts("LOST").generated).toBeUndefined();
    expect(facts("LOST").revealed).toBeUndefined();
    expect(facts("HYDROCARBON").finders).toEqual([{ item: "echo_sounder", factor: 5 }]);
  });

  it("names every creature with the sectors it is met in", () => {
    const creatures = wikiCreatures(DEFAULT_CONFIG);
    expect(creatures.map((c) => c.id)).toEqual(Object.keys(DEFAULT_CONFIG.expedition.creatures));
    for (const c of creatures) expect(c.sectors.length, c.id).toBeGreaterThan(0);
    expect(creatures.find((c) => c.id === "ZOMBI")!.sectors).toEqual(["RUINS"]);
  });

  it("follows the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.expedition.events.OCEAN = [{ kind: "nothing", weight: 1 }, { kind: "provision", weight: 3, amount: 9 }];
    config.expedition.gear.drill.fuelFactor = 7;
    config.expedition.stepMs = 5 * 60_000;
    config.expedition.creatures.ZOMBI!.strength = [99];
    expect(facts("OCEAN", config).events.map((e) => [e.kind, e.amount, e.chance])).toEqual([["nothing", undefined, 0.25], ["provision", 9, 0.75]]);
    expect(facts("CAVE", config).effects).toContainEqual(expect.objectContaining({ id: "drill", value: 7 }));
    expect(wikiExpeditionFacts(config).stepMinutes).toBe(5);
    expect(wikiCreatures(config).find((c) => c.id === "ZOMBI")!.strength).toEqual([99]);
  });

  it("gives the landing's odds and a patrol ship's shorter trip", () => {
    const { landing, sectors } = wikiExpeditionFacts(DEFAULT_CONFIG);
    expect(landing.map((e) => e.kind)).toEqual(["nothing", "fatigue", "accident", "catastrophe"]);
    expect(landing.reduce((n, e) => n + e.chance, 0)).toBeCloseTo(1);
    expect(sectors.patrol).toBe(4);
  });

  it("gives what counts in a fight", () => {
    const { fight } = wikiExpeditionFacts(DEFAULT_CONFIG);
    expect(fight).toMatchObject({ damageFloor: DEFAULT_CONFIG.combatDamageFloor, armor: { absorb: DEFAULT_CONFIG.plasteniteArmor.absorb }, shooterBonus: 1, centauriBonus: 1 });
    expect(fight.weapons).toContainEqual({ item: "grenade", strength: 3, gun: false, consumed: true });
    expect(fight.weapons).toContainEqual({ item: "blaster", strength: 1, gun: true, consumed: false });
  });

  it("names only items, skills and diseases that have a page", () => {
    const e = wikiExpeditionFacts(DEFAULT_CONFIG);
    const sectors = WIKI_SECTORS.map((tag) => facts(tag));
    const changes = sectors.flatMap((f) => [...f.oddsChanges, ...f.effects]);
    const items = [...changes.flatMap((c) => c.items), ...sectors.flatMap((f) => f.finders.map((x) => x.item)), ...e.loot.fruits, e.loot.provision, e.loot.starmap, ...e.loot.artifacts, e.spacesuit, e.fight.armor.item, ...e.fight.weapons.map((w) => w.item)];
    for (const type of items) expect(wikiItemPage("en", { type }), type).toBeDefined();
    for (const skill of changes.flatMap((c) => c.skills)) expect(SKILLS).toContain(skill);
    for (const id of [...e.diseases, ...e.fight.diseases]) expect(WIKI_DISEASE_IDS).toContain(id);
  });
});
