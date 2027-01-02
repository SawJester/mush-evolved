import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { FUEL_CAPSULE_ITEM, LOCKBOX_ITEM, OXYGEN_CAPSULE_ITEM } from "../src/itemIds.ts";
import { deliverToRoom, lockboxLoads } from "../src/lockbox.ts";
import { itemName } from "../src/names.ts";
import { applyAction, createGame, viewFor } from "../src/rules.ts";
import type { Action, Container, GameConfig, GameState, ItemState, PlayerId } from "../src/types.ts";
import { clone, costOf, makeSeats, mustApply, offered, option, pickSkill, player, testConfig } from "./support.ts";

const ROOM = "STORAGE_FRONT";
const FLOOR: Container = { kind: "room", id: ROOM };
const HANDS: Container = { kind: "player", id: "p0" };
const open = (item = "box"): Action => ({ type: "open_lockbox", item });

/** p0 and p1 in front storage, p2 elsewhere; no item in p0's hands. */
function ship(config: Partial<GameConfig> = {}): GameState {
  const s = createGame(makeSeats(3), testConfig(config), 5);
  player(s, "p0").room = player(s, "p1").room = ROOM;
  player(s, "p2").room = "REFECTORY";
  s.items = s.items.filter((i) => i.at.id !== "p0");
  return s;
}

function withBox(at: Container, charges: number, extra: Partial<ItemState> = {}): GameState {
  const s = ship();
  s.items.push({ id: "box", type: LOCKBOX_ITEM, at, holds: FUEL_CAPSULE_ITEM, charges, ...extra });
  return s;
}

/** Fills p0's hands with junk, leaving `free` slots. */
function fillHands(s: GameState, free = 0): void {
  const held = s.items.filter((i) => i.at.kind === "player" && i.at.id === "p0").length;
  const junk = s.config.inventorySlots - held - free;
  for (let i = 0; i < junk; i++) s.items.push({ id: `junk${i}`, type: "plastic_scraps", at: HANDS });
}

const carried = (s: GameState, type: string, id: PlayerId = "p0") => s.items.filter((i) => i.type === type && i.at.kind === "player" && i.at.id === id).length;
const opened = (s: GameState, id: PlayerId) => viewFor(s, id).log.filter((e) => e.key === "lockboxOpened");

describe("lockboxes", () => {
  it("cost nothing to open and hold at most 4", () => {
    expect([DEFAULT_CONFIG.lockbox.cost.ap, DEFAULT_CONFIG.lockbox.capacity]).toEqual([0, 4]);
  });

  it("split a delivery into full boxes and a rest", () => {
    expect(lockboxLoads(10, 4)).toEqual([4, 4, 2]);
    expect(lockboxLoads(8, 4)).toEqual([4, 4]);
    expect(lockboxLoads(1, 4)).toEqual([1]);
    expect(lockboxLoads(0, 4)).toEqual([]);
  });

  it("never mix fuel and oxygen in a delivery, and leave other goods loose", () => {
    const s = ship();
    s.items = [];
    deliverToRoom(s, ROOM, FUEL_CAPSULE_ITEM, 5);
    deliverToRoom(s, ROOM, OXYGEN_CAPSULE_ITEM, 2);
    deliverToRoom(s, ROOM, "tree_pot", 2);
    expect(s.items.map((i) => [i.type, i.holds, i.charges])).toEqual([
      [LOCKBOX_ITEM, FUEL_CAPSULE_ITEM, 4],
      [LOCKBOX_ITEM, FUEL_CAPSULE_ITEM, 1],
      [LOCKBOX_ITEM, OXYGEN_CAPSULE_ITEM, 2],
      ["tree_pot", undefined, undefined],
      ["tree_pot", undefined, undefined],
    ]);
  });

  it("open carried or on the floor: one capsule to the opener's hands, publicly", () => {
    expect(ACTIONS.open_lockbox.visibility).toBe("public");
    for (const at of [HANDS, FLOOR]) {
      const s = withBox(at, 3);
      expect(costOf(s, "p0", open())).toEqual({ ap: s.config.lockbox.cost.ap, mp: 0 });
      const next = mustApply(s, "p0", open());
      expect(carried(next, FUEL_CAPSULE_ITEM)).toBe(1);
      expect(next.items.find((i) => i.id === "box")).toMatchObject({ at, charges: 2 });
      for (const id of ["p0", "p1"]) {
        expect(opened(next, id)).toMatchObject([{ params: { name: player(s, "p0").character, item: FUEL_CAPSULE_ITEM } }]);
      }
      expect(opened(next, "p2")).toEqual([]);
    }
  });

  it("disappear once empty", () => {
    const next = mustApply(withBox(FLOOR, 1), "p0", open());
    expect(next.items.some((i) => i.id === "box")).toBe(false);
    expect(carried(next, FUEL_CAPSULE_ITEM)).toBe(1);
  });

  it("show Open disabled with full hands, and change nothing", () => {
    for (const [at, charges] of [[FLOOR, 1], [FLOOR, 3], [HANDS, 2]] as const) {
      const s = withBox(at, charges);
      fillHands(s);
      expect(option(s, "p0", open())?.lacks).toEqual(["space"]);
      const before = clone(s);
      expect(applyAction(s, "p0", open()).ok).toBe(false);
      expect(s).toEqual(before);
    }
  });

  it("open with full hands when carried with one capsule left", () => {
    const s = withBox(HANDS, 1);
    fillHands(s);
    const next = mustApply(s, "p0", open());
    expect(next.items.some((i) => i.id === "box")).toBe(false);
    expect(carried(next, FUEL_CAPSULE_ITEM)).toBe(1);
    expect(next.items.filter((i) => i.at.id === "p0")).toHaveLength(s.config.inventorySlots);
  });

  it("won't open a carried last-capsule lockbox when already over capacity", () => {
    const s = withBox(HANDS, 1);
    fillHands(s);
    s.items.push({ id: "extra", type: "plastic_scraps", at: HANDS });
    expect(option(s, "p0", open())?.lacks).toEqual(["space"]);
    expect(applyAction(s, "p0", open()).ok).toBe(false);
  });

  it("can't be opened out of reach, when hidden by someone else, or if they aren't lockboxes", () => {
    expect(offered(withBox({ kind: "room", id: "REFECTORY" }, 2), "p0")).not.toContainEqual(open());
    const hidden = withBox(FLOOR, 2, { hiddenBy: "p1" });
    expect(offered(hidden, "p0")).not.toContainEqual(open());
    expect(applyAction(hidden, "p0", open()).ok).toBe(false);
    expect(viewFor(hidden, "p0").roomItems.some((i) => i.id === "box")).toBe(false);
    const s = ship();
    s.items.push({ id: "wrench", type: "wrench", at: HANDS });
    expect(applyAction(s, "p0", open("wrench")).ok).toBe(false);
  });

  it("show what is inside to anyone who can see them, by name too", () => {
    const s = withBox(FLOOR, 3);
    for (const id of ["p0", "p1"]) {
      const box = viewFor(s, id).roomItems.find((i) => i.id === "box")!;
      expect(box).toMatchObject({ holds: FUEL_CAPSULE_ITEM, charges: 3 });
      expect(itemName("en", box)).toBe("Lockbox: Fuel capsule");
    }
    expect(JSON.stringify(viewFor(s, "p2"))).not.toContain('"holds"');
  });

  it("can be taken, dropped and hidden", () => {
    expect(offered(withBox(FLOOR, 2), "p0")).toContainEqual({ type: "take", item: "box" });
    expect(offered(withBox(HANDS, 2), "p0")).toContainEqual({ type: "drop", item: "box" });
    expect(offered(withBox(HANDS, 2), "p0")).toContainEqual({ type: "hide", item: "box" });
  });

  it("don't count as loose capsules at the chamber or a tank", () => {
    for (const [holds, type, equipment] of [
      [FUEL_CAPSULE_ITEM, "load_fuel", "COMBUSTION_CHAMBER_ACCESS"],
      [FUEL_CAPSULE_ITEM, "return_fuel", "FUEL_TANK"],
      [OXYGEN_CAPSULE_ITEM, "return_oxygen", "OXYGEN_TANK"],
    ] as const) {
      const s = withBox(HANDS, 2, { holds });
      player(s, "p0").room = Object.keys(s.equipment).find((r) => s.equipment[r]!.some((e) => e.type === equipment))!;
      s.ship.oxygen = s.ship.fuel = 5;
      expect(offered(s, "p0").some((a) => a.type === type)).toBe(false);
      const after = mustApply(s, "p0", open());
      expect(offered(after, "p0").some((a) => a.type === type)).toBe(true);
    }
  });
});

describe("where lockboxes come from", () => {
  it("a space capsule's capsule is in a lockbox of 1, where the space capsule was", () => {
    for (const holds of [FUEL_CAPSULE_ITEM, OXYGEN_CAPSULE_ITEM]) {
      const s = ship({ spaceCapsule: { ...DEFAULT_CONFIG.spaceCapsule, contents: [holds], injuryChance: 0 } });
      player(s, "p0").ap = 5;
      s.items.push({ id: "cap", type: "space_capsule", at: FLOOR });
      const next = mustApply(s, "p0", { type: "open_capsule", item: "cap" });
      expect(next.items.find((i) => i.id === "cap")).toEqual({ id: "cap", type: LOCKBOX_ITEM, at: HANDS, holds, charges: 1 });
      const line = viewFor(next, "p1").log.find((e) => e.key === "capsuleOpened");
      expect(line?.params).toMatchObject({ item: LOCKBOX_ITEM, holds });
    }
  });

  it("Snoop finds a lockbox of 1 and still counts the capsule in the Scrapper's stats", () => {
    for (const [holds, stat] of [
      [FUEL_CAPSULE_ITEM, "skill_metaliciste_fuel_capsules_gained"],
      [OXYGEN_CAPSULE_ITEM, "skill_metaliciste_oxygen_capsules_gained"],
    ] as const) {
      const nothingElse = Object.fromEntries(Object.keys(DEFAULT_CONFIG.snoop.items).map((type) => [type, 0]));
      const start = ship({ snoop: { ...DEFAULT_CONFIG.snoop, items: { ...nothingElse, [holds]: 1 }, dirtyChance: 0, injuryChance: 0 } });
      const s = pickSkill(start, "p0", "metaliciste");
      const next = mustApply(s, "p0", { type: "snoop" });
      expect(next.items.find((i) => i.type === LOCKBOX_ITEM)).toMatchObject({ at: HANDS, holds, charges: 1 });
      expect(carried(next, holds)).toBe(0);
      expect(player(next, "p0").stats[stat]).toBe(1);
      expect(viewFor(next, "p0").log.at(-1)).toMatchObject({ key: "snooped", params: { item: LOCKBOX_ITEM, holds } });
    }
  });
});
