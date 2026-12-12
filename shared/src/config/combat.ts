import { BARE_HANDS_OUTCOMES, BLASTER_OUTCOMES, GRENADE_OUTCOMES, KNIFE_OUTCOMES, STUN_GUN_OUTCOMES, STUN_STICK_OUTCOMES, LIZARO_JUNGLE_OUTCOMES, MISSILE_LAUNCHER_OUTCOMES, NATAMY_RIFLE_OUTCOMES, OLD_FAITHFUL_OUTCOMES } from "./weaponOutcomes.ts";
import type { GameConfig } from "../types.ts";

/** Fighting between crew: punches, weapons, armor and the skills that change them. Part of `DEFAULT_CONFIG` (config.ts). */
export const COMBAT_CONFIG = {
  // Confirmed 2026-10-15: punch costs 1 AP, misses 40% of the time. Owner, 2026-10-24: damage is a uniform 1 to 2 (the wiki).
  // Confirmed 2026-10-16: the sturdy (Solid) skill adds 1 to punch damage.
  punch: { cost: { ap: 1 }, effect: { damage: [1, 2], sturdyBonusDamage: 1, wrestlerBonusDamage: 2 }, crit: { chance: 0.2, damage: [2, 3] }, successChance: 0.6, inactiveTargetSuccessChance: 0.9, dirtyChance: 0.25 },
  // Owner, 2026-11-15: Wrestler and Solid can throw a roommate into an adjacent room through an unbroken door (2 AP, 1 AP on an inactive target).
  throwOut: { cost: { ap: 2, inactiveAp: 1 } },
  // Owner, 2026-10-18: Ian's Pacifist makes aggressive actions in his room cost 2 more AP, his own included.
  pacifist: { aggressiveApSurcharge: 2 },
  // Owner, 2026-11-14 & 2026-11-24: Bodyguard's Protect costs 1 AP, adds 2 AP to aggressive actions targeting the VIP while both are together, and discounts Guard by 1 AP (free).
  bodyguard: { cost: { ap: 1 }, aggressiveApSurcharge: 2, guardApDiscount: 1 },
  // Owner, 2026-11-17: Diplomat's Ceasefire costs 1 AP, once per game, blocks aggressive actions in the room for 3 cycles.
  ceasefire: { cost: { ap: 1 }, durationCycles: 3 },
  // Owner, 2026-11-06: the Escape skill takes a quarter off (relative) the success chance of punches and melee weapon attacks aimed at its holder.
  // Owner, 2026-12-07: Space Rabies loses 1 HP a cycle (flat) and bites half the time, as a 75% melee attack: hit 90
  // (2 damage, 50% Space Rabies) / crit 2 (+2 damage, Space Rabies); miss 90 nothing / 2 the biter takes 1 damage.
  spaceRabies: {
    cycleDamage: 1,
    biteChance: 0.5,
    bite: { accuracy: 0.75, damage: 2, hitWeight: 90, hitRabiesChance: 0.5, critWeight: 2, critDamageBonus: 2, missWeight: 90, fumbleWeight: 2, fumbleSelfDamage: 1 },
  },
  escape: { meleeSuccessFactor: 0.75 },
  // Owner, 2026-11-22 (eMushpedia): Hard-boiled takes 1 off each non-critical punch or weapon hit (not expeditions), stacking with the armor.
  tough: { absorb: 1 },
  // Owner, 2026-11-22 (a difference from eMush): armor and Hard-boiled never take a combat hit below 1.
  combatDamageFloor: 1,
  // Owner, 2026-10-22, from the English wiki: 1 AP to use any weapon, carried. Repair and dismantle chances the wiki
  // gives as "??" are 12%. Blaster 2-3 as listed; the rocket's "?-8" is 1-8 and its self-damage 1-4 (Claude's guess,
  // accepted). The rocket is aimed at one roommate; its splash outcomes hit the room (owner, 2026-11-17). Charged weapons start full. Not built: crits, injuries, a dropped knife, breaking equipment, NERON's Core Peace.
  weapons: {
    cost: { ap: 1 },
    // Owner, 2026-12-04: every working gun regains 1 charge per cycle change, never above its max; broken guns don't.
    gunRechargePerCycle: 1,
    types: {
      knife: { injuryPool: "blade", melee: true, damage: [1, 5], accuracy: 0.6, expoStrength: 1, dirtyChance: 0.25, repairChance: 0.12, ...KNIFE_OUTCOMES },
      // Owner, 2026-12-05: a blunt club, 1 damage, 60%, 2 charges (+1 per cycle like guns) it can be swung without;
      // a charge, when it has one, is spent on every swing and makes the stun outcomes possible. Not spawned yet.
      stun_stick: { injuryPool: "blunt", melee: true, damage: [1, 1], accuracy: 0.6, expoStrength: 1, charges: 2, chargeOptional: true, rechargePerCycle: true, dirtyChance: 0.25, repairChance: 0.12, ...STUN_STICK_OUTCOMES },
      // Owner, 2026-12-06: a gun, 1 damage that stuns, 50%, 2 charges (+1 per cycle like every gun); otherwise the
      // Blaster's numbers, but no Centauri bonus (`expedition.centauri` counts blasters only). Not spawned yet.
      stun_gun: { injuryPool: "bullet", gun: true, damage: [1, 1], accuracy: 0.5, expoStrength: 1, charges: 2, dirtyChance: 0, repairChance: 0.12, ...STUN_GUN_OUTCOMES },
      blaster: { injuryPool: "bullet", gun: true, damage: [2, 3], accuracy: 0.5, expoStrength: 1, charges: 3, dirtyChance: 0, repairChance: 0.12, ...BLASTER_OUTCOMES },
      customized_blaster: { injuryPool: "bullet", gun: true, damage: [2, 3], accuracy: 0.5, expoStrength: 2, charges: 3, dirtyChance: 0, repairChance: 0.12, ...BLASTER_OUTCOMES },
      // Owner, 2026-12-07: the Rebel skill's blaster. The Blaster's numbers, only its owner fires it, +1 on expeditions, and
      // it counts for the Centauri bonus (expeditions.ts `fight`).
      rebel_blaster: { injuryPool: "bullet", gun: true, damage: [2, 3], accuracy: 0.5, expoStrength: 1, charges: 3, dirtyChance: 0, repairChance: 0.12, ...BLASTER_OUTCOMES },
      natamy_riffle: { injuryPool: "bullet", gun: true, damage: [2, 4], mushDamage: [6, 13], accuracy: 0.5, expoStrength: 1, charges: 3, dirtyChance: 0, repairChance: 0.12, ...NATAMY_RIFLE_OUTCOMES },
      // Lizaro Jungle.
      sniper_riffle: { injuryPool: "bullet", gun: true, damage: [3, 5], accuracy: 0.99, expoStrength: 1, charges: 1, dirtyChance: 0, repairChance: 0.12, ...LIZARO_JUNGLE_OUTCOMES },
      // Old Faithful.
      machine_gun: { injuryPool: "bullet", gun: true, damage: [2, 3], accuracy: 0.5, expoStrength: 2, charges: 12, dirtyChance: 0, repairChance: 0.12, ...OLD_FAITHFUL_OUTCOMES },
      missile_launcher: { injuryPool: "explosive", gun: true, damage: [1, 8], accuracy: 0.5, expoStrength: 3, charges: 1, selfDamage: [1, 4], dirtyChance: 0, repairChance: 0.12, ...MISSILE_LAUNCHER_OUTCOMES },
      grenade: { injuryPool: "explosive", damage: [0, 10], accuracy: 1, expoStrength: 3, area: true, selfDamage: [0, 3], consumed: true, dirtyChance: 0, repairChance: null, ...GRENADE_OUTCOMES },
      // Unarmed (not wired to an action yet).
      bare_hands: { melee: true, damage: [1, 2], accuracy: 0.6, expoStrength: 0, dirtyChance: 0, repairChance: null, ...BARE_HANDS_OUTCOMES },
    },
  },
} satisfies Partial<GameConfig>;
