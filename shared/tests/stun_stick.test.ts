import { describe, expect, it } from "vitest";
import { ACTIONS } from "../src/actions.ts";
import { attackWithHeldWeapon, type AttackActionData } from "../src/actions/attack.ts";
import { STUN_STICK_OUTCOMES } from "../src/config/weaponOutcomes.ts";
import { addDisease } from "../src/diseases.ts";
import { INTRUDER, spawnHostile } from "../src/hostiles.ts";
import { ITEM_TYPES } from "../src/itemTypes.ts";
import { applyAction, createGame } from "../src/rules.ts";
import type { WeaponHitOutcome, WeaponMissOutcome, WeaponStats } from "../src/types/config.ts";
import type { Action, GameConfig, GameState, PlayerId } from "../src/types.ts";
import { costOf, makeSeats, must, nextCycle, noCharacterModifiers, offered, player, testConfig, withoutDrugs } from "./support.ts";

const base = noCharacterModifiers(testConfig());
const STICK = "stun_stick";
const STUN = "stunned_injury";
const stats = base.weapons.types[STICK]!;
const [HIT, CRIT_STUN, CRIT_INJURY] = STUN_STICK_OUTCOMES.hitOutcomes as [WeaponHitOutcome, WeaponHitOutcome, WeaponHitOutcome];
const missLog = (log: string) => STUN_STICK_OUTCOMES.missOutcomes.find((o) => o.log === log)!;

/** The config with the stick's stats changed (to force a hit or a miss, and one outcome). */
function tuned(change: Partial<WeaponStats>): GameConfig {
  return { ...base, weapons: { ...base.weapons, types: { ...base.weapons.types, [STICK]: { ...stats, ...change } } } };
}
const onHit = (outcome: WeaponHitOutcome) => tuned({ accuracy: 1, hitOutcomes: [outcome] });
const onMiss = (outcome: WeaponMissOutcome) => tuned({ accuracy: 0, missOutcomes: [outcome] });

/** p0 and p1 share the sick bay; p0 carries a stun stick ("w") holding `charges`. */
function ship(charges: number, config: GameConfig = base, seed = 3): GameState {
  const s = withoutDrugs(createGame(makeSeats(3), config, seed));
  for (const id of ["p0", "p1"]) player(s, id).room = "SICK_BAY";
  player(s, "p2").room = "REFECTORY";
  s.items.push({ id: "w", type: STICK, at: { kind: "player", id: "p0" }, charges });
  return s;
}

const swing = (target: PlayerId): Action => ({ type: "attack", weapon: "w", target });
const chargesOf = (s: GameState) => s.items.find((i) => i.id === "w")!.charges;
const stunned = (s: GameState, id: PlayerId) => player(s, id).statuses.includes(STUN);

describe("Stun Stick", () => {
  it("pins the owner's numbers", () => {
    expect([stats.injuryPool, stats.melee, stats.damage, stats.accuracy, stats.charges, stats.chargeOptional, stats.rechargePerCycle]).toEqual([
      "blunt", true, [1, 1], 0.6, 2, true, true,
    ]);
    expect([stats.expoStrength, stats.dirtyChance, ITEM_TYPES[STICK]!.dismantle, ITEM_TYPES[STICK]!.repairChance]).toEqual([
      1, 0.25, { metal: 1, plastic: 0, chance: 0.5 }, 0.25,
    ]);
    expect(stats.hitOutcomes.map((o) => [o.weight, o.effects?.damageDelta ?? 0])).toEqual([[75, 0], [10, 1], [5, 2]]);
    expect(stats.hitOutcomes.map((o) => o.effects!.injuries!.find((i) => i.injury === STUN)!.chance)).toEqual([0.5, 1, 1]);
    expect(stats.missOutcomes.map((o) => o.weight)).toEqual([75, 3, 3, 2, 3, 1]);
  });

  it("a hit deals 1 damage and spends a charge", () => {
    const s = must(applyAction(ship(2, onHit(HIT)), "p0", swing("p1")));
    expect(player(s, "p1").hp).toBe(base.startHp - 1);
    expect(chargesOf(s)).toBe(1);
  });

  it("a charged hit stuns about half the time", () => {
    let stuns = 0;
    for (let seed = 1; seed <= 200; seed++) if (stunned(must(applyAction(ship(2, onHit(HIT), seed), "p0", swing("p1"))), "p1")) stuns++;
    expect(stuns).toBeGreaterThan(70);
    expect(stuns).toBeLessThan(130);
  });

  it("a charged critical adds damage and always stuns, with no other injury", () => {
    const crit = must(applyAction(ship(2, onHit(CRIT_STUN)), "p0", swing("p1")));
    expect([player(crit, "p1").hp, stunned(crit, "p1")]).toEqual([base.startHp - 2, true]);

    const big = must(applyAction(ship(2, onHit(CRIT_INJURY)), "p0", swing("p1")));
    expect([player(big, "p1").hp, stunned(big, "p1")]).toEqual([base.startHp - 3, true]);
    expect(player(big, "p1").statuses.some((m) => base.diseases.bluntInjuries.includes(m))).toBe(false);
  });

  it("without a charge it can still be swung: same damage, never a stun", () => {
    const empty = ship(0, onHit(CRIT_INJURY));
    expect(offered(empty, "p0")).toContainEqual(swing("p1"));
    const s = must(applyAction(empty, "p0", swing("p1")));
    expect(stunned(s, "p1")).toBe(false);
    expect(player(s, "p1").statuses.some((m) => m.endsWith("_injury"))).toBe(false);
    expect(chargesOf(s)).toBe(0);
    expect(player(must(applyAction(ship(0, onHit(CRIT_STUN)), "p0", swing("p1"))), "p1").hp).toBe(base.startHp - 2);
  });

  it("a miss spends a charge too", () => {
    expect(chargesOf(must(applyAction(ship(2, onMiss(missLog("STUN_STICK_FAILED_HIT"))), "p0", swing("p1"))))).toBe(1);
  });

  it("a fumble breaks or drops it, and stuns the wielder only if it was charged", () => {
    const breakStun = onMiss(missLog("STUN_STICK_BREAK_WEAPON_SHOOTER_STUN"));
    const broke = must(applyAction(ship(1, breakStun), "p0", swing("p1")));
    expect([broke.items.find((i) => i.id === "w")!.broken, stunned(broke, "p0"), chargesOf(broke)]).toEqual([true, true, 0]);
    expect(stunned(must(applyAction(ship(0, breakStun), "p0", swing("p1"))), "p0")).toBe(false);

    const dropStun = onMiss(missLog("STUN_STICK_SHOOTER_DROP_WEAPON_SHOOTER_STUN"));
    const dropped = must(applyAction(ship(2, dropStun), "p0", swing("p1")));
    expect([dropped.items.find((i) => i.id === "w")!.at, stunned(dropped, "p0")]).toEqual([{ kind: "room", id: "SICK_BAY" }, true]);
    expect(stunned(must(applyAction(ship(0, dropStun), "p0", swing("p1"))), "p0")).toBe(false);

    const shoulder = must(applyAction(ship(0, onMiss(missLog("STUN_STICK_SHOOTER_BRUISED_SHOULDER"))), "p0", swing("p1")));
    expect(player(shoulder, "p0").statuses).toContain("bruised_shoulder_injury");
  });

  it("regains a charge each cycle change, up to 2, unless broken", () => {
    let s = ship(0);
    s = nextCycle(s);
    expect(chargesOf(s)).toBe(base.weapons.gunRechargePerCycle);
    for (let i = 0; i < 4; i++) s = nextCycle(s);
    expect(chargesOf(s)).toBe(stats.charges);

    let broken = ship(0);
    broken.items.find((i) => i.id === "w")!.broken = true;
    broken = nextCycle(broken);
    expect(chargesOf(broken)).toBe(0);
  });
});

describe("Stunned", () => {
  const NEXT_DOOR = base.rooms.SICK_BAY![0]!;
  const stun = (s: GameState, id: PlayerId) => {
    addDisease(s, player(s, id), STUN);
    return s;
  };

  it("blocks every aggressive action, offered or forced, and nothing else", () => {
    const s = stun(ship(2), "p0");
    const attacks = (st: GameState) => offered(st, "p0").filter((a) => a.type === "attack" || a.type === "punch");
    expect(attacks(ship(2)).length).toBeGreaterThan(0);
    expect(attacks(s)).toEqual([]);
    expect(ACTIONS.attack.check(s, player(s, "p0"), swing("p1") as AttackActionData)).toBe("stunned");
    expect(applyAction(s, "p0", swing("p1")).ok).toBe(false);
    expect(offered(s, "p0")).toContainEqual({ type: "move", to: NEXT_DOOR });

    const forced = JSON.parse(JSON.stringify(s)) as GameState;
    attackWithHeldWeapon(forced, player(forced, "p0"));
    expect(forced).toEqual(s);
  });

  it("makes each move cost 1 more MP", () => {
    const move = { type: "move", to: NEXT_DOOR } as const;
    const before = costOf(ship(2), "p0", move)!.mp;
    expect(costOf(stun(ship(2), "p0"), "p0", move)!.mp).toBe(before + 1);
  });

  it("wears off at the next cycle change", () => {
    expect(stunned(nextCycle(stun(ship(2), "p0")), "p0")).toBe(false);
  });

  describe("on a hostile", () => {
    function withIntruder(config: GameConfig) {
      const s = ship(2, config);
      const id = spawnHostile(s, INTRUDER, "SICK_BAY").id;
      return { s, id };
    }
    const intruder = (s: GameState, id: string) => s.hostiles.find((h) => h.id === id)!;
    const punches = (s: GameState) => s.log.filter((e) => e.key.startsWith("hostilePunch"));

    it("a stun cancels its counter-punch, unpaid", () => {
      const { s, id } = withIntruder(tuned({ accuracy: 1, dirtyChance: 0, hitOutcomes: [CRIT_STUN] }));
      const ap = intruder(s, id).ap;
      const next = must(applyAction(s, "p0", swing(id)));
      expect(punches(next)).toEqual([]);
      expect(next.log.at(-1)!.key).toBe("hostileStunned");
      expect([intruder(next, id).stunned, intruder(next, id).ap]).toEqual([undefined, ap]);
    });

    it("an uncharged hit doesn't stun it, so it punches back", () => {
      const { s, id } = withIntruder(onHit(CRIT_STUN));
      s.items.find((i) => i.id === "w")!.charges = 0;
      expect(punches(must(applyAction(s, "p0", swing(id)))).length).toBe(1);
    });

    it("each stun cancels one more of its actions", () => {
      const { s, id } = withIntruder(base);
      intruder(s, id).stunned = 2;
      let next = nextCycle(s);
      expect(intruder(next, id).stunned).toBe(1);
      next = nextCycle(next);
      expect(intruder(next, id).stunned).toBeUndefined();
      expect(next.log.filter((e) => e.key === "hostileStunned").length).toBe(2);
      expect(punches(nextCycle(next)).length).toBe(1);
    });
  });
});
