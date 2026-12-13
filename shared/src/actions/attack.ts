import { Action, IN_PRESELECTION, peopleHere, type ActionCost, type ActionTag, isString } from "./action.ts";
import { changeAP } from "../adjustStats.ts";
import { dragFromBed } from "../bed.ts";
import { breakItem } from "../breakage.ts";
import { damage } from "../death.ts";
import { damageHostile, hostileAttacked, hostileCombatDamage, hostileHere, hostilesHere, hostileWho, type HostileState } from "../hostiles.ts";
import { coldBloodAttacked, coldBloodHit } from "../modifiers/skills/cold_blood.ts";
import { isStunned, STUNNED } from "../modifiers/status/injury/stunned_injury.ts";
import { addDisease } from "../diseases.ts";
import { ITEM_TYPES } from "../itemTypes.ts";
import { dropWeapon, itemsIn, removeItem, removeItemIfPresent, isWorking } from "../items.ts";
import { logPublic } from "../log.ts";
import { combatDamage, weaponOutcomeWeight } from "../modifiers.ts";
import { roll, rollFloat, rollInt, rollShuffle, rollWeighted } from "../rng.ts";
import type { DeepReadonly, WeaponOutcomeEffects, WeaponStats } from "../types/config.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";

/** A weapon aimed at one person, or an area weapon (`WeaponStats.area`, the grenade), which has no target. */
export type AttackActionData = { type: "attack"; weapon: string; target: string } | { type: "attack"; weapon: string };

/**
 * Using a weapon (owner, 2026-10-22, from the English wiki). `weapons.cost.ap` (1), with a weapon you carry that has
 * a charge left if it uses charges. One roll against its accuracy; a hit removes HP rolled in its `damage` range
 * (`mushDamage` on a Mush). An area weapon (the grenade) has no target and hits every other living person in the room
 * with a roll each. A weapon with `selfDamage` (rocket launcher, grenade) also hurts the attacker on a hit. The rolled
 * outcome's effects go to whom they name: the target only (an instant kill, "2 random wounds"), the splash (every other
 * living person in the room, owner 2026-11-17, and its splash damage every hostile there too, owner 2026-12-12), or the
 * attacker. Hit or miss, it spends a charge, and a `consumed` weapon
 * is used up. Hits and misses are public room history.
 *
 * A hostile NPC in the room (hostiles.ts) can be aimed at too, and an area weapon hits the hostiles in the room as well.
 * A hostile takes the weapon's `damage` range (`mushDamage` only for a Mush vermin, owner 2026-12-08), has no armor, and dies to an instant kill; the
 * outcome's other effects on the target (injuries, AP loss) don't apply to it, while those on the attacker do, and so
 * does splash damage (on top of the hit, as for a targeted player); splash injuries skip it. Its hits and misses log with the hostile's kind instead of the outcome's own line. Hit or miss, once the
 * attack and all its effects are done, it may answer (`hostileAttacked`: the intruder punches back at a melee weapon).
 * A Stun Stick's stun does reach it: each one cancels its next action (`HostileState.stunned`), a counter-punch included.
 */
export class AttackAction extends Action<AttackActionData> {
  override tags: readonly ActionTag[] = ["aggressive"];

  /** A melee weapon (the knife) makes it a blow in person; a gun does not. */
  override tagsFor(state: Readonly<GameState>, action: AttackActionData): readonly ActionTag[] {
    return statsOf(state, action)?.melee ? [...this.tags, "melee"] : this.tags;
  }

  constructor() {
    super("attack", { weapon: isString });
  }

  /** `target` is optional: an area weapon has none. */
  override parse(raw: Readonly<Record<string, unknown>>): AttackActionData | null {
    const action = super.parse(raw);
    if (!action || raw.target === undefined) return action;
    return isString(raw.target) ? { ...action, target: raw.target } : null;
  }

  /** A Shoot point (`resources.shoot`, Shooter and Infantryman) makes a gun attack free, hit or miss, as a turret shot. */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>, target: AttackActionData): ActionCost {
    if (statsOf(state, target)?.gun && player.resources.shoot > 0) return { ap: 0, mp: 0, paidBy: "shoot" };
    return { ap: state.config.weapons.cost.ap, mp: 0 };
  }

  override getSuccessChance(state: Readonly<GameState>, player: Readonly<PlayerState>, target: AttackActionData): number {
    return statsOf(state, target)?.accuracy ?? 1;
  }

  override dirtChance(state: Readonly<GameState>, player: Readonly<PlayerState>, target: AttackActionData): number {
    return statsOf(state, target)?.dirtyChance ?? 0;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): AttackActionData[] {
    return usableWeapons(state, player).flatMap((weapon): AttackActionData[] =>
      state.config.weapons.types[weapon.type]!.area
        ? [{ type: "attack", weapon: weapon.id }]
        : [...peopleHere(state, player), ...hostilesHere(state, player)].map((o) => ({ type: "attack", weapon: weapon.id, target: o.id })),
    );
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: AttackActionData): string | null {
    if (state.preselection) return IN_PRESELECTION;
    const weapon = usableWeapons(state, player).find((i) => i.id === target.weapon);
    if (!weapon) return "no_weapon";
    const area = !!state.config.weapons.types[weapon.type]!.area;
    if (area !== !("target" in target)) return "cant_attack";
    if ("target" in target && !peopleHere(state, player).some((o) => o.id === target.target) && !hostileHere(state, player, target.target)) return "cant_see";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: AttackActionData): void {
    coldBloodAttacked(player);
    const { weapon, charged } = spend(state, target);
    const { type } = weapon;
    const stats = state.config.weapons.types[type]!;
    const weights = stats.hitOutcomes.map((o) =>
      weaponOutcomeWeight(o.weight, { state, player, weapon: stats, kind: "hit", critical: !!o.critical, fumble: false }),
    );
    const outcome = stats.hitOutcomes[rollWeighted(state, weights)]!;
    const effects = outcome.effects;
    const armored = armoredHit(!!outcome.critical);

    const splash = peopleHere(state, player);
    const splashHostiles = hostilesHere(state, player);
    let victim: PlayerState | undefined;
    const hostile = "target" in target ? hostileHere(state, player, target.target) : undefined;
    if (stats.area) {
      logPublic(state, player.room, outcome.log, { name: player.character, item: type });
      const range = adjustedDamageRange(stats.damage, effects);
      for (const v of splash) {
        const dealt = armored(state, v, roll(state, range));
        damage(state, v, dealt, "assassinated", player);
        coldBloodHit(v, dealt);
      }
      for (const h of splashHostiles) {
        const hit = roll(state, range);
        damageHostile(state, h, outcome.critical ? hit : hostileCombatDamage(state, h, hit), player);
      }
    } else if (hostile) {
      logPublic(state, player.room, "attackedHostile", { name: player.character, ...hostileWho(hostile), item: type });
      if (effects?.instantKill === "target") damageHostile(state, hostile, hostile.hp, player);
      else {
        // Its Plastenite Armor takes some off, but not off a critical hit, as for a player.
        // A Mush vermin takes the Natamy rifle's `mushDamage`, as a Mush does (owner, 2026-12-08).
        const range = hostile.mush && stats.mushDamage ? stats.mushDamage : stats.damage;
        const hit = roll(state, adjustedDamageRange(range, effects));
        damageHostile(state, hostile, outcome.critical ? hit : hostileCombatDamage(state, hostile, hit), player);
      }
    } else {
      victim = state.players.find((o) => o.id === (target as { target: string }).target)!; // checked, so it exists
      const params = { name: player.character, target: victim.character, item: type };
      if (effects?.instantKill === "target") {
        logPublic(state, player.room, outcome.log, params);
        damage(state, victim, victim.hp, "assassinated", player);
      } else {
        const baseRange = victim.role === "mush" && stats.mushDamage ? stats.mushDamage : stats.damage;
        const hit = roll(state, adjustedDamageRange(baseRange, effects));
        const dealt = armored(state, victim, hit);
        logPublic(state, player.room, hit > 0 && dealt === 0 ? "attackArmor" : outcome.log, params);
        damage(state, victim, dealt, "assassinated", player);
        coldBloodHit(victim, dealt);
      }
    }
    if (stats.selfDamage) damage(state, player, roll(state, stats.selfDamage), "assassinated");
    applyOutcomeEffects(state, { player }, weapon, charged, { target: victim, hostile, splash, splashHostiles }, effects);
    if (hostile && player.alive) hostileAttacked(state, hostile.id, player, !!stats.melee);
  }

  override fail(state: GameState, player: PlayerState, target: AttackActionData): void {
    const { weapon, charged } = spend(state, target);
    const { type } = weapon;
    const stats = state.config.weapons.types[type]!;
    const weights = stats.missOutcomes.map((o) =>
      weaponOutcomeWeight(o.weight, { state, player, weapon: stats, kind: "miss", critical: false, fumble: !!o.fumble }),
    );
    const outcome = stats.missOutcomes[rollWeighted(state, weights)]!;

    const splash = peopleHere(state, player);
    const splashHostiles = hostilesHere(state, player);
    const hostile = "target" in target ? hostileHere(state, player, target.target) : undefined;
    const victim = "target" in target && !hostile ? state.players.find((o) => o.id === target.target)! : undefined;
    if (hostile) {
      logPublic(state, player.room, "attackMissedHostile", { name: player.character, ...hostileWho(hostile), item: type });
      if (outcome.effects?.instantKill === "target") damageHostile(state, hostile, hostile.hp, player);
    } else if (victim) {
      logPublic(state, player.room, outcome.log, { name: player.character, target: victim.character, item: type });
      if (outcome.effects?.instantKill === "target") damage(state, victim, victim.hp, "assassinated", player);
    } else {
      logPublic(state, player.room, outcome.log, { name: player.character, item: type });
    }
    applyOutcomeEffects(state, { player }, weapon, charged, { target: victim, splash, splashHostiles }, outcome.effects);
    if (hostile && player.alive) hostileAttacked(state, hostile.id, player, !!stats.melee);
  }
}

/** Carried weapons that can be used now: with a charge left, if they need charges (not a `chargeOptional` one). */
function usableWeapons(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState[] {
  return itemsIn(state, { kind: "player", id: player.id }).filter((i) => {
    if (i.owner !== undefined && i.owner !== player.id) return false;
    const stats = state.config.weapons.types[i.type];
    return stats && isWorking(i) && (stats.charges === undefined || stats.chargeOptional || (i.charges ?? 0) > 0);
  });
}

function statsOf(state: Readonly<GameState>, target: AttackActionData): DeepReadonly<WeaponStats> | undefined {
  const weapon = state.items.find((i) => i.id === target.weapon);
  return weapon && state.config.weapons.types[weapon.type];
}

/**
 * Spends a use of the weapon: a charge if it has one (a `chargeOptional` weapon can swing at 0), or the whole weapon if
 * it is used up. Returns it, and whether it held a charge as it was used (`WeaponInjuryEffect.ifCharged`).
 */
export function spend(state: GameState, target: { weapon: string }): { weapon: ItemState; charged: boolean } {
  const weapon = state.items.find((i) => i.id === target.weapon)!;
  const stats = state.config.weapons.types[weapon.type]!;
  const charged = stats.charges !== undefined && (weapon.charges ?? 0) > 0;
  if (charged) weapon.charges = weapon.charges! - 1;
  if (stats.consumed) removeItem(state, weapon.id);
  return { weapon, charged };
}

/** A weapon hit's damage after the target's Plastenite Armor and Hard-boiled, which a critical hit goes through (owner, 2026-11-17, 2026-11-22). */
export function armoredHit(critical: boolean) {
  return (state: Readonly<GameState>, target: Readonly<PlayerState>, amount: number): number =>
    critical ? amount : combatDamage(state, target, amount, "hit");
}

/** Shifts a `[min, max]` damage range by an outcome's `damageDelta` and `maxDamageDelta`, clamped at 0. */
export function adjustedDamageRange(
  base: readonly [number, number],
  effects: DeepReadonly<WeaponOutcomeEffects> | undefined,
): [number, number] {
  const min = Math.max(0, base[0] + (effects?.damageDelta ?? 0));
  const max = Math.max(min, base[1] + (effects?.damageDelta ?? 0) + (effects?.maxDamageDelta ?? 0));
  return [min, max];
}

/** The pool a weapon's "random injury" draws from: its kind's (`WeaponStats.injuryPool`), else `combatInjuries`. */
export function weaponInjuryPool(state: Readonly<GameState>, weapon: Readonly<ItemState>): readonly string[] {
  const kind = state.config.weapons.types[weapon.type]?.injuryPool;
  const d = state.config.diseases;
  return kind ? d[`${kind}Injuries` as const] : d.combatInjuries;
}

/** Who used the weapon: a player, or a hostile NPC (the pirate, owner 2026-12-06). */
export type Attacker = { player: PlayerState } | { hostile: HostileState };

/**
 * Applies secondary combat outcome effects to the target, the splash or the attacker (backfire kill, splash damage, AP
 * loss, injuries, weapon drop/break/destroy, room item breakage). A hostile attacker (owner, 2026-12-06) takes every
 * effect aimed at the attacker but injuries, which it can't have: a backfire kills it, AP loss comes off its AP, and a
 * dropped weapon lands on its room's floor. Splash damage hits `splashHostiles` too (owner, 2026-12-12): the hostiles in
 * the room, the targeted one included, but never a hostile attacker itself; splash injuries skip them.
 */
export function applyOutcomeEffects(
  state: GameState,
  attacker: Attacker,
  weapon: ItemState,
  charged: boolean,
  hit: { target?: PlayerState; hostile?: HostileState; splash: readonly PlayerState[]; splashHostiles: readonly HostileState[] },
  effects: DeepReadonly<WeaponOutcomeEffects> | undefined,
): void {
  if (!effects) return;
  const player = "player" in attacker ? attacker.player : undefined;
  const self = "hostile" in attacker ? attacker.hostile : undefined;
  const room = player ? player.room : self!.room;
  const targets = hit.target ? [hit.target] : [];
  const group = (who: "target" | "attacker" | "splash"): readonly PlayerState[] =>
    who === "attacker" ? (player ? [player] : []) : who === "splash" ? hit.splash : targets;
  if (effects.instantKill === "attacker") {
    if (player) damage(state, player, player.hp, "assassinated");
    else damageHostile(state, self!, self!.hp);
  }
  if (effects.splashDamage && rollFloat(state) < (effects.splashDamage.chance ?? 1)) {
    for (const v of hit.splash) {
      damage(state, v, effects.splashDamage.amount, "assassinated", player);
      coldBloodHit(v, effects.splashDamage.amount);
    }
    for (const h of hit.splashHostiles) damageHostile(state, h, effects.splashDamage.amount, player);
  }
  if (effects.apLoss) {
    for (const p of group(effects.apLoss.who)) changeAP(state, p, -effects.apLoss.amount);
    if (self && effects.apLoss.who === "attacker") self.ap = Math.max(0, self.ap - effects.apLoss.amount);
  }
  if (effects.injuries) {
    const injuryPool = weaponInjuryPool(state, weapon);
    for (const inj of effects.injuries) {
      if (inj.ifCharged && !charged) continue;
      const count = inj.count ?? 1;
      // A stun aimed at a hostile cancels one of its next actions per stun (owner, 2026-12-05); its other injuries skip it.
      const stunnedHostile = inj.who === "target" && inj.injury === STUNNED && hit.hostile;
      if (stunnedHostile && state.hostiles.includes(stunnedHostile)) {
        for (let i = 0; i < count; i++) if (rollFloat(state) < inj.chance) stunnedHostile.stunned = (stunnedHostile.stunned ?? 0) + 1;
      }
      for (const recipient of group(inj.who)) {
        if (!recipient.alive) continue;
        for (let i = 0; i < count; i++) {
          if (rollFloat(state) < inj.chance) {
            const id = inj.injury === "random" ? injuryPool[rollInt(state, injuryPool.length)]! : inj.injury;
            addDisease(state, recipient, id);
          }
        }
      }
    }
  }
  if (effects.weaponEffect === "drop") {
    if (player) dropWeapon(state, player, weapon, { bypassCanDrop: true });
    else if (weapon.at.kind === "hostile") weapon.at = { kind: "room", id: room };
  }
  else if (effects.weaponEffect === "break") breakItem(state, weapon);
  else if (effects.weaponEffect === "destroy") removeItemIfPresent(state, weapon.id);
  if (effects.breakRandomItems && effects.breakRandomItems > 0) {
    const breakable = itemsIn(state, { kind: "room", id: room }).filter((i) => !i.broken && ITEM_TYPES[i.type]?.canBreak);
    for (const item of rollShuffle(state, breakable).slice(0, effects.breakRandomItems)) breakItem(state, item);
  }
}


/**
 * The attacker swings a weapon they carry at a random other living player in the room, with the attack action's own
 * roll, damage, charge and public lines, and no AP cost (Space Rabies). Does nothing without a usable weapon or anyone
 * to hit. An area weapon (the grenade) has no target and hits the whole room.
 */
export function attackWithHeldWeapon(state: GameState, attacker: PlayerState): void {
  if (isStunned(attacker)) return; // Owner, 2026-12-05: stunned, no forced attack either.
  const weapons = usableWeapons(state, attacker);
  const others = peopleHere(state, attacker);
  if (weapons.length === 0 || others.length === 0) return;
  const weapon = weapons[rollInt(state, weapons.length)]!;
  const data: AttackActionData = state.config.weapons.types[weapon.type]!.area
    ? { type: "attack", weapon: weapon.id }
    : { type: "attack", weapon: weapon.id, target: others[rollInt(state, others.length)]!.id };
  const action = new AttackAction();
  if (rollFloat(state) < action.getSuccessChance(state, attacker, data)) action.apply(state, attacker, data);
  else action.fail(state, attacker, data);
  if ("target" in data) {
    const victim = state.players.find((p) => p.id === data.target);
    if (victim) dragFromBed(state, victim);
  } else {
    for (const victim of others) dragFromBed(state, victim);
  }
}
