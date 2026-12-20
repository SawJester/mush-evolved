// Wiring tests for the v2 movement, time and daily-life stats (#753, part of #562). Actions whose setup needs a project,
// a terminal or a plan (arcade, jukebox, tube, freezer, microwave, lunchbox, jettison, push, summons, corpse cooking)
// assert their stat in their own test files.

import { describe, expect, it } from "vitest";
import { soil } from "../src/dirt.ts";
import { produceItem } from "../src/items.ts";
import { swapMinds } from "../src/mind.ts";
import { dropped } from "../src/queueCore.ts";
import { createGame } from "../src/rules.ts";
import type { GameConfig, GameState, ItemState, RoomId } from "../src/types.ts";
import type { WeaponStats } from "../src/types/config.ts";
import { makeSeats, mustApply, nextCycle, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, no character modifiers so costs and chances are predictable. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

/** Puts an item in `id`'s hands. */
function give(s: GameState, id: string, itemId: string, type: string, extra: Partial<ItemState> = {}): void {
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...extra } as ItemState);
}

describe("Movement, Time & Resources stats (v2)", () => {
  it("counts AP converted to MP on a move, and nothing when MP pays", () => {
    let s = ship();
    const p1 = player(s, "p1");
    p1.room = "LABORATORY";
    p1.mp = 0;
    const to = s.config.rooms.LABORATORY![0]!;
    s = mustApply(s, "p1", { type: "move", to });
    expect(player(s, "p1").stats.ap_converted_to_mp).toBe(s.config.movement.apPerConversion);
    s = mustApply(s, "p1", { type: "move", to: "LABORATORY" });
    expect(player(s, "p1").stats.ap_converted_to_mp).toBe(s.config.movement.apPerConversion);
    expect(s.shipStats.ap_converted_to_mp).toBe(s.config.movement.apPerConversion);
  });

  it("counts the AP a bed adds at the cycle change, only up to the AP cap", () => {
    let s = ship({ manualCycles: true });
    const bed = findEquip(s, "BED");
    for (const id of ["p1", "p2"]) player(s, id).room = bed.room;
    s = mustApply(s, "p1", { type: "lie_down", equipment: bed.id });
    player(s, "p1").ap = 0;
    s = nextCycle(s);
    expect(player(s, "p1").stats.ap_gained_from_beds).toBe(1);
    // Standing up: no bed AP.
    expect(player(s, "p2").stats.ap_gained_from_beds).toBeUndefined();
    // Already at the cap: the bed adds nothing.
    player(s, "p1").ap = player(s, "p1").maxAp;
    s = nextCycle(s);
    expect(player(s, "p1").stats.ap_gained_from_beds).toBe(1);
  });

  it("counts cycles inactive and comatose at the cycle change", () => {
    let s = ship({ manualCycles: true });
    player(s, "p1").inactivity = "inactive";
    player(s, "p2").statusCycles.coma = 3;
    s = nextCycle(s);
    expect(player(s, "p1").stats.cycles_inactive).toBe(1);
    expect(player(s, "p2").stats.cycles_comatose).toBe(1);
    expect(player(s, "p3").stats.cycles_inactive).toBeUndefined();
    expect(player(s, "p3").stats.cycles_comatose).toBeUndefined();
  });

  it("counts critical hits and fumbles on attacks", () => {
    const base = noCharacterModifiers(testConfig());
    const knife = base.weapons.types.knife!;
    const tuned = (change: Partial<WeaponStats>): GameConfig => ({
      ...base,
      weapons: { ...base.weapons, types: { ...base.weapons.types, knife: { ...knife, ...change } } },
    });
    const crit = knife.hitOutcomes.filter((o) => o.critical && !o.effects?.instantKill);
    const fumble = knife.missOutcomes.filter((o) => o.fumble);
    for (const [change, stat] of [
      [{ accuracy: 1, hitOutcomes: crit }, "critical_successes"],
      [{ accuracy: 0, missOutcomes: fumble }, "critical_failures"],
    ] as const) {
      let s = withoutDrugs(createGame(makeSeats(4), tuned(change), 3, { p0: "mush" }));
      for (const id of ["p1", "p2"]) player(s, id).room = "SICK_BAY";
      give(s, "p1", "w", "knife");
      s = mustApply(s, "p1", { type: "attack", weapon: "w", target: "p2" });
      expect(player(s, "p1").stats[stat]).toBe(1);
    }
  });

  it("counts a queued action dropped for the living actor only", () => {
    const s = ship();
    dropped(s, player(s, "p1"), { type: "ready" });
    player(s, "p2").alive = false;
    dropped(s, player(s, "p2"), { type: "ready" });
    expect(player(s, "p1").stats.actions_queued_dropped).toBe(1);
    expect(player(s, "p2").stats.actions_queued_dropped).toBeUndefined();
    expect(s.shipStats.actions_queued_dropped).toBe(1);
  });
});

describe("Food, Drink & Hygiene stats (v2)", () => {
  it("counts each kind of food eaten, by humans and Mush alike", () => {
    let s = ship();
    const eat = (id: string, itemId: string, type: string, extra: Partial<ItemState> = {}) => {
      give(s, id, itemId, type, extra);
      player(s, id).satiety = 0;
      player(s, id).ap = 10;
      s = mustApply(s, id, { type: "consume", item: itemId });
    };
    for (const id of ["p0", "p1"]) {
      eat(id, `${id}-c`, "cooked_ration");
      eat(id, `${id}-u`, "uncooked_ration");
      eat(id, `${id}-s`, "alien_steak", { spoil: "unstable" });
      eat(id, `${id}-o`, "organic_scraps");
      eat(id, `${id}-b`, "fruit_banana");
      eat(id, `${id}-a`, "fruit01");
      eat(id, `${id}-h`, "graft_fruit01_fruit02");
    }
    for (const id of ["p0", "p1"]) {
      expect(player(s, id).stats).toMatchObject({
        cooked_rations_eaten: 1,
        uncooked_rations_eaten: 1,
        rations_eaten: 2,
        alien_steaks_eaten: 1,
        organic_waste_eaten: 1,
        fruits_eaten: 3,
        alien_fruits_eaten: 1,
        hybrid_fruits_eaten: 1,
        spoiled_food_eaten: 1,
      });
    }
    expect(s.shipStats.fruits_eaten).toBe(6);
  });

  it("counts cycles hungry for humans only", () => {
    let s = ship({ manualCycles: true });
    for (const id of ["p0", "p1"]) {
      player(s, id).satiety = 0;
      player(s, id).satietyZeroSince = s.cycle - s.config.hunger.hungryAfterCycles - 1;
    }
    s = nextCycle(s);
    expect(player(s, "p1").stats.cycles_hungry).toBe(1);
    expect(player(s, "p0").stats.cycles_hungry).toBeUndefined();
  });

  it("counts getting dirty, but not when already dirty or saved by an apron", () => {
    const s = ship();
    soil(s, player(s, "p1"));
    soil(s, player(s, "p1"));
    give(s, "p2", "apron", "apron");
    soil(s, player(s, "p2"));
    expect(player(s, "p1").stats.times_soiled).toBe(1);
    expect(player(s, "p2").stats.times_soiled).toBeUndefined();
  });

  it("counts a shower with Super Soap", () => {
    let s = ship();
    const shower = findEquip(s, "SHOWER");
    for (const id of ["p1", "p2"]) player(s, id).room = shower.room;
    give(s, "p1", "soap", "super_soap");
    s = mustApply(s, "p1", { type: "shower", equipment: shower.id });
    s = mustApply(s, "p2", { type: "shower", equipment: shower.id });
    expect(player(s, "p1").stats.super_soap_showers).toBe(1);
    expect(player(s, "p2").stats.super_soap_showers).toBeUndefined();
    expect(player(s, "p2").stats.showers_taken).toBe(1);
  });
});

describe("Daily life stats (v2)", () => {
  it("counts things examined, items taken, dropped, hidden, searched for and found", () => {
    let s = ship();
    for (const id of ["p1", "p2"]) player(s, id).room = "LABORATORY";
    s.items.push({ id: "box", type: "plastic_scraps", at: { kind: "room", id: "LABORATORY" } } as ItemState);
    s = mustApply(s, "p1", { type: "examine", target: { kind: "item", id: "box" } });
    s = mustApply(s, "p1", { type: "examine", target: { kind: "equipment", id: "LABORATORY:RESEARCH_LAB" } });
    s = mustApply(s, "p1", { type: "take", item: "box" });
    s = mustApply(s, "p1", { type: "drop", item: "box" });
    s = mustApply(s, "p1", { type: "take", item: "box" }, { type: "hide", item: "box" });
    s = mustApply(s, "p2", { type: "search" });
    s = mustApply(s, "p2", { type: "search" });
    expect(player(s, "p1").stats).toMatchObject({ things_examined: 2, items_taken: 2, items_dropped: 1, items_hidden: 1 });
    expect(player(s, "p2").stats).toMatchObject({ search_actions: 2, items_found_searching: 1 });
  });
});

describe("v2 daily-life stats across Transfers, pre-selection and roles", () => {
  it("count in pre-selection, for a Mush, and follow the mind through a Transfer", () => {
    const s = ship();
    s.preselection = true;
    const { item } = produceItem(s, player(s, "p0"), "cooked_ration");
    player(s, "p0").satiety = 0;
    const after = mustApply(s, "p0", { type: "consume", item: item.id });
    expect(player(after, "p0").stats.cooked_rations_eaten).toBe(1);
    // The mind that ate moves to p1's body; p0's body now holds p1's mind, which ate nothing.
    swapMinds(after, player(after, "p0"), player(after, "p1"));
    expect(player(after, "p1").stats.cooked_rations_eaten).toBe(1);
    expect(player(after, "p0").stats.cooked_rations_eaten).toBeUndefined();
  });
});
