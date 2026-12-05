import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.ts";
import { NCC_LENS_ITEM, SNIPER_HELMET_ITEM } from "../src/itemIds.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { createGame } from "../src/rules.ts";
import type { ItemState } from "../src/types.ts";
import { makeSeats, option, testConfig } from "./support.ts";

const turretShot = { type: "turret_attack" } as const;
const patrolShot = { type: "patrol_attack" } as const;
const gunAttack = { type: "attack", weapon: "blaster-1" } as const;
const knifeAttack = { type: "attack", weapon: "knife-1" } as const;

/** p0 in a turret with a blaster and a knife, p1 in an outbound patrol ship, one hunter in space. */
function ship() {
  const s = createGame(makeSeats(3), testConfig(), 7);
  s.preselection = false;
  s.items = s.items.filter((i) => i.type !== SNIPER_HELMET_ITEM && i.type !== NCC_LENS_ITEM);
  s.hunters.list = [{ id: "h1", hp: 3, hitChance: 0.5, target: null }];
  s.players[0]!.room = "LASER_TURRET_A_0";
  s.players[1]!.room = "PATROL_SHIP_A_0";
  s.players[2]!.room = "LASER_TURRET_A_0";
  s.patrolShips.PATROL_SHIP_A_0 = { armor: 10, charges: 10, out: true, destroyed: false, onPlanet: null };
  s.items.push(
    { id: "blaster-1", type: "blaster", charges: 5, at: { kind: "player", id: "p0" } },
    { id: "knife-1", type: "knife", at: { kind: "player", id: "p0" } },
  );
  return s;
}

let n = 0;
const helmet = (owner: string, extra: Partial<ItemState> = {}): ItemState => ({ id: `helmet-${n++}`, type: SNIPER_HELMET_ITEM, at: { kind: "player", id: owner }, ...extra });

function chances(s: ReturnType<typeof ship>) {
  return {
    turret: option(s, "p0", turretShot)!.chance!,
    patrol: option(s, "p1", patrolShot)!.chance!,
    gun: option(s, "p0", gunAttack)!.chance!,
    knife: option(s, "p0", knifeAttack)!.chance!,
  };
}

describe("Sniper helmet", () => {
  it("pins the configured numbers and is implemented", () => {
    const { spaceAccuracyFactor, crewAccuracyFactor } = DEFAULT_CONFIG.sniperHelmet;
    expect([spaceAccuracyFactor, crewAccuracyFactor]).toEqual([1.1, 1.33]);
    expect(ITEM_TYPES[SNIPER_HELMET_ITEM].notImplemented).toBeFalsy();
  });

  it("multiplies turret, patrol ship and gun shots when carried, not knife blows", () => {
    const s = ship();
    const base = chances(s);
    s.items.push(helmet("p0"), helmet("p1"));
    const { spaceAccuracyFactor: space, crewAccuracyFactor: crew } = s.config.sniperHelmet;
    const after = chances(s);
    expect(after.turret).toBeCloseTo(base.turret * space);
    expect(after.patrol).toBeCloseTo(base.patrol * space);
    expect(after.gun).toBeCloseTo(base.gun * crew);
    expect(after.knife).toBeCloseTo(base.knife);
  });

  it("does nothing on the floor or when broken", () => {
    const s = ship();
    const base = chances(s);
    s.items.push({ id: "floor", type: SNIPER_HELMET_ITEM, at: { kind: "room", id: "LASER_TURRET_A_0" } }, helmet("p0", { broken: true }));
    expect(chances(s)).toEqual(base);
  });

  it("stacks with each other helmet carried", () => {
    const s = ship();
    const base = chances(s);
    s.items.push(helmet("p0"), helmet("p0"));
    const { spaceAccuracyFactor: space, crewAccuracyFactor: crew } = s.config.sniperHelmet;
    expect(chances(s).turret).toBeCloseTo(base.turret * space ** 2);
    expect(chances(s).gun).toBeCloseTo(base.gun * crew ** 2);
  });

  it("stacks with the NCC lens", () => {
    const s = ship();
    const base = chances(s);
    s.items.push(helmet("p0"), { id: "lens", type: NCC_LENS_ITEM, at: { kind: "player", id: "p0" } });
    expect(chances(s).turret).toBeCloseTo(base.turret * s.config.sniperHelmet.spaceAccuracyFactor * s.config.nccLens.spaceAccuracyFactor);
    expect(chances(s).gun).toBeCloseTo(base.gun * s.config.sniperHelmet.crewAccuracyFactor * s.config.nccLens.crewAccuracyFactor);
  });
});
