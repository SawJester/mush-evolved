// Skill stats for better odds (#763, part of #562 / #685).
// Each stat counts only a roll whose outcome would have gone the other way without that one skill alone,
// with zero extra RNG draws.

import { describe, expect, it } from "vitest";
import { interfaceId, PATROL_SHIPS } from "../src/patrol.ts";
import { nextFloat } from "../src/rng.ts";
import { applyAction, createGame } from "../src/rules.ts";
import { swapMinds } from "../src/mind.ts";
import type { GameState, PlayerId, RoomId } from "../src/types.ts";
import { makeSeats, must, mustApply, noCharacterModifiers, player, testConfig, withoutDrugs } from "./support.ts";

/** p0 Mush, p1–p3 human, clean slate without character modifiers. */
function ship(overrides: Parameters<typeof testConfig>[0] = {}): GameState {
  return withoutDrugs(createGame(makeSeats(4), noCharacterModifiers(testConfig(overrides)), 1, { p0: "mush" }));
}

function findEquip(s: GameState, type: string): { room: RoomId; id: string } {
  for (const [room, list] of Object.entries(s.equipment)) {
    const eq = list.find((e) => e.type === type);
    if (eq) return { room: room as RoomId, id: eq.id };
  }
  throw new Error(`No equipment of type ${type}`);
}

const give = (s: GameState, id: PlayerId, type: string, extra: { charges?: number; owner?: string } = {}): string => {
  const itemId = `item-test-${s.items.length}`;
  s.items.push({ id: itemId, type, at: { kind: "player", id }, ...extra });
  return itemId;
};

/** Finds an `rng` seed whose first `nextFloat` lands in `[lo, hi)`. */
function seedIn(lo: number, hi: number): number {
  for (let rng = 1; rng < 50_000; rng++) {
    const [f] = nextFloat(rng);
    if (f >= lo && f < hi) return rng;
  }
  throw new Error(`No seed found in [${lo}, ${hi})`);
}

describe("Determined (persistent)", () => {
  it("counts a success only when the streak's higher multiplier tipped the roll", () => {
    // Base punch 0.4, default failureMultiplier 1.25 -> 0.50 at streak 1; persistent 1.5 -> 0.60 at streak 1.
    const punchAt = (rng: number, streak: number, skills: string[]) => {
      const s = ship({
        failureMultiplier: 1.25,
        persistent: { failureMultiplier: 1.5 },
        punch: { successChance: 0.4, dirtyChance: 0 },
      });
      player(s, "p2").room = player(s, "p1").room;
      player(s, "p1").skills.push(...skills);
      if (streak > 0) s.failureStreaks.p1 = { punch: streak };
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "punch", target: "p2" }));
    };

    // Streak 0: persistent changes nothing.
    const s0 = punchAt(seedIn(0.0, 0.39), 0, ["persistent"]);
    expect(player(s0, "p1").stats.skill_persistent_successes_gained).toBeUndefined();

    // Streak 1, roll in [0.50, 0.60): tipped by persistent.
    const tipped = punchAt(seedIn(0.51, 0.59), 1, ["persistent"]);
    expect(player(tipped, "p1").stats.punches_landed).toBe(1);
    expect(player(tipped, "p1").stats.skill_persistent_successes_gained).toBe(1);
    expect("skill_persistent_successes_gained" in tipped.shipStats).toBe(false);

    // Streak 1, roll in [0, 0.50): would have succeeded without persistent.
    const anyway = punchAt(seedIn(0.1, 0.49), 1, ["persistent"]);
    expect(player(anyway, "p1").stats.punches_landed).toBe(1);
    expect(player(anyway, "p1").stats.skill_persistent_successes_gained).toBeUndefined();

    // Streak 1, roll >= 0.60: failed.
    const failed = punchAt(seedIn(0.61, 0.99), 1, ["persistent"]);
    expect(player(failed, "p1").stats.actions_failed).toBe(1);
    expect(player(failed, "p1").stats.skill_persistent_successes_gained).toBeUndefined();
  });
});

describe("Expert (expert)", () => {
  it("counts successes tipped by Expert's better odds, not successes that would have happened anyway", () => {
    // Base punch 0.5, expert x1.2 -> 0.6.
    const punchAt = (rng: number) => {
      const s = ship({ expert: { factor: 1.2 }, punch: { successChance: 0.5, dirtyChance: 0 } });
      player(s, "p2").room = player(s, "p1").room;
      player(s, "p1").skills.push("expert");
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "punch", target: "p2" }));
    };

    const tipped = punchAt(seedIn(0.51, 0.59));
    expect(player(tipped, "p1").stats.skill_expert_successes_gained).toBe(1);

    const anyway = punchAt(seedIn(0.0, 0.49));
    expect(player(anyway, "p1").stats.skill_expert_successes_gained).toBeUndefined();

    const missed = punchAt(seedIn(0.61, 0.99));
    expect(player(missed, "p1").stats.skill_expert_successes_gained).toBeUndefined();
  });

  it("counts dirt caused by Expert's higher dirt odds, excluding already dirty, apron and Stickler", () => {
    // Punch with successChance 1 (no success roll), dirtyChance 0.5 -> 0.6 with expert.
    const punchDirt = (rng: number, setup?: (s: GameState) => void) => {
      const s = ship({ expert: { factor: 1.2 }, punch: { successChance: 1, dirtyChance: 0.5 } });
      player(s, "p2").room = player(s, "p1").room;
      player(s, "p1").skills.push("expert");
      setup?.(s);
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "punch", target: "p2" }));
    };

    // Note: punch damage rolls before dirtChance! Find seeds where the dirt roll lands in [0.5, 0.6) vs [0, 0.5).
    // Even simpler: use an action with 100% success, 0 extra RNG draws before dirtChance, e.g. water or cook?
    // Wait: punch with damage [1, 1] and crit.chance 0 still draws for damage roll and crit roll.
    // Instead, check by comparing with and without expert on the same seed!
    let tippedCount = 0;
    let anywayCount = 0;
    let tippedSeed = 0;
    for (let rng = 1; rng < 500 && (!tippedCount || !anywayCount); rng++) {
      const withExp = punchDirt(rng);
      const withoutExp = ship({ expert: { factor: 1.2 }, punch: { successChance: 1, dirtyChance: 0.5 } });
      player(withoutExp, "p2").room = player(withoutExp, "p1").room;
      withoutExp.rng = rng;
      const plain = must(applyAction(withoutExp, "p1", { type: "punch", target: "p2" }));

      const dirtyWith = player(withExp, "p1").statuses.includes("dirty");
      const dirtyWithout = player(plain, "p1").statuses.includes("dirty");
      if (dirtyWith && !dirtyWithout) {
        expect(player(withExp, "p1").stats.skill_expert_times_soiled).toBe(1);
        tippedCount++;
        tippedSeed = rng;
      } else {
        expect(player(withExp, "p1").stats.skill_expert_times_soiled).toBeUndefined();
        if (dirtyWith && dirtyWithout) anywayCount++;
      }
    }
    expect(tippedCount).toBeGreaterThan(0);
    expect(anywayCount).toBeGreaterThan(0);

    // On the tipped seed: already dirty, wearing an apron, or holding Stickler -> does NOT count.
    const alreadyDirty = punchDirt(tippedSeed, (s) => player(s, "p1").statuses.push("dirty"));
    expect(player(alreadyDirty, "p1").stats.skill_expert_times_soiled).toBeUndefined();

    const withApron = punchDirt(tippedSeed, (s) => {
      give(s, "p1", "apron");
    });
    expect(player(withApron, "p1").stats.skill_expert_times_soiled).toBeUndefined();

    const withStickler = punchDirt(tippedSeed, (s) => player(s, "p1").skills.push("stickler"));
    expect(player(withStickler, "p1").stats.skill_expert_times_soiled).toBeUndefined();
  });

  it("counts injuries caused by Expert's higher injury odds, excluding protection gloves", () => {
    // Shower has 100% success, 0 dirt, configurable injuryChance, and no RNG draws in apply.
    const showerAt = (rng: number, setup?: (s: GameState) => void) => {
      const s = ship({ expert: { factor: 1.2 }, shower: { injuryChance: 0.5 } });
      const shower = findEquip(s, "SHOWER");
      player(s, "p1").room = shower.room;
      player(s, "p1").skills.push("expert");
      setup?.(s);
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "shower", equipment: shower.id }));
    };

    const tippedSeed = seedIn(0.51, 0.59);
    const tipped = showerAt(tippedSeed);
    expect(player(tipped, "p1").hp).toBe(tipped.config.startHp - 2);
    expect(player(tipped, "p1").stats.skill_expert_injuries_caused).toBe(1);

    // Would have injured anyway (roll < 0.5): does NOT count.
    const anyway = showerAt(seedIn(0.0, 0.49));
    expect(player(anyway, "p1").hp).toBe(anyway.config.startHp - 2);
    expect(player(anyway, "p1").stats.skill_expert_injuries_caused).toBeUndefined();

    // Protection gloves block the injury: does NOT count.
    const gloved = showerAt(tippedSeed, (s) => {
      give(s, "p1", "protection_gloves");
    });
    expect(player(gloved, "p1").hp).toBe(gloved.config.startHp);
    expect(player(gloved, "p1").stats.skill_expert_injuries_caused).toBeUndefined();
  });
});

describe("Independent (unconcerned)", () => {
  it("counts successes tipped by Independent stacks, and evaluates stacked skills independently", () => {
    // Base punch 0.5; Independent (1 stack, x1.2) -> 0.6; with Expert (x1.2) too -> 0.72.
    const punchAt = (rng: number, skills: string[], stacks: number) => {
      const s = ship({
        expert: { factor: 1.2 },
        independent: { successFactor: 1.2 },
        punch: { successChance: 0.5, dirtyChance: 0 },
      });
      player(s, "p2").room = player(s, "p1").room;
      player(s, "p1").skills.push(...skills);
      if (stacks > 0) player(s, "p1").independentStacks = stacks;
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "punch", target: "p2" }));
    };

    // No stacks: never counts.
    const noStacks = punchAt(seedIn(0.0, 0.49), ["unconcerned"], 0);
    expect(player(noStacks, "p1").stats.skill_unconcerned_successes_gained).toBeUndefined();

    // 1 stack, roll in [0.5, 0.6): counts Independent and clears stacks.
    const solo = punchAt(seedIn(0.51, 0.59), ["unconcerned"], 1);
    expect(player(solo, "p1").stats.skill_unconcerned_successes_gained).toBe(1);
    expect(player(solo, "p1").independentStacks).toBeUndefined();

    // 1 stack, roll < 0.5: would have succeeded anyway.
    const anyway = punchAt(seedIn(0.0, 0.49), ["unconcerned"], 1);
    expect(player(anyway, "p1").stats.skill_unconcerned_successes_gained).toBeUndefined();

    // Stacked Independent + Expert: combined 0.72, removing either alone -> 0.60.
    // Roll in [0.60, 0.72) counts BOTH.
    const both = punchAt(seedIn(0.61, 0.71), ["unconcerned", "expert"], 1);
    expect(player(both, "p1").stats.skill_unconcerned_successes_gained).toBe(1);
    expect(player(both, "p1").stats.skill_expert_successes_gained).toBe(1);

    // Roll in [0.50, 0.60): removing either alone STILL succeeds at 0.60 -> NEITHER counts.
    const neither = punchAt(seedIn(0.51, 0.59), ["unconcerned", "expert"], 1);
    expect(player(neither, "p1").stats.skill_unconcerned_successes_gained).toBeUndefined();
    expect(player(neither, "p1").stats.skill_expert_successes_gained).toBeUndefined();
  });
});

describe("Gunner and Infantryman turret odds", () => {
  const shootAt = (rng: number, baseChance: number, skills: string[]) => {
    const s = ship({ turrets: { chance: baseChance, damage: [1, 1] }, gunner: { accuracyFactor: 2 }, infantryman: { accuracyFactor: 2 } });
    const turret = findEquip(s, "TURRET_COMMAND");
    player(s, "p1").room = turret.room;
    player(s, "p1").skills.push(...skills);
    s.hunters.list.push({ id: "h1", type: "hunter", hp: 10, target: { kind: "ship" } });
    s.rng = rng;
    return must(applyAction(s, "p1", { type: "turret_attack", equipment: turret.id, hunter: "h1" }));
  };

  it("counts Gunner and Infantryman alone only in the gap", () => {
    // Base 0.3 -> 0.6 with one skill.
    expect(player(shootAt(seedIn(0.31, 0.59), 0.3, ["gunner"]), "p1").stats.skill_gunner_turret_hits_gained).toBe(1);
    expect(player(shootAt(seedIn(0.0, 0.29), 0.3, ["gunner"]), "p1").stats.skill_gunner_turret_hits_gained).toBeUndefined();

    expect(player(shootAt(seedIn(0.31, 0.59), 0.3, ["infantryman"]), "p1").stats.skill_infantryman_turret_hits_gained).toBe(1);
    expect(player(shootAt(seedIn(0.0, 0.29), 0.3, ["infantryman"]), "p1").stats.skill_infantryman_turret_hits_gained).toBeUndefined();
  });

  it("handles stacked Gunner + Infantryman: each counts only if removing it alone flips the hit", () => {
    // Base 0.25 -> single skill 0.50, both 0.99 (capped).
    const bothHit = shootAt(seedIn(0.51, 0.98), 0.25, ["gunner", "infantryman"]);
    expect(player(bothHit, "p1").stats.skill_gunner_turret_hits_gained).toBe(1);
    expect(player(bothHit, "p1").stats.skill_infantryman_turret_hits_gained).toBe(1);

    // Roll in [0.25, 0.50): removing Gunner alone still gives 0.50 (hit); removing Infantryman alone still gives 0.50 (hit).
    const redundant = shootAt(seedIn(0.26, 0.49), 0.25, ["gunner", "infantryman"]);
    expect(player(redundant, "p1").stats.turret_hits).toBe(1);
    expect(player(redundant, "p1").stats.skill_gunner_turret_hits_gained).toBeUndefined();
    expect(player(redundant, "p1").stats.skill_infantryman_turret_hits_gained).toBeUndefined();

    // Base 0.60 -> single skill already hits 0.99 cap, so neither removing alone changes anything.
    const capped = shootAt(seedIn(0.61, 0.98), 0.6, ["gunner", "infantryman"]);
    expect(player(capped, "p1").stats.turret_hits).toBe(1);
    expect(player(capped, "p1").stats.skill_gunner_turret_hits_gained).toBeUndefined();
    expect(player(capped, "p1").stats.skill_infantryman_turret_hits_gained).toBeUndefined();
  });
});

describe("IT Expert (computer), Medic (medic) and Technician (engineer)", () => {
  it("counts IT Expert hacks tipped by better odds", () => {
    // Base hack 0.4, computerFactor 2 -> 0.8.
    const hackAt = (rng: number) => {
      const s = ship({ hack: { successChance: 0.4, computerFactor: 2 } });
      const comms = findEquip(s, "COM_CENTER");
      player(s, "p1").room = comms.room;
      player(s, "p1").skills.push("computer");
      s.titles.commsOfficer = "p2";
      give(s, "p1", "hacker_kit");
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "hack", equipment: comms.id }));
    };

    expect(player(hackAt(seedIn(0.41, 0.79)), "p1").stats.skill_computer_hacks_gained).toBe(1);
    expect(player(hackAt(seedIn(0.0, 0.39)), "p1").stats.skill_computer_hacks_gained).toBeUndefined();
  });

  it("counts Medic surgeries tipped by better odds", () => {
    // Base surgery 0.4, medicFactor 2 -> 0.8.
    const surgeryAt = (rng: number) => {
      const s = ship({ surgery: { chance: 0.4, medicFactor: 2 } });
      const pod = findEquip(s, "SURGERY_POD");
      player(s, "p1").room = pod.room;
      player(s, "p2").room = pod.room;
      player(s, "p1").skills.push("medic");
      player(s, "p2").modifiers.push("bruised_shoulder_injury");
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "surgery", target: "p2" }));
    };

    expect(player(surgeryAt(seedIn(0.41, 0.79)), "p1").stats.skill_medic_surgeries_gained).toBe(1);
    expect(player(surgeryAt(seedIn(0.0, 0.39)), "p1").stats.skill_medic_surgeries_gained).toBeUndefined();
  });

  it("counts Technician repairs and renovations tipped by better odds", () => {
    // Repair: base 0.4, engineerFactor 2 -> 0.8.
    const repairAt = (rng: number) => {
      const s = ship({ repair: { chance: { OXYGEN_TANK: 0.4 }, engineerFactor: 2, dirtyChance: 0, injuryChance: 0 } });
      const tank = findEquip(s, "OXYGEN_TANK");
      s.equipment[tank.room]!.find((e) => e.id === tank.id)!.broken = true;
      player(s, "p1").room = tank.room;
      player(s, "p1").skills.push("engineer");
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "repair", equipment: tank.id }));
    };

    expect(player(repairAt(seedIn(0.41, 0.79)), "p1").stats.skill_engineer_repairs_gained).toBe(1);
    expect(player(repairAt(seedIn(0.0, 0.39)), "p1").stats.skill_engineer_repairs_gained).toBeUndefined();

    // Renovate: base 0.4, engineerFactor 2 -> 0.8.
    const renovateAt = (rng: number) => {
      const s = ship({ patrol: { renovate: { chance: 0.4, engineerFactor: 2, dirtyChance: 0, injuryChance: 0 } } });
      const ps = PATROL_SHIPS[0]!;
      s.patrolShips[ps.id]!.armor = 1;
      player(s, "p1").room = ps.bay;
      player(s, "p1").skills.push("engineer");
      give(s, "p1", "metal_scraps");
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "renovate", equipment: interfaceId(ps) }));
    };

    expect(player(renovateAt(seedIn(0.41, 0.79)), "p1").stats.skill_engineer_repairs_gained).toBe(1);
    expect(player(renovateAt(seedIn(0.0, 0.39)), "p1").stats.skill_engineer_repairs_gained).toBeUndefined();
  });
});

describe("Shooter (gunman) critical hits", () => {
  it("counts firearm critical hits gained from Shooter's outcome weights, not crits that would happen anyway or melee crits", () => {
    const attackAt = (rng: number, weaponType: string, skills: string[]) => {
      const s = ship();
      // Make the weapon always hit (accuracy 1) so the first rollFloat in apply is the hit outcome weight roll.
      s.config = {
        ...s.config,
        weapons: {
          ...s.config.weapons,
          types: {
            ...s.config.weapons.types,
            [weaponType]: { ...s.config.weapons.types[weaponType]!, accuracy: 1, dirtyChance: 0 },
          },
        },
      };
      player(s, "p2").room = player(s, "p1").room;
      player(s, "p1").skills.push(...skills);
      const weapon = give(s, "p1", weaponType, { charges: 3 });
      s.rng = rng;
      return must(applyAction(s, "p1", { type: "attack", weapon, target: "p2" }));
    };

    // Blaster (`gun: true`): compare with and without `gunman` across seeds.
    let gainedCrit = false;
    let anywayCrit = false;
    let normalHit = false;
    for (let rng = 1; rng < 500 && !(gainedCrit && anywayCrit && normalHit); rng++) {
      const withSkill = attackAt(rng, "blaster", ["gunman"]);
      const plain = attackAt(rng, "blaster", []);
      const critWith = player(withSkill, "p1").stats.critical_successes === 1;
      const critPlain = player(plain, "p1").stats.critical_successes === 1;
      if (critWith && !critPlain) {
        expect(player(withSkill, "p1").stats.skill_gunman_critical_hits_gained, `rng ${rng}`).toBe(1);
        gainedCrit = true;
      } else {
        expect(player(withSkill, "p1").stats.skill_gunman_critical_hits_gained, `rng ${rng}`).toBeUndefined();
        if (critWith && critPlain) anywayCrit = true;
        else if (!critWith) normalHit = true;
      }
    }
    expect(gainedCrit).toBe(true);
    expect(anywayCrit).toBe(true);
    expect(normalHit).toBe(true);

    // Knife (`gun: false`): Shooter does not boost melee crit weights, so even on a crit it never counts.
    let meleeCrit = false;
    for (let rng = 1; rng < 500 && !meleeCrit; rng++) {
      const withSkill = attackAt(rng, "knife", ["gunman"]);
      if (player(withSkill, "p1").stats.critical_successes === 1) {
        expect(player(withSkill, "p1").stats.skill_gunman_critical_hits_gained).toBeUndefined();
        meleeCrit = true;
      }
    }
    expect(meleeCrit).toBe(true);
  });
});

describe("RNG invariance and mind tracking", () => {
  it("draws no extra random numbers when recording odds stats", () => {
    // Compare state.rng after a tipped turret hit (draws 1 for chance + 1 for damage) against two nextFloat steps.
    const s = ship({ turrets: { chance: 0.3, damage: [1, 1] }, gunner: { accuracyFactor: 2 } });
    const turret = findEquip(s, "TURRET_COMMAND");
    player(s, "p1").room = turret.room;
    player(s, "p1").skills.push("gunner");
    s.hunters.list.push({ id: "h1", type: "hunter", hp: 10, target: { kind: "ship" } });
    const seed = seedIn(0.31, 0.59);
    s.rng = seed;
    const after = mustApply(s, "p1", { type: "turret_attack", equipment: turret.id, hunter: "h1" });
    expect(player(after, "p1").stats.skill_gunner_turret_hits_gained).toBe(1);

    const [, rngAfterChance] = nextFloat(seed);
    const [, rngAfterDamage] = nextFloat(rngAfterChance);
    expect(after.rng).toBe(rngAfterDamage);
  });

  it("follows the mind on Transfer and stays out of shipStats", () => {
    const s = ship({ expert: { factor: 1.2 }, punch: { successChance: 0.5, dirtyChance: 0 } });
    player(s, "p2").room = player(s, "p1").room;
    player(s, "p1").skills.push("expert");
    s.rng = seedIn(0.51, 0.59);
    const after = mustApply(s, "p1", { type: "punch", target: "p2" });
    expect(player(after, "p1").stats.skill_expert_successes_gained).toBe(1);
    expect("skill_expert_successes_gained" in after.shipStats).toBe(false);

    swapMinds(after, player(after, "p1"), player(after, "p0"));
    expect(player(after, "p0").stats.skill_expert_successes_gained).toBe(1);
    expect(player(after, "p1").stats.skill_expert_successes_gained).toBeUndefined();
  });
});
