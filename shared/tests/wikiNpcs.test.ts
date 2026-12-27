import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { hostileKinds } from "../src/hostiles.ts";
import { NPCS } from "../src/npcs.ts";
import type { GameConfig } from "../src/types.ts";
import { wikiNpcsUrl } from "../src/wiki.ts";
import { WIKI_FRIENDLY_NPCS, WIKI_HOSTILES, WIKI_NPC_IDS, WIKI_NPCS_WITHOUT_PAGE, wikiCatFacts, wikiDroneFacts, wikiGuardingHostiles, wikiHostileFacts, wikiNpcPage, wikiPirateFacts, wikiVerminFacts } from "../src/wikiNpcs.ts";
import { wikiItemPage } from "../src/wikiCatalog.ts";

describe("wiki NPC pages (#893)", () => {
  it("has a page for every NPC, or a reason for having none", () => {
    const all = [...Object.keys(NPCS), ...Object.keys(DEFAULT_CONFIG.hostiles.kinds)];
    expect(Object.keys(hostileKinds()).sort()).toEqual(Object.keys(DEFAULT_CONFIG.hostiles.kinds).sort());
    expect([...WIKI_NPC_IDS, ...Object.keys(WIKI_NPCS_WITHOUT_PAGE)].sort()).toEqual(all.sort());
    expect(WIKI_HOSTILES).not.toContain("intruder");
  });

  it("builds its URLs, and links an item page only for an NPC", () => {
    expect(wikiNpcsUrl("fr")).toBe("/wiki/fr/npcs/");
    expect(wikiNpcPage("es", "body_cat")).toBe("/wiki/es/npcs/body_cat/");
    expect(wikiNpcPage("en", "knife")).toBeUndefined();
    for (const id of WIKI_FRIENDLY_NPCS) expect(wikiItemPage("en", { type: id })).toBeDefined();
  });

  it("reads the drone's numbers from the config", () => {
    expect(wikiDroneFacts(DEFAULT_CONFIG)).toMatchObject({ starts: [{ room: "CORRIDOR_A", count: 1 }], project: { room: "NEXUS_ROOM", count: 1 }, hasBlueprint: true });
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.drones.turboChance = 0.11;
    config.drones.upgrade.scraps = 7;
    config.extinguish.chance = 0.22;
    config.fire.breakChance = 0.33;
    expect(wikiDroneFacts(config)).toMatchObject({ turboChance: 0.11, upgrade: { scraps: 7 }, extinguishChance: 0.22, fireBreakChance: 0.33 });
  });

  it("reads Schrödinger's numbers from the config", () => {
    expect(wikiCatFacts(DEFAULT_CONFIG)).toMatchObject({ owner: "raluca", room: "LABORATORY", cantCaress: ["finola"] });
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.schrodinger.favoredChance = 0.75;
    config.schrodinger.take.injuryChance = 0.44;
    expect(wikiCatFacts(config)).toMatchObject({ favoredChance: 0.75, randomChance: 0.25, takeScratchChance: 0.44 });
  });

  it("names the hostiles that guard their room", () => {
    expect(wikiGuardingHostiles(DEFAULT_CONFIG)).toEqual(["pirate", "vermin"]);
  });

  it("gives a pirate's starting weapon odds for each stretch of days", () => {
    const { startWeapons } = wikiPirateFacts(DEFAULT_CONFIG);
    expect(startWeapons.map(({ fromDay, toDay, odds }) => [fromDay, toDay, odds.map((o) => o.item)])).toEqual([
      [1, 9, ["stun_stick", "stun_gun"]],
      [10, undefined, ["stun_stick", "stun_gun", "knife"]],
    ]);
    for (const { odds } of startWeapons) expect(odds.reduce((sum, o) => sum + o.chance, 0)).toBeCloseTo(1);
    expect(startWeapons[0]!.odds[0]!.chance).toBeCloseTo(0.7);
    expect(wikiPirateFacts(DEFAULT_CONFIG).weapons).toEqual({ area: expect.arrayContaining(["grenade", "missile_launcher"]), melee: ["knife"], chargedMelee: ["stun_stick"] });
  });

  it("reads the hostiles' numbers from the config", () => {
    const config = structuredClone(DEFAULT_CONFIG) as GameConfig;
    config.hostiles.kinds.pirate!.hp = 77;
    config.hostiles.kinds.pirate!.depart!.cost.ap = 5;
    config.hunters.types.pirate_ship.countdown = 6;
    config.hostiles.kinds.vermin!.vermin!.bite.damage = 8;
    config.incidents.vermin.count = [5, 9];
    expect(wikiHostileFacts(config, "pirate").hp).toBe(77);
    expect(wikiPirateFacts(config)).toMatchObject({ departAp: 5, ship: { countdown: 6 } });
    expect(wikiVerminFacts(config)).toMatchObject({ bite: { damage: 8 }, incident: { min: 5, max: 9 } });
    expect(wikiVerminFacts(DEFAULT_CONFIG).litters.map((l) => l.count)).toEqual([1, 2, 3]);
  });
});
