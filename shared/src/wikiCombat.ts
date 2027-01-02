// What the wiki's Combat page shows (#953): a row per weapon, the numbers its sentences fill in, and the skills that change
// a fight, read from the config. The sentences are in `wiki.combat.*` (wiki/src/content/i18n/), so a change to the punch,
// attack, guard, protect, ceasefire or throw_out actions, punchRoll.ts, combatant.ts, charges.ts, `absorbHit` and
// `combatDamage` (modifiers.ts) or a listed skill must update them. Pure: no state, no RNG.

import { CHARACTERS, type CharacterId } from "./characters.ts";
import type { ItemTypeId } from "./itemIds.ts";
import { MAX_ROLLED_CHANCE } from "./modifiers.ts";
import type { MushSkillId, SkillId } from "./skills.ts";
import type { GameConfig } from "./types.ts";
import type { DeepReadonly, WeaponStats } from "./types/config.ts";

/** The page's id in the `mechanics` section. */
export const WIKI_COMBAT_PAGE = "combat";

/** How a weapon is used. `area`: no target, it hits everyone else in the room. */
export type WikiWeaponKind = "melee" | "gun" | "area";

export interface WikiWeaponRow {
  type: ItemTypeId;
  kind: WikiWeaponKind;
  damage: readonly [number, number];
  /** Against a Mush, when it differs. */
  mushDamage?: readonly [number, number];
  accuracy: number;
  /** Absent: it needs none. */
  charges?: number;
  /** It can be used with no charge left. */
  chargeOptional: boolean;
  /** Used up by one use. */
  consumed: boolean;
  /** Some of its outcomes also hurt the others in the room. An `area` weapon always does, so it isn't marked. */
  hurtsBystanders: boolean;
}

function weaponKind(type: string, weapon: DeepReadonly<WeaponStats>): WikiWeaponKind {
  if (weapon.area) return "area";
  if (weapon.melee) return "melee";
  if (weapon.gun) return "gun";
  throw new Error(`The wiki's Combat page has no word for how ${type} is used`);
}

function hurtsBystanders(weapon: DeepReadonly<WeaponStats>): boolean {
  const effects = [...weapon.hitOutcomes, ...weapon.missOutcomes].map((outcome) => outcome.effects);
  return effects.some((effect) => effect?.splashDamage || effect?.injuries?.some((injury) => injury.who === "splash"));
}

/** Every weapon in the game, in the config's order. */
export function wikiWeaponRows(config: Readonly<GameConfig>): WikiWeaponRow[] {
  const weapons = Object.entries(config.weapons.types) as [ItemTypeId, DeepReadonly<WeaponStats>][];
  return weapons.map(([type, weapon]) => {
    const kind = weaponKind(type, weapon);
    return {
      type,
      kind,
      damage: weapon.damage,
      ...(weapon.mushDamage && { mushDamage: weapon.mushDamage }),
      accuracy: weapon.accuracy,
      ...(weapon.charges !== undefined && { charges: weapon.charges }),
      chargeOptional: weapon.chargeOptional === true,
      consumed: weapon.consumed === true,
      hurtsBystanders: kind !== "area" && hurtsBystanders(weapon),
    };
  });
}

/** The skills that change a fight aboard the ship, each worded in `wiki.combat.skill.*`. */
export const WIKI_FIGHT_SKILLS = [
  "sturdy",
  "wrestler",
  "gunman",
  "infantryman",
  "rebel",
  "cold_blood",
  "expert",
  "unconcerned",
  "persistent",
  "escape",
  "bodyguard",
  "diplomacy",
  "tough",
  "ninja",
] as const satisfies readonly (SkillId | MushSkillId)[];

/** Skills that look like they change a fight (wikiCombat.test.ts finds them in the source), and why the page leaves them out. */
export const WIKI_FIGHT_SKILLS_LEFT_OUT: Readonly<Partial<Record<SkillId | MushSkillId, string>>> = {
  astrophysician: "Only makes scanning planets cheaper.",
  computer: "Only helps hacking.",
  engineer: "Only helps repairs and the like.",
  first_aid: "Only helps surgery.",
  medic: "Only helps surgery.",
  observant: "Only makes searching cheaper.",
  paranoid: "Only about cameras.",
  gunner: "Turrets only: space combat has its own pages.",
  pilot: "Patrol ships only: space combat has its own pages.",
  sapper: "Only helps sabotage.",
  torturer: "Interrogate is an interrogation, not a fight (SawJester, 2027-01-02).",
  bacterial_contact: "A covert action on a player, not a fight.",
  disheartening_contact: "A covert action on a player, not a fight.",
  nightmare: "A covert action on a player, not a fight.",
  transfert: "A covert action on a player, not a fight.",
  infectious_agent: "Disabled, and only about spikes.",
};

/** The characters with the Pacifist trait. */
export function wikiPacifists(config: Readonly<GameConfig>): CharacterId[] {
  const modifiers = config.characterModifiers as Readonly<Partial<Record<string, readonly string[]>>>;
  return CHARACTERS.map((character) => character.id).filter((id) => modifiers[id]?.includes("pacifist"));
}

/** Every number the page's sentences fill in. Chances and factors are raw: the wiki formats them. */
export function wikiCombatNumbers(config: Readonly<GameConfig>) {
  const { punch, bodyguard, throwOut, coldBlood } = config;
  return {
    ranges: {
      punchDamage: punch.effect.damage,
      punchCritDamage: punch.crit.damage,
    },
    prices: {
      punchPrice: punch.cost.ap,
      attackPrice: config.weapons.cost.ap,
      guardPrice: config.guard.cost.ap,
      protectPrice: bodyguard.cost.ap,
      ceasefirePrice: config.ceasefire.cost.ap,
      throwPrice: throwOut.cost.ap,
      throwInactivePrice: throwOut.cost.inactiveAp,
      guardDiscount: bodyguard.guardApDiscount,
      protectSurcharge: bodyguard.aggressiveApSurcharge,
      pacifistSurcharge: config.pacifist.aggressiveApSurcharge,
      coldBloodAp: coldBlood.ap,
    },
    chances: {
      punchChance: punch.successChance,
      punchInactiveChance: punch.inactiveTargetSuccessChance,
      punchCritChance: punch.crit.chance,
      punchNoseChance: punch.nose.chance,
      noseChance: punch.nose.injuryChance,
      most: MAX_ROLLED_CHANCE,
    },
    factors: {
      failureFactor: config.failureMultiplier,
      lensFactor: config.nccLens.crewAccuracyFactor,
      helmetFactor: config.sniperHelmet.crewAccuracyFactor,
      escapeFactor: config.escape.meleeSuccessFactor,
      coldBloodFactor: coldBlood.successFactor,
      expertFactor: config.expert.factor,
      independentFactor: config.independent.successFactor,
    },
    amounts: {
      recharge: config.weapons.gunRechargePerCycle,
      armorAbsorb: config.plasteniteArmor.absorb,
      toughAbsorb: config.tough.absorb,
      floor: config.combatDamageFloor,
      sturdyDamage: punch.effect.sturdyBonusDamage,
      wrestlerDamage: punch.effect.wrestlerBonusDamage,
      shooterPoints: config.gunman.pointsPerDay,
      infantryPoints: config.infantryman.pointsPerDay,
      ceasefireCycles: config.ceasefire.durationCycles,
    },
  };
}
