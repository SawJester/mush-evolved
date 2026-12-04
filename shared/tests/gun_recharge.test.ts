import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { produceItem } from "../src/items.ts";
import type { ItemTypeId } from "../src/itemIds.ts";
import { createGame } from "../src/rules.ts";
import { makeSeats, nextCycle, player, testConfig } from "./support.ts";

const base = testConfig();
const GUNS = Object.entries(base.weapons.types)
  .filter(([, w]) => w?.gun && w.charges !== undefined)
  .map(([type]) => type as ItemTypeId);

function ship() {
  return createGame(makeSeats(3), base, 7);
}

function giveGun(s: ReturnType<typeof ship>, type: ItemTypeId, charges: number) {
  const { item } = produceItem(s, player(s, "p0"), type);
  item.charges = charges;
  return item;
}

const chargesOf = (s: ReturnType<typeof ship>, id: string) => s.items.find((i) => i.id === id)!.charges;

describe("Gun recharge", () => {
  it("pins the configured number", () => {
    expect(DEFAULT_CONFIG.weapons.gunRechargePerCycle).toBe(1);
    expect(GUNS).toContain("blaster");
  });

  it.each(GUNS)("%s regains 1 charge per cycle change, never above its max", (type) => {
    const max = base.weapons.types[type]!.charges!;
    let s = ship();
    const gun = giveGun(s, type, 0);
    s = nextCycle(s);
    expect(chargesOf(s, gun.id)).toBe(Math.min(max, base.weapons.gunRechargePerCycle));
    for (let i = 0; i < max + 2; i++) s = nextCycle(s);
    expect(chargesOf(s, gun.id)).toBe(max);
  });

  it("a broken gun doesn't recharge", () => {
    let s = ship();
    const gun = giveGun(s, "blaster", 0);
    gun.broken = true;
    s = nextCycle(s);
    expect(chargesOf(s, gun.id)).toBe(0);
  });

  it("weapons that aren't guns gain no charges", () => {
    let s = ship();
    const { item: knife } = produceItem(s, player(s, "p0"), "knife");
    s = nextCycle(s);
    expect(chargesOf(s, knife.id)).toBeUndefined();
  });
});
