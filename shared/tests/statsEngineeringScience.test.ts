// Wiring tests for the v2 engineering, science and botany stats (#755, part of #562).

import { describe, expect, it } from "vitest";
import { BLUEPRINTS } from "../src/blueprints.ts";
import { DRONE_UPGRADES } from "../src/drones.ts";
import { NEROX_EQUIPMENT } from "../src/equipment.ts";
import {
  ALIEN_FRUIT_ITEMS,
  BLUEPRINT_ITEM,
  BOOK_ITEM,
  INPUT_TUBE_ITEM,
  ITRACKIE_ITEM,
  SPACE_CAPSULE_ITEM,
  SUPPORT_DRONE_ITEM,
  TREE_POT_ITEM,
  hybridOf,
} from "../src/itemIds.ts";
import { RESEARCH_IDS, RESEARCH_REQUIRES } from "../src/research.ts";
import { swapMinds } from "../src/mind.ts";
import { PATROL_SHIPS, commandId, interfaceId } from "../src/patrol.ts";
import { offeredProjects } from "../src/projectEffects.ts";
import { createGame, viewFor } from "../src/rules.ts";
import { endGame } from "../src/victory.ts";
import type { GameState, ItemState, RoomId } from "../src/types.ts";
import { makeSeats, mustApply, noCharacterModifiers, player, testConfig, withoutDrugs, mustWork } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so costs and chances are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function give(s: GameState, id: string, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...(type === ITRACKIE_ITEM && { owner: id }), ...extra } as ItemState);
}

function drop(s: GameState, room: RoomId, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "room", id: room }, ...extra } as ItemState);
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

describe("Engineering, Science & Botany stats (v2)", () => {
  it("counts fires_extinguished_by_hand only on success alongside fires_extinguished", () => {
    let s = ship({ extinguish: { manual: { chance: 0 } } });
    player(s, "p1").room = "BRIDGE";
    player(s, "p1").skills.push("fireman");
    s.fires = ["BRIDGE"];
    // Remove any extinguishers in BRIDGE.
    s.items = s.items.filter((i) => i.type !== "extinguisher");

    s = mustApply(s, "p1", { type: "extinguish_manually" });
    expect(player(s, "p1").stats.fires_extinguished_by_hand).toBeUndefined();
    expect(player(s, "p1").stats.fires_extinguished).toBeUndefined();

    let ok = ship({ extinguish: { manual: { chance: 1 } } });
    player(ok, "p1").room = "BRIDGE";
    player(ok, "p1").skills.push("fireman");
    ok.fires = ["BRIDGE"];
    ok.items = ok.items.filter((i) => i.type !== "extinguisher");

    ok = mustApply(ok, "p1", { type: "extinguish_manually" });
    expect(player(ok, "p1").stats.fires_extinguished_by_hand).toBe(1);
    expect(player(ok, "p1").stats.fires_extinguished).toBe(1);
    expect(ok.shipStats.fires_extinguished_by_hand).toBe(1);
  });

  it("counts equipment_built and items_built separately", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.room = "BRIDGE";
    p1.ap = 12;
    const eqRecipe = Object.entries(BLUEPRINTS).find(([, r]) => "equipment" in r.makes)!;
    const itemRecipe = Object.entries(BLUEPRINTS).find(([, r]) => "item" in r.makes)!;

    drop(s, "BRIDGE", "bp_eq", BLUEPRINT_ITEM, { builds: eqRecipe[0] });
    eqRecipe[1].needs.forEach((t, idx) => drop(s, "BRIDGE", `ing_eq_${idx}`, t));
    drop(s, "BRIDGE", "bp_item", BLUEPRINT_ITEM, { builds: itemRecipe[0] });
    itemRecipe[1].needs.forEach((t, idx) => drop(s, "BRIDGE", `ing_item_${idx}`, t));

    s = mustApply(s, "p1", { type: "build", item: "bp_eq" });
    expect(player(s, "p1").stats.equipment_built).toBe(1);
    expect(player(s, "p1").stats.items_built).toBeUndefined();

    s = mustApply(s, "p1", { type: "build", item: "bp_item" });
    expect(player(s, "p1").stats.equipment_built).toBe(1);
    expect(player(s, "p1").stats.items_built).toBe(1);
    expect(s.shipStats.equipment_built).toBe(1);
    expect(s.shipStats.items_built).toBe(1);
  });

  it("counts blueprints_printed at the Nerox machine", () => {
    let s = ship();
    // Even day (day 2): cycle = cyclesPerDay + 1.
    s.cycle = s.config.cyclesPerDay + 1;
    s.equipment.COMMAND_CENTER.push({ id: "nerox1", type: NEROX_EQUIPMENT });
    player(s, "p1").room = "COMMAND_CENTER";

    s = mustApply(s, "p1", { type: "print_blueprint", equipment: "nerox1" });
    expect(player(s, "p1").stats.blueprints_printed).toBe(1);
    expect(s.shipStats.blueprints_printed).toBe(1);
  });

  it("counts items_dismantled on both items and dismantlable equipment, only on success", () => {
    let s = ship();
    player(s, "p1").room = "COMMAND_CENTER";
    player(s, "p1").skills.push("engineer");
    player(s, "p1").cheats.push("infiniteAp");
    drop(s, "COMMAND_CENTER", "cam1", "camera");
    s.equipment.COMMAND_CENTER.push({ id: "eq_cam", type: "CAMERA" });

    // Loop until cam1 is dismantled; failed attempts must not increment items_dismantled.
    while (s.items.some((i) => i.id === "cam1")) {
      const prevFailed = player(s, "p1").stats.actions_failed ?? 0;
      s = mustApply(s, "p1", { type: "dismantle", item: "cam1" });
      if ((player(s, "p1").stats.actions_failed ?? 0) > prevFailed) {
        expect(player(s, "p1").stats.items_dismantled).toBeUndefined();
      }
    }
    expect(player(s, "p1").stats.items_dismantled).toBe(1);

    // Loop until eq_cam is dismantled.
    while (s.equipment.COMMAND_CENTER.some((e) => e.id === "eq_cam")) {
      s = mustApply(s, "p1", { type: "dismantle", equipment: "eq_cam" });
    }
    expect(player(s, "p1").stats.items_dismantled).toBe(2);
    expect(s.shipStats.items_dismantled).toBe(2);
  });

  it("counts scraps_collected by actual debris count collected", () => {
    const pasiphae = PATROL_SHIPS.find((p) => p.kind === "pasiphae")!;
    // Weights [0, 0, 1] guarantee 2 pieces collected when 2+ are in space.
    let s = ship({ patrol: { collect: { pieces: { patrol: [1], pasiphae: [0, 0, 1] } } } });
    player(s, "p1").room = pasiphae.id;
    s.patrolShips[pasiphae.id]!.out = true;
    s.hunters.list = [];
    s.space = [
      { id: "d1", type: "metal_scraps" },
      { id: "d2", type: "plastic_scraps" },
      { id: "d3", type: "metal_scraps" },
    ];

    s = mustApply(s, "p1", { type: "collect_scrap", equipment: commandId(pasiphae) });
    expect(player(s, "p1").stats.scraps_collected).toBe(2);
    expect(s.shipStats.scraps_collected).toBe(2);

    // 0 pieces collected does not change the counter.
    let none = ship({ patrol: { collect: { pieces: { patrol: [1], pasiphae: [1] } } } });
    player(none, "p1").room = pasiphae.id;
    none.patrolShips[pasiphae.id]!.out = true;
    none.hunters.list = [];
    none.space = [{ id: "d1", type: "metal_scraps" }];
    none = mustApply(none, "p1", { type: "collect_scrap", equipment: commandId(pasiphae) });
    expect(player(none, "p1").stats.scraps_collected).toBeUndefined();
  });

  it("counts equipment_installed and equipment_uninstalled for cameras and pneumatic tubes", () => {
    let s = ship();
    player(s, "p1").room = "COMMAND_CENTER";
    player(s, "p1").ap = 12;
    s.equipment.COMMAND_CENTER = s.equipment.COMMAND_CENTER.filter((e) => e.type !== "CAMERA");
    give(s, "p1", "cam1", "camera");
    drop(s, "COMMAND_CENTER", "tube1", INPUT_TUBE_ITEM);

    s = mustApply(s, "p1", { type: "install", item: "cam1" });
    s = mustApply(s, "p1", { type: "install", item: "tube1" });
    expect(player(s, "p1").stats.equipment_installed).toBe(2);
    expect(s.shipStats.equipment_installed).toBe(2);

    const camEq = s.equipment.COMMAND_CENTER.find((e) => e.type === "CAMERA")!;
    s = mustApply(s, "p1", { type: "uninstall", equipment: camEq.id });
    s = mustApply(s, "p1", { type: "uninstall", item: "tube1" });
    expect(player(s, "p1").stats.equipment_uninstalled).toBe(2);
    expect(s.shipStats.equipment_uninstalled).toBe(2);
  });

  it("counts patrol_ships_renovated only on success", () => {
    const patrol = PATROL_SHIPS[0]!;
    let fail = ship({ patrol: { renovate: { chance: 0 } } });
    player(fail, "p1").room = patrol.bay;
    fail.patrolShips[patrol.id]!.armor = 1;
    drop(fail, patrol.bay, "m1", "metal_scraps");
    fail = mustApply(fail, "p1", { type: "renovate", equipment: interfaceId(patrol) });
    expect(player(fail, "p1").stats.patrol_ships_renovated).toBeUndefined();

    let s = ship({ patrol: { renovate: { chance: 1 } } });
    player(s, "p1").room = patrol.bay;
    s.patrolShips[patrol.id]!.armor = 1;
    drop(s, patrol.bay, "m1", "metal_scraps");
    s = mustApply(s, "p1", { type: "renovate", equipment: interfaceId(patrol) });
    expect(player(s, "p1").stats.patrol_ships_renovated).toBe(1);
    expect(s.shipStats.patrol_ships_renovated).toBe(1);
  });

  it("counts doors_reinforced on both items and equipment, only on success", () => {
    let fail = ship({ reinforce: { chance: 0 } });
    player(fail, "p1").room = "BRIDGE";
    player(fail, "p1").skills.push("engineer");
    drop(fail, "BRIDGE", "cam1", "camera");
    drop(fail, "BRIDGE", "m1", "metal_scraps");
    fail = mustApply(fail, "p1", { type: "reinforce", item: "cam1" });
    expect(player(fail, "p1").stats.doors_reinforced).toBeUndefined();

    let s = ship({ reinforce: { chance: 1 } });
    player(s, "p1").room = "COMMAND_CENTER";
    player(s, "p1").skills.push("engineer");
    player(s, "p1").ap = 12;
    drop(s, "COMMAND_CENTER", "cam1", "camera");
    drop(s, "COMMAND_CENTER", "m1", "metal_scraps");
    drop(s, "COMMAND_CENTER", "m2", "metal_scraps");
    s.equipment.COMMAND_CENTER.push({ id: "eq_cam", type: "CAMERA" });

    s = mustApply(s, "p1", { type: "reinforce", item: "cam1" });
    s = mustApply(s, "p1", { type: "reinforce", equipment: "eq_cam" });
    expect(player(s, "p1").stats.doors_reinforced).toBe(2);
    expect(s.shipStats.doors_reinforced).toBe(2);
  });

  it("counts drones_upgraded", () => {
    let s = ship();
    player(s, "p1").room = "BRIDGE";
    player(s, "p1").skills.push("robotics");
    drop(s, "BRIDGE", "drone1", SUPPORT_DRONE_ITEM);
    for (let i = 0; i < s.config.drones.upgrade.scraps; i++) drop(s, "BRIDGE", `m_${i}`, "metal_scraps");

    s = mustApply(s, "p1", { type: "upgrade_drone", item: "drone1", upgrade: DRONE_UPGRADES[0]! });
    expect(player(s, "p1").stats.drones_upgraded).toBe(1);
    expect(s.shipStats.drones_upgraded).toBe(1);
  });

  it("counts fuel_capsules_moved and oxygen_capsules_moved across take/return/load/unload", () => {
    let s = ship();
    const fuelTank = findEquip(s, "FUEL_TANK");
    const chamber = findEquip(s, "COMBUSTION_CHAMBER_ACCESS");
    const oxyTank = findEquip(s, "OXYGEN_TANK");

    // Take, return, take again -> load -> unload = 5 fuel capsule moves.
    player(s, "p1").room = fuelTank.room;
    s.ship.fuel = 5;
    s = mustApply(s, "p1", { type: "take_fuel", equipment: fuelTank.id });
    s = mustApply(s, "p1", { type: "return_fuel", equipment: fuelTank.id });
    s = mustApply(s, "p1", { type: "take_fuel", equipment: fuelTank.id });
    player(s, "p1").room = chamber.room;
    s = mustApply(s, "p1", { type: "load_fuel", equipment: chamber.id });
    s = mustApply(s, "p1", { type: "unload_fuel", equipment: chamber.id });
    expect(player(s, "p1").stats.fuel_capsules_moved).toBe(5);
    expect(s.shipStats.fuel_capsules_moved).toBe(5);

    // Injecting alien oil is not moving a fuel capsule.
    s.items = s.items.filter((i) => !(i.at.kind === "player" && i.at.id === "p1"));
    give(s, "p1", "oil1", "alien_oil");
    s = mustApply(s, "p1", { type: "inject_fuel", equipment: chamber.id });
    expect(player(s, "p1").stats.fuel_capsules_moved).toBe(5);

    // Take and return oxygen capsule = 2 oxygen capsule moves.
    player(s, "p1").room = oxyTank.room;
    s.ship.oxygen = 10;
    s = mustApply(s, "p1", { type: "take_oxygen", equipment: oxyTank.id });
    s = mustApply(s, "p1", { type: "return_oxygen", equipment: oxyTank.id });
    expect(player(s, "p1").stats.oxygen_capsules_moved).toBe(2);
    expect(s.shipStats.oxygen_capsules_moved).toBe(2);
  });

  it("counts space_capsules_opened, factory_resets, combustion_checks and bios_changes", () => {
    let s = ship();
    const chamber = findEquip(s, "COMBUSTION_CHAMBER_ACCESS");
    const bios = findEquip(s, "NERON_BIOS_TERM");

    player(s, "p1").room = chamber.room;
    player(s, "p1").ap = 12;
    drop(s, chamber.room, "cap1", SPACE_CAPSULE_ITEM);
    give(s, "p1", "tr1", ITRACKIE_ITEM);

    s = mustApply(s, "p1", { type: "open_capsule", item: "cap1" });
    s = mustApply(s, "p1", { type: "factory_reset", item: "tr1" });
    s = mustApply(s, "p1", { type: "check_combustion", equipment: chamber.id });

    s.titles.neron_admin = "p1";
    player(s, "p1").room = bios.room;
    s = mustApply(s, "p1", { type: "set_bios", equipment: bios.id, option: "cpu_priority", value: "research" });
    s = mustApply(s, "p1", { type: "set_bios", equipment: bios.id, option: "ai_inhibitors", value: !s.bios.ai_inhibitors });

    expect(player(s, "p1").stats.space_capsules_opened).toBe(1);
    expect(player(s, "p1").stats.factory_resets).toBe(1);
    expect(player(s, "p1").stats.combustion_checks).toBe(1);
    expect(player(s, "p1").stats.bios_changes).toBe(2);
    expect(s.shipStats.space_capsules_opened).toBe(1);
    expect(s.shipStats.factory_resets).toBe(1);
    expect(s.shipStats.combustion_checks).toBe(1);
    expect(s.shipStats.bios_changes).toBe(2);
  });

  it("counts neron_updates only when NERON's version increments", () => {
    let s = ship();
    const comms = findEquip(s, "COM_CENTER");
    s.comms.linked = true;
    s.titles.comms_officer = "p1";
    player(s, "p1").room = comms.room;
    player(s, "p1").ap = 12;

    // High version so a single roll adds < 100% progress and doesn't bump version.
    s.comms.neron.version = 50;
    s.comms.neron.progress = 0;
    s = mustApply(s, "p1", { type: "update_neron", equipment: comms.id });
    expect(s.comms.neron.version).toBe(50);
    expect(player(s, "p1").stats.neron_updates).toBeUndefined();

    // At 99% progress, the next update bumps version and increments neron_updates.
    s.comms.neron.progress = 99;
    s = mustApply(s, "p1", { type: "update_neron", equipment: comms.id });
    expect(s.comms.neron.version).toBe(51);
    expect(player(s, "p1").stats.neron_updates).toBe(1);
    expect(s.shipStats.neron_updates).toBe(1);
  });

  it("counts research_ap_contributed, projects_ap_contributed and pilgred_ap_contributed by actual AP spent", () => {
    let s = ship({ research: { dirtyChance: 0 } });
    const lab = findEquip(s, "RESEARCH_LAB");
    const core = findEquip(s, "NERON_CORE");
    const pilgred = findEquip(s, "PILGRED");
    const freeResearch = RESEARCH_IDS.find((id) => !RESEARCH_REQUIRES[id])!;

    // Research: normal AP counts; comp point (0 AP) does not; spoil_research does not.
    player(s, "p1").room = lab.room;
    player(s, "p1").ap = 12;
    s = mustApply(s, "p1", { type: "research", equipment: lab.id, research: freeResearch });
    expect(player(s, "p1").stats.research_ap_contributed).toBe(s.config.research.cost.ap);

    player(s, "p1").resources.comp = 1;
    s = mustApply(s, "p1", { type: "research", equipment: lab.id, research: freeResearch });
    expect(player(s, "p1").stats.research_ap_contributed).toBe(s.config.research.cost.ap);

    player(s, "p0").room = lab.room;
    player(s, "p0").ap = 12;
    s = mustApply(s, "p0", { type: "spoil_research", equipment: lab.id, research: freeResearch });
    expect(player(s, "p0").stats.research_ap_contributed).toBeUndefined();

    // Projects: normal AP counts; core point (0 AP) does not.
    player(s, "p1").room = core.room;
    const proj = offeredProjects(s)[0]!;
    s = mustWork(s, "p1", { type: "project", equipment: core.id, project: proj });
    expect(player(s, "p1").stats.projects_ap_contributed).toBe(s.config.project.cost.ap);

    player(s, "p1").resources.core = 1;
    s = mustWork(s, "p1", { type: "project", equipment: core.id, project: proj });
    expect(player(s, "p1").stats.projects_ap_contributed).toBe(s.config.project.cost.ap);

    // PILGRED: normal AP counts; pilgred point (0 AP) does not.
    player(s, "p1").room = pilgred.room;
    s = mustApply(s, "p1", { type: "repair_pilgred", equipment: pilgred.id });
    expect(player(s, "p1").stats.pilgred_ap_contributed).toBe(s.config.pilgred.cost.ap);

    player(s, "p1").resources.pilgred = 1;
    s = mustApply(s, "p1", { type: "repair_pilgred", equipment: pilgred.id });
    expect(player(s, "p1").stats.pilgred_ap_contributed).toBe(s.config.pilgred.cost.ap);
  });

  it("counts plants_sown and plants_grafted (only successful grafts)", () => {
    let s = ship();
    player(s, "p1").room = "HYDROPONIC_GARDEN";
    player(s, "p1").ap = 12;
    player(s, "p1").skills.push("botanic");

    // Pick two alien fruits that have a valid hybrid in state.hybrids.
    s.items = s.items.filter((i) => i.type !== TREE_POT_ITEM);
    let pair: [string, string] | undefined;
    outer: for (let i = 0; i < ALIEN_FRUIT_ITEMS.length; i++) {
      for (let j = i + 1; j < ALIEN_FRUIT_ITEMS.length; j++) {
        const h = hybridOf(ALIEN_FRUIT_ITEMS[i]!, ALIEN_FRUIT_ITEMS[j]!);
        if (h && s.hybrids[h]) {
          pair = [ALIEN_FRUIT_ITEMS[i]!, ALIEN_FRUIT_ITEMS[j]!];
          break outer;
        }
      }
    }
    expect(pair).toBeDefined();
    const [fruitA, fruitB] = pair!;

    drop(s, "HYDROPONIC_GARDEN", "pot1", TREE_POT_ITEM);
    give(s, "p1", "fa1", fruitA);
    s = mustApply(s, "p1", { type: "sow", item: "fa1" });
    expect(player(s, "p1").stats.plants_sown).toBe(1);
    expect(s.shipStats.plants_sown).toBe(1);

    // Dirty graft fails and does not increment plants_grafted.
    player(s, "p1").statuses.push("dirty");
    give(s, "p1", "fb1", fruitB);
    s = mustApply(s, "p1", { type: "graft", item: "pot1", fruit: "fb1" });
    expect(player(s, "p1").stats.plants_grafted).toBeUndefined();

    // Clean graft succeeds and increments plants_grafted.
    player(s, "p1").statuses = player(s, "p1").statuses.filter((st) => st !== "dirty");
    give(s, "p1", "fa2", fruitA);
    s = mustApply(s, "p1", { type: "sow", item: "fa2" });
    give(s, "p1", "fb2", fruitB);
    s = mustApply(s, "p1", { type: "graft", item: "pot1", fruit: "fb2" });
    expect(player(s, "p1").stats.plants_sown).toBe(2);
    expect(player(s, "p1").stats.plants_grafted).toBe(1);
    expect(s.shipStats.plants_grafted).toBe(1);
  });

  it("counts books_read, skills_picked, skills_reset, apprenticeships_used and genius_activations", () => {
    let s = ship();
    player(s, "p1").room = "BRIDGE";
    player(s, "p2").room = "BRIDGE";
    player(s, "p1").ap = 12;
    player(s, "p0").ap = 12;

    // Book read.
    drop(s, "BRIDGE", "bk1", BOOK_ITEM, { teaches: "pilot" });
    s = mustApply(s, "p1", { type: "read_book", item: "bk1" });
    expect(player(s, "p1").stats.books_read).toBe(1);

    // Skill picked (human & Mush).
    player(s, "p1").cheats.push("anySkill");
    s = mustApply(s, "p1", { type: "pick_skill", skill: "genius" });
    s = mustApply(s, "p1", { type: "pick_skill", skill: "apprentice" });
    expect(player(s, "p1").stats.skills_picked).toBe(2);

    // Genius activation.
    s = mustApply(s, "p1", { type: "become_genius" });
    expect(player(s, "p1").stats.genius_activations).toBe(1);

    // Apprenticeship.
    player(s, "p2").skills.push("medic");
    s = mustApply(s, "p1", { type: "apprenticeship", target: "p2", skill: "medic" });
    expect(player(s, "p1").stats.apprenticeships_used).toBe(1);

    // Mush skill pick + Epigenetics reset.
    s = mustApply(s, "p0", { type: "pick_skill", skill: "epigenetics" });
    s = mustApply(s, "p0", { type: "reset_skills" });
    expect(player(s, "p0").stats.skills_picked).toBe(1);
    expect(player(s, "p0").stats.skills_reset).toBe(1);
    expect(s.shipStats.skills_picked).toBe(3);
    expect(s.shipStats.skills_reset).toBe(1);
  });

  it("follows the mind on Transfer, counts in pre-selection and for Mush, and stays hidden until game end", () => {
    let s = ship();
    const chamber = findEquip(s, "COMBUSTION_CHAMBER_ACCESS");
    player(s, "p1").room = chamber.room;
    player(s, "p0").room = chamber.room;

    // Both human and Mush count.
    s = mustApply(s, "p1", { type: "check_combustion", equipment: chamber.id });
    s = mustApply(s, "p0", { type: "check_combustion", equipment: chamber.id });
    expect(player(s, "p1").stats.combustion_checks).toBe(1);
    expect(player(s, "p0").stats.combustion_checks).toBe(1);
    expect(s.shipStats.combustion_checks).toBe(2);

    // Hidden while playing.
    expect(viewFor(s, "p1").shipStats).toBeNull();

    // Transfer swaps minds and their stats.
    drop(s, chamber.room, "cap1", SPACE_CAPSULE_ITEM);
    s = mustApply(s, "p1", { type: "open_capsule", item: "cap1" });
    swapMinds(s, player(s, "p1"), player(s, "p0"));
    expect(player(s, "p0").stats.space_capsules_opened).toBe(1);
    expect(player(s, "p1").stats.space_capsules_opened).toBeUndefined();

    // Revealed once ended.
    endGame(s, "human", "returned_to_sol");
    const endedView = viewFor(s, "p0");
    expect(endedView.shipStats?.space_capsules_opened).toBe(1);
    expect(endedView.crew?.find((c) => c.id === "p0")?.stats.space_capsules_opened).toBe(1);

    // Pre-selection counts too.
    let pre = ship();
    pre.preselection = true;
    const preChamber = findEquip(pre, "COMBUSTION_CHAMBER_ACCESS");
    player(pre, "p1").room = preChamber.room;
    pre = mustApply(pre, "p1", { type: "check_combustion", equipment: preChamber.id });
    expect(player(pre, "p1").stats.combustion_checks).toBe(1);
    expect(pre.shipStats.combustion_checks).toBe(1);
  });
});
