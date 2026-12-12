// The Stun Gun (owner, 2026-12-06): a gun dealing 1 damage that stuns, with the Blaster's other numbers.

import { describe, expect, it } from "vitest";
import { STUN_GUN_OUTCOMES } from "../src/config/weaponOutcomes.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { applyAction, createGame } from "../src/rules.ts";
import type { WeaponHitOutcome, WeaponMissOutcome, WeaponStats } from "../src/types/config.ts";
import type { Action, GameConfig, GameState, PlayerId } from "../src/types.ts";
import { makeSeats, must, nextCycle, noCharacterModifiers, offered, player, testConfig, withoutDrugs } from "./support.ts";

const base = noCharacterModifiers(testConfig());
const GUN = "stun_gun";
const STUN = "stunned_injury";
const stats = base.weapons.types[GUN]!;
const [HIT, CRIT] = STUN_GUN_OUTCOMES.hitOutcomes as [WeaponHitOutcome, WeaponHitOutcome];
const [NOTHING, BREAK, DROP] = STUN_GUN_OUTCOMES.missOutcomes as [WeaponMissOutcome, WeaponMissOutcome, WeaponMissOutcome];

/** The config with the gun's stats changed (to force a hit or a miss, and one outcome). */
function tuned(change: Partial<WeaponStats>): GameConfig {
  return { ...base, weapons: { ...base.weapons, types: { ...base.weapons.types, [GUN]: { ...stats, ...change } } } };
}
const onHit = (outcome: WeaponHitOutcome) => tuned({ accuracy: 1, hitOutcomes: [outcome] });
const onMiss = (outcome: WeaponMissOutcome) => tuned({ accuracy: 0, missOutcomes: [outcome] });

/** p0 and p1 share the sick bay; p0 carries a stun gun ("w") holding `charges`. */
function ship(charges: number, config: GameConfig = base): GameState {
  const s = withoutDrugs(createGame(makeSeats(3), config, 3));
  for (const id of ["p0", "p1"]) player(s, id).room = "SICK_BAY";
  player(s, "p2").room = "REFECTORY";
  s.items.push({ id: "w", type: GUN, at: { kind: "player", id: "p0" }, charges });
  return s;
}

const shoot = (target: PlayerId): Action => ({ type: "attack", weapon: "w", target });
const gun = (s: GameState) => s.items.find((i) => i.id === "w");
const stunned = (s: GameState, id: PlayerId) => player(s, id).statuses.includes(STUN);

describe("Stun Gun", () => {
  it("pins the owner's numbers: a gun, 1 damage, 50%, 2 charges, otherwise the Blaster's", () => {
    expect([stats.gun, stats.melee, stats.damage, stats.accuracy, stats.charges, stats.chargeOptional]).toEqual([true, undefined, [1, 1], 0.5, 2, undefined]);
    const blaster = base.weapons.types.blaster!;
    expect([stats.expoStrength, stats.dirtyChance, stats.repairChance]).toEqual([blaster.expoStrength, blaster.dirtyChance, blaster.repairChance]);
    expect([ITEM_TYPES[GUN]!.dismantle, ITEM_TYPES[GUN]!.repairChance]).toEqual([ITEM_TYPES.blaster!.dismantle, ITEM_TYPES.blaster!.repairChance]);
    expect(stats.hitOutcomes.map((o) => [o.weight, !!o.critical, o.effects?.damageDelta ?? 0, o.effects?.injuries])).toEqual([
      [75, false, 0, [{ who: "target", injury: STUN, chance: 1 }]],
      [3, true, 1, [{ who: "target", injury: STUN, chance: 1 }]],
    ]);
    expect(stats.missOutcomes.map((o) => [o.weight, o.effects?.weaponEffect ?? null])).toEqual([
      [75, null],
      [2, "break"],
      [2, "drop"],
    ]);
  });

  it("a hit deals 1 damage, stuns the target and spends a charge", () => {
    const s = must(applyAction(ship(2, onHit(HIT)), "p0", shoot("p1")));
    expect([player(s, "p1").hp, stunned(s, "p1"), gun(s)!.charges]).toEqual([base.startHp - 1, true, 1]);
  });

  it("a critical deals 1 more and stuns too", () => {
    const s = must(applyAction(ship(2, onHit(CRIT)), "p0", shoot("p1")));
    expect([player(s, "p1").hp, stunned(s, "p1")]).toEqual([base.startHp - 2, true]);
  });

  it("a plain miss does nothing to anyone, but spends the charge", () => {
    const s = must(applyAction(ship(2, onMiss(NOTHING)), "p0", shoot("p1")));
    expect([player(s, "p1").hp, stunned(s, "p1"), gun(s)!.charges, gun(s)!.at, gun(s)!.broken]).toEqual([base.startHp, false, 1, { kind: "player", id: "p0" }, undefined]);
  });

  it("a fumble breaks the gun, or drops it on the floor", () => {
    expect(gun(must(applyAction(ship(2, onMiss(BREAK)), "p0", shoot("p1"))))!.broken).toBe(true);
    expect(gun(must(applyAction(ship(2, onMiss(DROP)), "p0", shoot("p1"))))!.at).toEqual({ kind: "room", id: "SICK_BAY" });
  });

  it("can't be fired without a charge, and regains one per cycle like every gun", () => {
    const empty = ship(0);
    expect(offered(empty, "p0")).not.toContainEqual(shoot("p1"));
    expect(gun(nextCycle(empty))!.charges).toBe(base.weapons.gunRechargePerCycle);
  });
});
