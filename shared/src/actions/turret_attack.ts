import { Action, type ActionCost, type ActionTag, type ActionVisibility, isString } from "./action.ts";
import { grantGlory } from "../glory.ts";
import { damageHunter, turretCharges, turretsHere } from "../hunters.ts";
import { roll } from "../rng.ts";
import { logPrivate, logPublic } from "../log.ts";
import { hitMerchant, merchantInSpace, merchantsInSpace } from "../merchants.ts";
import { turretDamage } from "../modifiers.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

/** `hunter`: a hunter's id, or a merchant's signal id (`signal-3`; owner, 2026-11-21). */
export type TurretAttackActionData = { type: "turret_attack"; equipment: string; hunter: string };

/**
 * Shoot a hunter from a turret (owner, 2026-10-24, the wiki's Tourelle): 1 AP and one of the turret's charges, hit or
 * miss. 30% to hit, and each missed shot in a row multiplies the shooter's next chance by 1.25 until a hit resets it
 * (like the astro scan). A hit does 2 to 4 damage; at 0 hp the hunter is destroyed. The shooter picks the hunter.
 * Anyone alive, Mush and dirty players included. A hit or miss is private; a kill is public in the turret room.
 * A merchant in space can be shot the same way (owner, 2026-11-21, merchants.ts `hitMerchant`): everything about that
 * shot is private, its destruction too.
 */
export class TurretAttackAction extends Action<TurretAttackActionData> {
  override terminal = true;

  override visibility: ActionVisibility = "private";
  override tags: readonly ActionTag[] = ["shoot"];

  constructor() {
    super("turret_attack", { equipment: isString, hunter: isString });
  }

  /** A Shoot point (`resources.shoot`, from the gunman skill) makes a shot free, hit or miss (owner, 2026-10-25). */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.shoot > 0 ? { ap: 0, mp: 0, paidBy: "shoot" } : { ap: state.config.turrets.cost.ap, mp: 0 };
  }

  override getSuccessChance(state: Readonly<GameState>): number {
    return state.config.turrets.chance;
  }

  override getFailureMultiplier(state: Readonly<GameState>): number {
    return state.config.turrets.failureMultiplier;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): TurretAttackActionData[] {
    const targets = [...state.hunters.list.map((h) => h.id), ...merchantsInSpace(state).map((m) => m.id)];
    return turretsHere(state, player).flatMap((turret) => targets.map((hunter): TurretAttackActionData => ({ type: "turret_attack", equipment: turret.id, hunter })));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: TurretAttackActionData): string | null {
    if (!turretsHere(state, player).some((turret) => turret.id === target.equipment)) return "cant_shoot";
    if (!state.hunters.list.some((hunter) => hunter.id === target.hunter) && !merchantInSpace(state, target.hunter)) return "no_such_hunter";
    if (turretCharges(state, target.equipment) === 0) return "no_charges";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: TurretAttackActionData): void {
    spendCharge(state, target.equipment);
    recordStat(state, player, "turret_shots_fired");
    recordStat(state, player, "turret_hits");
    const base = roll(state, state.config.turrets.damage);
    const amount = turretDamage(state, player, base);
    if (hasSkill(player, "gunner")) {
      const without = turretDamage(state, withoutSkill(player, "gunner"), base);
      recordStat(state, player, "skill_gunner_damage_extra", damageTaken(state, target.hunter, amount) - damageTaken(state, target.hunter, without));
    }
    const merchant = merchantInSpace(state, target.hunter)?.merchant?.kind;
    if (merchant) {
      if (hitMerchant(state, target.hunter, amount)) logPrivate(state, player.id, "merchantDestroyed", { merchant });
      else logPrivate(state, player.id, "merchantHit", { merchant, damage: amount });
      return;
    }
    const isAsteroid = state.hunters.list.find((h) => h.id === target.hunter)?.type === "asteroid";
    if (damageHunter(state, target.hunter, amount, true)) {
      recordStat(state, player, isAsteroid ? "asteroids_destroyed" : "hunters_killed");
      logPublic(state, player.room, "hunterDestroyed", { name: player.character });
      grantGlory(state, "DAEDALUS_DEFENDER", player.id); // #544
      grantGlory(state, "HUNTER_NEMESIS", player.id); // #548: Roland's
    } else logPrivate(state, player.id, "turretHit", { damage: amount });
  }

  override fail(state: GameState, player: PlayerState, target: TurretAttackActionData): void {
    spendCharge(state, target.equipment);
    recordStat(state, player, "turret_shots_fired");
    const merchant = merchantInSpace(state, target.hunter)?.merchant?.kind;
    if (merchant) logPrivate(state, player.id, "merchantMiss", { merchant });
    else logPrivate(state, player.id, "turretMiss");
  }
}

/** The HP a shot of `amount` would take off this hunter (after its armor) or merchant, at most what it has left (#762). */
function damageTaken(state: Readonly<GameState>, id: string, amount: number): number {
  const merchant = merchantInSpace(state, id)?.merchant;
  if (merchant) return Math.min(merchant.hp, Math.max(0, amount));
  const hunter = state.hunters.list.find((h) => h.id === id);
  if (!hunter) return 0;
  return Math.min(hunter.hp, Math.max(0, amount - state.config.hunters.types[hunter.type].armor));
}

function spendCharge(state: GameState, turret: string): void {
  state.turrets[turret] = turretCharges(state, turret) - 1;
}
