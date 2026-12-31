// Attack, a hostile NPC's action (owner, 2026-12-06): using a weapon it holds, as a player's Attack (actions/attack.ts)
// with the hostile as the attacker. `weapons.cost.ap`, one roll against the weapon's accuracy, the weapon's own hit and
// miss outcome tables (their raw weights: a hostile has no Shooter), and a charge spent hit or miss; a weapon that uses
// charges needs one left (a Stun Stick isn't swung empty). A targeted weapon hits one living player in its room; an
// area weapon (the grenade) hits every living player there and every other hostile. Armor, Hard-boiled and Cold
// Blooded work as against a player's attack. Effects on the attacker apply to the hostile except injuries: a weapon's
// self-damage and a backfire kill hurt it, AP loss comes off its AP, a dropped weapon lands on the floor. Tagged
// aggressive (and melee for a melee weapon), so a Ceasefire, Pacifist, Bodyguard and Elusive weigh on it. Its lines are
// public room history. Only the pirate (../pirate.ts) has it so far.

import { HostileAction } from "./action.ts";
import type { ActionTag } from "../../actions/action.ts";
import { adjustedDamageRange, applyOutcomeEffects, spend } from "../../actions/attack.ts";
import { wasAttacked } from "../../preoccupation.ts";
import { asHostile, asPlayer, combatantArmor, hurt, type Combatant } from "../../combatant.ts";
import { damage } from "../../death.ts";
import { damageHostile } from "../../hostiles.ts";
import { isWorking, namedItemParams } from "../../items.ts";
import { logPublic } from "../../log.ts";
import { coldBloodHit } from "../../modifiers/skills/cold_blood.ts";
import { absorbHit } from "../../modifiers.ts";
import { roll, rollWeighted } from "../../rng.ts";
import type { DeepReadonly, WeaponStats } from "../../types/config.ts";
import type { GameState, ItemState, PlayerState } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

/** A weapon aimed at one player, or an area weapon, which has no target. */
export type AttackHostileData = { type: "attack"; weapon: string; target: string } | { type: "attack"; weapon: string };

/** The living people in a hostile's room. */
const peopleNear = (state: Readonly<GameState>, self: Readonly<HostileState>): PlayerState[] =>
  state.players.filter((p) => p.alive && p.room === self.room);

/** The weapons it holds that it can use now: working, and with a charge left if they use charges. */
export function hostileWeapons(state: Readonly<GameState>, self: Readonly<HostileState>): ItemState[] {
  return state.items.filter((i) => {
    if (i.at.kind !== "hostile" || i.at.id !== self.id) return false;
    const stats = state.config.weapons.types[i.type];
    return !!stats && isWorking(i) && (stats.charges === undefined || (i.charges ?? 0) > 0);
  });
}

const statsOf = (state: Readonly<GameState>, data: AttackHostileData): DeepReadonly<WeaponStats> | undefined => {
  const weapon = state.items.find((i) => i.id === data.weapon);
  return weapon && state.config.weapons.types[weapon.type];
};

class AttackAction extends HostileAction<AttackHostileData> {
  override readonly tags: readonly ActionTag[] = ["aggressive"];

  constructor() {
    super("attack");
  }

  override tagsFor(state: Readonly<GameState>, data: AttackHostileData): readonly ActionTag[] {
    return statsOf(state, data)?.melee ? [...this.tags, "melee"] : this.tags;
  }

  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): AttackHostileData[] {
    const people = peopleNear(state, self);
    if (people.length === 0) return [];
    return hostileWeapons(state, self).flatMap((weapon): AttackHostileData[] =>
      state.config.weapons.types[weapon.type]!.area
        ? [{ type: "attack", weapon: weapon.id }]
        : people.map((p) => ({ type: "attack", weapon: weapon.id, target: p.id })),
    );
  }

  override cost(state: Readonly<GameState>) {
    return { ap: state.config.weapons.cost.ap, mp: 0 };
  }

  override successChance(state: Readonly<GameState>, _self: Readonly<HostileState>, data: AttackHostileData): number {
    return statsOf(state, data)?.accuracy ?? 1;
  }

  override apply(state: GameState, self: HostileState, data: AttackHostileData): void {
    const { weapon, charged } = spend(state, data);
    const stats = state.config.weapons.types[weapon.type]!;
    const outcome = stats.hitOutcomes[rollWeighted(state, stats.hitOutcomes.map((o) => o.weight))]!;
    const effects = outcome.effects;
    const who = hostileWho(self);
    const item = namedItemParams(weapon);
    const people = peopleNear(state, self);
    const others = state.hostiles.filter((h) => h !== self && h.room === self.room);
    const splash: Combatant[] = [...people.map(asPlayer), ...others.map(asHostile)];
    let victim: PlayerState | undefined;
    if (!("target" in data)) {
      logPublic(state, self.room, "hostileAttackArea", { ...who, ...item });
      const range = adjustedDamageRange(stats.damage, effects);
      for (const c of splash) {
        const hit = roll(state, range);
        hurt(state, c, combatantArmor(state, c, hit, !!outcome.critical));
      }
      for (const v of people) wasAttacked(state, v);
    } else {
      victim = state.players.find((p) => p.id === data.target)!; // a candidate, so it exists
      const params = { ...who, target: victim.character, ...item };
      if (effects?.instantKill === "target") {
        logPublic(state, self.room, "hostileAttackHit", params);
        damage(state, victim, victim.hp, "assassinated");
      } else {
        const base = victim.role === "mush" && stats.mushDamage ? stats.mushDamage : stats.damage;
        const hit = roll(state, adjustedDamageRange(base, effects));
        const dealt = absorbHit(state, victim, hit, !!outcome.critical);
        logPublic(state, self.room, hit > 0 && dealt === 0 ? "hostileAttackArmor" : "hostileAttackHit", params);
        damage(state, victim, dealt, "assassinated");
        coldBloodHit(victim, dealt);
      }
    }
    if (stats.selfDamage) damageHostile(state, self, roll(state, stats.selfDamage));
    applyOutcomeEffects(state, weapon, charged, { attacker: asHostile(self), target: victim ? asPlayer(victim) : undefined, splash }, effects);
  }

  override fail(state: GameState, self: HostileState, data: AttackHostileData): void {
    const { weapon, charged } = spend(state, data);
    const stats = state.config.weapons.types[weapon.type]!;
    const outcome = stats.missOutcomes[rollWeighted(state, stats.missOutcomes.map((o) => o.weight))]!;
    const who = hostileWho(self);
    const item = namedItemParams(weapon);
    const people = peopleNear(state, self);
    const others = state.hostiles.filter((h) => h !== self && h.room === self.room);
    const splash: Combatant[] = [...people.map(asPlayer), ...others.map(asHostile)];
    const victim = "target" in data ? state.players.find((p) => p.id === data.target)! : undefined;
    if (victim) {
      logPublic(state, self.room, "hostileAttackMissed", { ...who, target: victim.character, ...item });
      if (outcome.effects?.instantKill === "target") damage(state, victim, victim.hp, "assassinated");
    } else {
      logPublic(state, self.room, "hostileAttackAreaMissed", { ...who, ...item });
      for (const v of people) wasAttacked(state, v);
    }
    applyOutcomeEffects(state, weapon, charged, { attacker: asHostile(self), target: victim ? asPlayer(victim) : undefined, splash }, outcome.effects);
  }
}

export const HOSTILE_ATTACK: HostileAction = new AttackAction() as HostileAction;
