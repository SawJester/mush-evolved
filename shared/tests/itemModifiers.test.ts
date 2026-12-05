import { describe, expect, it } from "vitest";
import { ITEM_TYPES, type ItemType } from "../src/itemTypes.ts";
import { MODIFIERS, allModifierIds, itemModifierId, itemModifierIds, modifierIds, withItemsFrozen } from "../src/modifiers.ts";
import { ITEM_MODIFIERS } from "../src/modifiers/items/index.ts";
import { createGame } from "../src/rules.ts";
import type { ItemTypeId } from "../src/itemIds.ts";
import type { ItemState } from "../src/types.ts";
import { makeSeats, player, testConfig } from "./support.ts";

// Two real item types given a modifier only in this table, so the lookup is tested before any item uses it.
const STACKING = "knife" as ItemTypeId;
const SINGLE = "rope" as ItemTypeId;
const FLOOR = "drill" as ItemTypeId;
const TYPES: Record<string, ItemType> = {
  ...ITEM_TYPES,
  [STACKING]: { modifier: { stacks: true } },
  [SINGLE]: { modifier: { stacks: false } },
  [FLOOR]: { modifier: { stacks: true, where: "floor" } },
};

function ship() {
  const s = createGame(makeSeats(2), testConfig(), 7);
  s.items = s.items.filter((i) => i.type !== STACKING && i.type !== SINGLE && i.type !== FLOOR);
  return s;
}

let n = 0;
const item = (type: ItemTypeId, at: ItemState["at"], extra: Partial<ItemState> = {}): ItemState => ({ id: `test-${n++}`, type, at, ...extra });
const carried = (id: string) => ({ kind: "player", id }) as const;

describe("item modifiers", () => {
  it("every item type with a modifier has one registered under its id, and every registered one belongs to such a type", () => {
    const declared = Object.entries(ITEM_TYPES).filter(([, t]) => t.modifier).map(([type]) => itemModifierId(type as ItemTypeId));
    expect(Object.keys(ITEM_MODIFIERS).sort()).toEqual(declared.sort());
    for (const id of declared) expect(MODIFIERS[id]).toBe(ITEM_MODIFIERS[id]);
  });

  it("gives one id per carried copy of a stacking type and one in all for the others", () => {
    const s = ship();
    s.items.push(item(STACKING, carried("p0")), item(STACKING, carried("p0")), item(SINGLE, carried("p0")), item(SINGLE, carried("p0")));
    expect(itemModifierIds(s, player(s, "p0"), TYPES)).toEqual(["knife_item", "knife_item", "rope_item"]);
  });

  it("ignores broken items, items on the floor and other players' items", () => {
    const s = ship();
    const p0 = player(s, "p0");
    s.items.push(item(STACKING, carried("p0"), { broken: true }), item(STACKING, { kind: "room", id: p0.room }), item(SINGLE, carried("p1")));
    expect(itemModifierIds(s, p0, TYPES)).toEqual([]);
  });

  it("adds the carried items' ids after the player's own, and nothing without any", () => {
    const s = ship();
    const p0 = player(s, "p0");
    s.items = s.items.filter((i) => !(i.at.kind === "player" && i.at.id === "p0"));
    expect(allModifierIds(s, p0)).toEqual(modifierIds(p0));
    s.items.push(item("rolling_boulder", carried("p0")));
    expect(allModifierIds(s, p0)).toEqual([...modifierIds(p0), "rolling_boulder_item"]);
  });

  it("a frozen pass computes each player's item ids once; the next pass sees changes", () => {
    const s = ship();
    const p0 = player(s, "p0");
    s.items = s.items.filter((i) => !(i.at.kind === "player" && i.at.id === "p0"));
    withItemsFrozen(() => {
      expect(allModifierIds(s, p0)).toEqual(modifierIds(p0));
      s.items.push(item("rolling_boulder", carried("p0")));
      expect(allModifierIds(s, p0)).toEqual(modifierIds(p0));
    });
    expect(allModifierIds(s, p0)).toEqual([...modifierIds(p0), "rolling_boulder_item"]);
  });

  it("counts a floor type lying in the player's room, once per copy, but not in another room or carried by anyone", () => {
    const s = ship();
    const p0 = player(s, "p0");
    const elsewhere = p0.room === "BRIDGE" ? "LABORATORY" : "BRIDGE";
    s.items.push(
      item(FLOOR, { kind: "room", id: p0.room }),
      item(FLOOR, { kind: "room", id: p0.room }),
      item(FLOOR, { kind: "room", id: p0.room }, { broken: true }),
      item(FLOOR, { kind: "room", id: elsewhere }),
      item(FLOOR, carried("p0")),
      item(FLOOR, carried("p1")),
    );
    expect(itemModifierIds(s, p0, TYPES)).toEqual(["drill_item", "drill_item"]);
  });
});
