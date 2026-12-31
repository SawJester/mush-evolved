// What a log line sends about a thing with a name (#965), and what it holds back when a ninja acts.

import { describe, expect, it } from "vitest";
import { botanyCycle } from "../src/botany.ts";
import { breakItem } from "../src/breakage.ts";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { fireCycle } from "../src/fire.ts";
import { CAT_ITEM, CUSTOMIZED_BLASTER_ITEM, ITRACKIE_ITEM, SUPPORT_DRONE_ITEM, TREE_POT_ITEM } from "../src/itemIds.ts";
import { itemParams, namedItemParams } from "../src/items.ts";
import { logPrivate, logPublic, SOMEONE, withNinjaActor } from "../src/log.ts";
import { createGame, viewFor } from "../src/rules.ts";
import type { GameState, ItemState, LogParams } from "../src/types.ts";
import { makeSeats, mustApply, player, testConfig } from "./support.ts";

const ROOM = "CORRIDOR_A";
const BANANA = "fruit_banana";

/** p0 (a Mush with Ninja), p1 and p2 in one room. */
function ship(): GameState {
  const s = createGame(makeSeats(3), testConfig({ startRoom: ROOM, startItems: DEFAULT_CONFIG.startItems }), 42);
  player(s, "p0").role = "mush";
  player(s, "p0").mushSkills = ["ninja"];
  return s;
}

const ninja = (s: GameState): GameState => mustApply(s, "p0", { type: "become_ninja" });

function add(s: GameState, item: Omit<ItemState, "id" | "at">): ItemState {
  const added: ItemState = { id: `named-${s.items.length}`, at: { kind: "room", id: ROOM }, ...item };
  s.items.push(added);
  return added;
}

const blaster = (s: GameState) => add(s, { type: CUSTOMIZED_BLASTER_ITEM, owner: "p0", customName: "Zap", charges: 3 });
const pot = (s: GameState) => add(s, { type: TREE_POT_ITEM, owner: "p0", customName: "Bob", plant: { species: BANANA, age: null, thirst: 1, sick: true } });
const drone = (s: GameState, customName?: string) =>
  add(s, { type: SUPPORT_DRONE_ITEM, owner: "p0", ...(customName && { customName }), drone: { ...s.items.find((i) => i.drone)!.drone!, name: "Robbie", serial: 42 } });

const paramsOf = (s: GameState, key: string): LogParams | undefined => s.log.findLast((e) => e.key === key)?.params;

describe("the params naming an item", () => {
  it("carry a custom name, a drone's own name and serial, and a named plant's species", () => {
    const s = ship();
    expect(namedItemParams(blaster(s))).toEqual({ item: CUSTOMIZED_BLASTER_ITEM, itemName: "Zap" });
    expect(namedItemParams(pot(s))).toEqual({ item: TREE_POT_ITEM, itemName: "Bob", itemSpecies: BANANA });
    expect(namedItemParams(drone(s))).toEqual({ item: SUPPORT_DRONE_ITEM, itemName: "Robbie", itemSerial: 42 });
    expect(namedItemParams(drone(s, "Dalek"))).toEqual({ item: SUPPORT_DRONE_ITEM, itemName: "Dalek" });
  });

  it("are the type alone for a thing without a name, plus the owner for an iTrackie", () => {
    const s = ship();
    expect(namedItemParams(add(s, { type: CUSTOMIZED_BLASTER_ITEM, owner: "p0" }))).toEqual({ item: CUSTOMIZED_BLASTER_ITEM });
    expect(namedItemParams(add(s, { type: TREE_POT_ITEM, plant: { species: BANANA, age: null, thirst: 0, sick: false } }))).toEqual({ item: TREE_POT_ITEM });
    expect(namedItemParams(add(s, { type: CAT_ITEM }))).toEqual({ item: CAT_ITEM });
    expect(itemParams(s, add(s, { type: ITRACKIE_ITEM, owner: "p1" }))).toEqual({ item: ITRACKIE_ITEM, owner: player(s, "p1").character });
  });
});

describe("lines about a named thing", () => {
  it("name it when it is taken, hidden and examined", () => {
    const s = ship();
    const { id } = blaster(s);
    const taken = mustApply(s, "p0", { type: "take", item: id });
    expect(paramsOf(taken, "pickedUp")).toMatchObject({ itemName: "Zap" });
    expect(paramsOf(mustApply(taken, "p0", { type: "hide", item: id }), "hid")).toMatchObject({ itemName: "Zap" });
    expect(paramsOf(mustApply(taken, "p0", { type: "examine", target: { kind: "item", id } }), "examineItem")).toMatchObject({ itemName: "Zap" });
  });

  it("send the species with a named plant's own lines", () => {
    const s = ship();
    const { id } = pot(s);
    expect(paramsOf(mustApply(s, "p1", { type: "water", item: id }), "wateredNamedPlant")).toMatchObject({ plant: "Bob", item: BANANA });
  });

  it("name what fire breaks or kills and a plant that dies of its disease, hidden or not", () => {
    const burn = (hiddenBy?: string) => {
      const s = ship();
      s.config = testConfig({ ...s.config, fire: { breakChance: 1, spreadChance: 0, hullChance: 0 }, botany: { diseaseDeathCycles: 0 } });
      const things = [blaster(s), pot(s)];
      if (hiddenBy) for (const thing of things) thing.hiddenBy = hiddenBy;
      const sick = structuredClone(s);
      botanyCycle(sick);
      s.fires = [ROOM];
      fireCycle(s);
      return [paramsOf(s, "fireBrokeItem"), paramsOf(s, "fireKilledPlant"), paramsOf(sick, "plantDied")];
    };
    const plant = { item: BANANA, itemName: "Bob", itemSpecies: BANANA };
    const named = [{ item: CUSTOMIZED_BLASTER_ITEM, itemName: "Zap" }, plant, plant];
    expect(burn()).toEqual(named);
    expect(burn("p0")).toEqual(named);
  });

  it("NERON names the broken thing, and not where it is", () => {
    const s = ship();
    breakItem(s, drone(s, "Dalek"), true);
    const announced = s.chat.map((m) => m.system).find((m) => m?.key === "itemBroken");
    expect(announced?.params).toEqual({ item: SUPPORT_DRONE_ITEM, itemName: "Dalek" });
  });
});

describe("a ninja's lines call a renamed thing by its type only", () => {
  /** What p1 is sent of the ninja's last action. */
  const seenBy = (s: GameState) => viewFor(s, "p1").log.at(-1)!;

  it("when it is handled", () => {
    const s = ship();
    const { id } = blaster(s);
    const { id: potId } = pot(s);
    const on = ninja(s);
    expect(seenBy(mustApply(on, "p0", { type: "take", item: id })).params).toEqual({ name: SOMEONE, item: CUSTOMIZED_BLASTER_ITEM });
    expect(seenBy(mustApply(on, "p0", { type: "take", item: potId })).params).toEqual({ name: SOMEONE, item: TREE_POT_ITEM });
  });

  it("when a named plant is watered or treated, using the unnamed plant's line", () => {
    const s = ship();
    const { id } = pot(s);
    const watered = mustApply(ninja(s), "p0", { type: "water", item: id });
    expect(seenBy(watered)).toMatchObject({ key: "wateredPlant", params: { name: SOMEONE, item: BANANA } });
    expect(JSON.stringify(viewFor(watered, "p1").log)).not.toContain("Bob");
  });

  it("when a renamed drone is upgraded; a drone's own name and number stay", () => {
    const s = ship();
    const actor = player(s, "p0").character;
    const log = (params: LogParams) => withNinjaActor("p0", () => logPublic(s, ROOM, "droneUpgraded", { name: actor, upgrade: "turbo", ...params }));
    log({ drone: "Dalek" });
    expect(seenBy(s)).toMatchObject({ key: "droneUpgradedUnnamed" });
    expect(seenBy(s).params).toEqual({ name: SOMEONE, upgrade: "turbo", item: SUPPORT_DRONE_ITEM });
    log({ drone: "Robbie", serial: 42 });
    expect(seenBy(s)).toMatchObject({ key: "droneUpgraded", params: { name: SOMEONE, drone: "Robbie", serial: 42 } });
    const { id } = drone(s);
    expect(seenBy(mustApply(ninja(s), "p0", { type: "take", item: id })).params).toMatchObject({ itemName: "Robbie", itemSerial: 42 });
  });

  it("also in a line that doesn't mention the ninja at all, but not in the ninja's own private lines", () => {
    const s = ship();
    const params = { item: CUSTOMIZED_BLASTER_ITEM, itemName: "Zap" };
    withNinjaActor("p0", () => {
      logPublic(s, ROOM, "tubeArrived", params);
      logPrivate(s, "p0", "examineItem", params);
    });
    const arrived = s.log.find((e) => e.key === "tubeArrived")!;
    expect(arrived.params).toEqual({ item: CUSTOMIZED_BLASTER_ITEM });
    expect(arrived.maskedActor).toBeUndefined();
    expect(paramsOf(s, "examineItem")).toEqual(params);
  });
});
