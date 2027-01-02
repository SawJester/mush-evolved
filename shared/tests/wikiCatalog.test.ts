import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { BLUEPRINTS } from "../src/blueprints.ts";
import { startCharges } from "../src/charges.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { EQUIPMENT_TYPES } from "../src/equipment.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import type { ItemTypeId } from "../src/itemIds.ts";
import { MUSH_SKILLS } from "../src/skills.ts";
import type { GameState, PlantState, PlayerState } from "../src/types.ts";
import {
  ALIEN_FRUIT_ACTIONS,
  DRUG_ACTIONS,
  EQUIPMENT_ACTIONS,
  HYBRID_ACTIONS,
  ITEM_ACTIONS,
  PLANT_ACTIONS,
  WIKI_PLANT_PROBE,
  WIKI_PROBE,
  type WikiActionEntry,
  wikiEquipmentFacts,
  wikiEquipmentPage,
  wikiEquipmentTypes,
  wikiAlienFruitPool,
  wikiBlueprints,
  wikiItemFacts,
  wikiItemPage,
  wikiItemTypes,
  wikiProbeShip,
} from "../src/wikiCatalog.ts";
import { WIKI_ITEM_GROUPS, wikiItemGroup } from "../src/wiki.ts";

type Probe = { kind: "item"; type: ItemTypeId; plant?: PlantState } | { kind: "equipment"; type: string };
type Setup = (state: GameState, player: PlayerState) => void;

const probeItem = (s: GameState) => s.items.find((i) => i.id === WIKI_PROBE)!;
/** Moves the player, and equipment they probe, to the first room holding equipment of this type. */
const goTo = (type: string): Setup => (s, p) => {
  const room = Object.keys(s.equipment).find((r) => s.equipment[r]!.some((e) => e.type === type && e.id !== WIKI_PROBE))!;
  const probe = s.equipment[p.room]!.find((e) => e.id === WIKI_PROBE);
  if (probe) {
    s.equipment[p.room] = s.equipment[p.room]!.filter((e) => e !== probe);
    s.equipment[room]!.push(probe);
  }
  p.room = room;
};
const withCrewmate: Setup = (s, p) => {
  s.players[1]!.room = p.room;
};
const loaded: Setup = (s) => {
  probeItem(s).charges = startCharges(s.config, probeItem(s).type);
};
const emptyPot: Setup = (s, p) => {
  s.items.push({ id: "pot", type: "tree_pot", at: { kind: "player", id: p.id } });
};
const both = (...steps: Setup[]): Setup => (s, p) => steps.forEach((step) => step(s, p));

/** What each entry needs before the game offers it, keyed `type/action`. */
const SETUPS: Record<string, Setup> = {
  ...Object.fromEntries(
    ["blaster", "stun_gun", "customized_blaster", "rebel_blaster", "natamy_riffle", "sniper_riffle", "machine_gun", "missile_launcher"].map((w) => [
      `${w}/attack`,
      both(loaded, withCrewmate),
    ]),
  ),
  "super_talky/radio_piracy_item": (s) => {
    probeItem(s).owner = s.players[1]!.id;
  },
  "extinguisher/extinguish": (s, p) => {
    s.fires.push(p.room);
  },
  "lunchbox/open_lunchbox": loaded,
  "lockbox/open_lockbox": both(loaded, (s) => {
    probeItem(s).holds = "fuel_capsule";
  }),
  "uncooked_ration/cook": goTo("KITCHEN"),
  "alien_steak/cook": goTo("KITCHEN"),
  "corpse/cook": goTo("KITCHEN"),
  "corpse/report_body": (s) => {
    const dead = s.players[1]!;
    dead.alive = false;
    dead.deathUnknown = true;
    probeItem(s).of = dead.id;
  },
  "corpse/jettison": (s, p) => {
    p.room = s.config.jettison.rooms[0]!;
  },
  "fruit_banana/sow": emptyPot,
  "fruit03/sow": emptyPot,
  "graft_fruit01_fruit02/sow": emptyPot,
  "fuel_capsule/load_fuel": goTo("COMBUSTION_CHAMBER_ACCESS"),
  "fuel_capsule/return_fuel": goTo("FUEL_TANK"),
  "oxy_capsule/return_oxygen": goTo("OXYGEN_TANK"),
  "alien_oil/inject_fuel": goTo("COMBUSTION_CHAMBER_ACCESS"),
  "hacker_kit/hack": goTo("COM_CENTER"),
  "metal_scraps/repair_hull": (s) => {
    s.ship.hull = s.config.ship.hull.max - 10;
  },
  "book/read_book": (s) => {
    probeItem(s).teaches = "pilot";
  },
  "body_cat/mush_caress": (s, p) => {
    p.spores = 1;
  },
  "tree_pot/water": (s) => {
    probeItem(s).plant!.thirst = 1;
  },
  "tree_pot/treat": (s) => {
    probeItem(s).plant!.sick = true;
  },
  "tree_pot/graft": (s, p) => {
    probeItem(s).plant!.species = "fruit01";
    s.items.push({ id: "alien", type: "fruit03", at: { kind: "player", id: p.id } });
  },
  "fruit03/graft": (s, p) => {
    s.items.push({ id: "pot", type: "tree_pot", at: { kind: "player", id: p.id }, plant: { species: "fruit01", age: null, thirst: 0, sick: false } });
  },
  "KITCHEN/cook": (s, p) => {
    goTo("KITCHEN")(s, p);
    s.items.push({ id: "ration", type: "uncooked_ration", at: { kind: "player", id: p.id } });
  },
};

/**
 * Entries the test can't reach without staging a whole situation (a signal, a planet in orbit, a patrol flight, Eden).
 * Their prices are still read from the rules; only the "does the game offer it here" check is skipped.
 */
const NEEDS_SITUATION: Record<string, string> = {
  "blueprint/build": "its ingredients at hand",
  "BEAT_BOX/listen_jukebox": "your own song playing",
  "SURGERY_POD/surgery": "an injured patient",
  "input_tube/tube_transfer": "both tubes installed",
  "output_tube/tube_transfer": "both tubes installed",
  "support_drone/upgrade_drone": "an upgrade available",
  "ASTRO_MODULE/analyze_planet": "a scanned planet",
  "ASTRO_MODULE/delete_planet": "a scanned planet",
  "COMBUSTION_CHAMBER_ACCESS/load_fuel": "a fuel capsule carried",
  "COMBUSTION_CHAMBER_ACCESS/unload_fuel": "fuel in the chamber",
  "COM_CENTER/decode_rebel": "a rebel signal",
  "COM_CENTER/contact_xyloph": "the Xyloph database found",
  "COM_CENTER/update_neron": "a NERON update",
  "COM_CENTER/contact_signal": "a signal",
  "COM_CENTER/close_deal": "a merchant",
  "COM_CENTER/refuse_signal": "a signal",
  "DRUG_DISP/dispense_drug": "a drug in stock",
  "FUEL_TANK/return_fuel": "a fuel capsule carried",
  "OXYGEN_TANK/return_oxygen": "an oxygen capsule carried",
  "ICARUS_COMMAND/board_icarus": "a planet in orbit",
  "NERON_CORE/start_project_session": "a core in the Nexus",
  "NERON_CORE/project": "a session open",
  "NEROX_MACHINE/print_blueprint": "the daily print unused",
  "PATROL_INTERFACE/takeoff": "a docked patrol ship",
  "PATROL_COMMAND/patrol_attack": "flying, with hunters",
  "PATROL_COMMAND/land": "flying",
  "PATROL_COMMAND/land_on_planet": "flying, in orbit",
  "PASIPHAE_COMMAND/collect_scrap": "flying, with debris",
  "PASIPHAE_COMMAND/land": "flying",
  "PASIPHAE_COMMAND/land_on_planet": "flying, in orbit",
  "PILOT_MODULE/travel": "a destination",
  "PILOT_MODULE/turn_ship": "a turn to make",
  "PILOT_MODULE/leave_orbit": "in orbit",
  "PILOT_MODULE/return_to_sol": "PILGRED repaired",
  "PILOT_MODULE/travel_to_eden": "Eden computed",
  "RESEARCH_LAB/contaminate": "research under way",
  "SUPER_CALC/compute_eden": "enough fragments",
};

/** Every (probe, entry) pair the table holds, a group's entries probed on its first member. */
function allEntries(): { probe: Probe; entry: WikiActionEntry; key: string }[] {
  const rows: { probe: Probe; entry: WikiActionEntry; key: string }[] = [];
  const add = (probe: Probe, entries: readonly WikiActionEntry[]) => entries.forEach((entry) => rows.push({ probe, entry, key: `${probe.type}/${entry.action}` }));
  for (const [type, entries] of Object.entries(ITEM_ACTIONS)) add({ kind: "item", type: type as ItemTypeId }, entries!);
  add({ kind: "item", type: "drug_1" }, DRUG_ACTIONS);
  add({ kind: "item", type: "fruit03" }, ALIEN_FRUIT_ACTIONS);
  add({ kind: "item", type: "graft_fruit01_fruit02" }, HYBRID_ACTIONS);
  add(WIKI_PLANT_PROBE, PLANT_ACTIONS);
  for (const [type, entries] of Object.entries(EQUIPMENT_ACTIONS)) add({ kind: "equipment", type }, entries!);
  return rows;
}

/** Whether the game offers the entry's action, naming the probe where the action names anything, with or without its requirements met. */
function offered(probe: Probe, entry: WikiActionEntry, key: string, meetRequirements: boolean): boolean {
  const { state, player } = wikiProbeShip(DEFAULT_CONFIG, probe);
  player.ap = 12;
  player.mp = 12;
  SETUPS[key]?.(state, player);
  if (meetRequirements && entry.requires?.mush) player.role = "mush";
  const skill = meetRequirements ? entry.requires?.skill : undefined;
  if (skill) ((MUSH_SKILLS as readonly string[]).includes(skill) ? player.mushSkills : player.skills).push(skill);
  const def = ACTIONS[entry.action] as unknown as {
    candidates(s: GameState, p: PlayerState): Record<string, unknown>[];
    check(s: GameState, p: PlayerState, a: unknown): string | null;
  };
  const legal = def.candidates(state, player).filter((a) => def.check(state, player, a) === null);
  // An item's action may name other equipment (a capsule names the tank), and equipment's may name an item (the kitchen
  // names the ration): only the fields of the probe's own kind must name it.
  const fields = probe.kind === "item" ? ["item", "weapon", "fruit"] : ["equipment"];
  return legal.some((a) => fields.every((f) => !(f in a)) || fields.some((f) => a[f] === WIKI_PROBE));
}

describe("wiki catalog", () => {
  it("lists only types that have a page, and every equipment type it names exists", () => {
    const pages = new Set<string>(wikiItemTypes());
    for (const type of Object.keys(ITEM_ACTIONS)) expect(pages.has(type), type).toBe(true);
    for (const type of Object.keys(EQUIPMENT_ACTIONS)) expect(wikiEquipmentTypes(), type).toContain(type);
    expect(wikiEquipmentTypes()).not.toContain("SUPERKUBE");
    expect(Object.keys(EQUIPMENT_TYPES)).toContain("SUPERKUBE");
  });

  it("links an item or equipment to its page, and gives none for a type without one", () => {
    expect(wikiItemPage("fr", { type: "blaster" })).toBe("/wiki/fr/items/blaster/");
    expect(wikiItemPage("en", { type: "fruit05" })).toBe("/wiki/en/items/alien_fruit/#fruit05");
    expect(wikiItemPage("en", { type: "tree_pot", plant: { species: "fruit05" } })).toBe("/wiki/en/plants/#fruit05");
    expect(wikiItemPage("en", { type: "tree_pot", plant: { species: "graft_fruit01_fruit02" } })).toBe("/wiki/en/plants/#hybrid");
    expect(wikiItemPage("en", { type: "tree_pot" })).toBe("/wiki/en/items/tree_pot/");
    const unbuilt = Object.keys(ITEM_TYPES).filter((t) => ITEM_TYPES[t as ItemTypeId].notImplemented);
    for (const type of [...unbuilt, "no_such_item"]) expect(wikiItemPage("en", { type }), type).toBeUndefined();
    expect(wikiEquipmentPage("es", "ASTRO_MODULE")).toBe("/wiki/es/equipment/astro_module/");
    expect(wikiEquipmentPage("en", "SUPERKUBE")).toBeUndefined();
  });

  it("leaves out types with no effect yet, and gives each grouped family one page", () => {
    const unbuilt = (Object.keys(ITEM_TYPES) as ItemTypeId[]).filter((t) => ITEM_TYPES[t].notImplemented);
    expect(unbuilt.length).toBeGreaterThan(0);
    for (const t of unbuilt) expect(wikiItemTypes()).not.toContain(t);
    for (const [group, ids] of Object.entries(WIKI_ITEM_GROUPS)) {
      for (const id of ids) {
        expect(wikiItemGroup(id)).toBe(group);
        expect(wikiItemTypes()).not.toContain(id);
      }
    }
  });

  it("offers every listed action in its situation, and only with its requirements met", () => {
    const missing: string[] = [];
    const ungated: string[] = [];
    for (const { probe, entry, key } of allEntries()) {
      if (key in NEEDS_SITUATION) continue;
      if (!offered(probe, entry, key, true)) missing.push(key);
      else if (entry.requires && offered(probe, entry, key, false)) ungated.push(key);
    }
    expect(missing).toEqual([]);
    expect(ungated).toEqual([]);
  });

  it("lists launching the ship and landing on the planet where they are done", () => {
    const at = (action: string) => Object.keys(EQUIPMENT_ACTIONS).filter((type) => EQUIPMENT_ACTIONS[type]!.some((e) => e.action === action));
    expect(at("return_to_sol")).toEqual(["PILOT_MODULE"]);
    expect(at("travel_to_eden")).toEqual(["PILOT_MODULE"]);
    expect(at("land_on_planet")).toEqual(["PATROL_COMMAND", "PASIPHAE_COMMAND"]);
  });

  it("reads prices from the rules", () => {
    const knife = wikiItemFacts(DEFAULT_CONFIG, "knife");
    expect(knife.actions).toEqual([{ action: "attack", ap: DEFAULT_CONFIG.weapons.cost.ap, mp: 0, chance: DEFAULT_CONFIG.weapons.types.knife!.accuracy }]);
    expect(knife.dismantle?.ap).toBe(DEFAULT_CONFIG.dismantle.cost.ap);
    const pod = wikiEquipmentFacts(DEFAULT_CONFIG, "SURGERY_POD");
    expect(pod.actions[0]).toMatchObject({ action: "surgery", ap: DEFAULT_CONFIG.surgery.cost.apOther });
  });

  it("gives each weapon's hit and miss outcomes as shares, with Shooter's only on firearms", () => {
    for (const type of wikiItemTypes()) {
      const weapon = wikiItemFacts(DEFAULT_CONFIG, type).weapon;
      if (!weapon) continue;
      const gun = DEFAULT_CONFIG.weapons.types[type]!.gun === true;
      for (const list of [weapon.hitOutcomes, weapon.missOutcomes]) {
        expect(list.reduce((sum, o) => sum + o.chance, 0)).toBeCloseTo(1);
        if (gun) expect(list.reduce((sum, o) => sum + o.shooterChance!, 0)).toBeCloseTo(1);
        else expect(list.every((o) => o.shooterChance === undefined)).toBe(true);
      }
    }
    // Blaster: Shooter doubles the critical weights (75 + 2 × 9 of 93) and the plain miss (2 × 75 + 8 of 158).
    const blaster = wikiItemFacts(DEFAULT_CONFIG, "blaster").weapon!;
    expect(blaster.hitOutcomes[0]).toMatchObject({ chance: 75 / 84, shooterChance: 75 / 93 });
    expect(blaster.missOutcomes[0]).toMatchObject({ chance: 75 / 83, shooterChance: 150 / 158, fumble: false });
    expect(blaster.missOutcomes[1]).toMatchObject({ fumble: true, shooterChance: 2 / 158 });
    expect(blaster.missOutcomes.every((o) => o.damage === undefined)).toBe(true);
    const knife = wikiItemFacts(DEFAULT_CONFIG, "knife").weapon!;
    expect(knife.hitOutcomes[0]).toMatchObject({ critical: false, damage: [1, 5], chance: 75 / 94 });
    expect(knife.hitOutcomes[1]).toMatchObject({ critical: true, damage: [3, 7] });
    expect(knife.hitOutcomes.find((o) => o.effects.instantKill)?.damage).toBeUndefined();
    const natamy = wikiItemFacts(DEFAULT_CONFIG, "natamy_riffle").weapon!;
    expect(natamy.hitOutcomes[1]).toMatchObject({ damage: [2, 6], mushDamage: [6, 15] });
  });

  it("lists every blueprint recipe with its ingredients counted", () => {
    const list = wikiBlueprints();
    expect(list.map((b) => b.key)).toEqual(Object.keys(BLUEPRINTS));
    expect(list.find((b) => b.key === "SUPPORT_DRONE")!.needs).toEqual([
      { type: "metal_scraps", count: 4 },
      { type: "plastic_scraps", count: 1 },
    ]);
  });

  it("lists the repair tool actions, priced, only on the repair tools", () => {
    const tools = wikiItemTypes().filter((t) => wikiItemFacts(DEFAULT_CONFIG, t).repairTool);
    expect(tools.sort()).toEqual(["alien_can_opener", "wrench"]);
    const wrench = wikiItemFacts(DEFAULT_CONFIG, "wrench").repairTool!;
    expect(wrench.factor).toBe(DEFAULT_CONFIG.repair.wrenchFactor);
    expect(wrench.actions).toEqual([
      { action: "repair", ap: DEFAULT_CONFIG.repair.cost.ap, mp: 0 },
      { action: "dismantle", ap: DEFAULT_CONFIG.dismantle.cost.ap, mp: 0 },
      { action: "reinforce", ap: DEFAULT_CONFIG.reinforce.cost.ap, mp: 0 },
      { action: "repair_hull", ap: DEFAULT_CONFIG.hullRepair.cost.ap, mp: 0 },
      { action: "renovate", ap: DEFAULT_CONFIG.patrol.renovate.cost.ap, mp: 0 },
    ]);
  });

  it("lists the alien fruit pool with each effect's score, and never Cold", () => {
    const cfg = DEFAULT_CONFIG.botany.fruits;
    const pool = wikiAlienFruitPool(DEFAULT_CONFIG);
    expect(pool.stats).toContainEqual({ stat: "ap", amount: 2, score: cfg.ap.find((o) => o.ap === 2)!.value });
    expect(pool.stats).toContainEqual({ stat: "morale", amount: -2, score: cfg.morale.find((o) => o.morale === -2)!.value });
    expect(pool.buffs).toContainEqual({ id: "treat_disease", score: cfg.buffs.treat_disease.value });
    expect(pool.diseases.map((d) => d.id)).not.toContain("cold_disease");
    // Space rabies weighs 3: −round(3 × 0.8 / 0.55) = −4 at the highest chance, −round(3 × 0.3 / 0.55) = −2 at the lowest.
    expect(pool.diseases.find((d) => d.id === "space_rabies_disease")?.score).toEqual([-4, -2]);
    expect(pool.scoreRange).toEqual(cfg.valueRange);
    expect(pool.hybrid.scoreRange).toEqual(DEFAULT_CONFIG.botany.graft.valueRange);
  });

  it("is the same whatever the seed, so nothing drawn per game reaches a page", () => {
    const catalog = (seed: number) => ({
      items: [...wikiItemTypes(), "drug_1", "fruit03", "graft_fruit01_fruit02"].map((t) => wikiItemFacts(DEFAULT_CONFIG, t as ItemTypeId, seed)),
      equipment: wikiEquipmentTypes().map((t) => wikiEquipmentFacts(DEFAULT_CONFIG, t, seed)),
    });
    expect(catalog(7)).toEqual(catalog(1234));
  });
});
