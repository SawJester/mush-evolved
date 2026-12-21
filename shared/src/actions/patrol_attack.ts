import { Action, type ActionCost, type ActionVisibility, isString } from "./action.ts";
import { patrolDamageBonus } from "../comms.ts";
import { grantGlory } from "../glory.ts";
import { damageHunter } from "../hunters.ts";
import { logPrivate } from "../log.ts";
import { hitMerchant, merchantInSpace, merchantsInSpace } from "../merchants.ts";
import { commandId, onPlanet, patrolBlasterBonus, shipAboard, type PatrolShip } from "../patrol.ts";
import { roll } from "../rng.ts";
import { recordStat } from "../stats.ts";
import { hasSkill } from "../skills.ts";
import type { GameState, PlayerState } from "../types.ts";

/** `hunter`: a hunter's id, or a merchant's signal id (`signal-3`; owner, 2026-11-21). */
export type PatrolAttackActionData = { type: "patrol_attack"; equipment: string; hunter: string };

/**
 * Shoot a hunter from a patrol ship in flight, at its command (owner, 2026-10-24 and 2026-10-28, docs/plans/archive/patrol.md
 * phase 3): 1 AP and one of the ship's charges, hit or miss. 40% to hit, x1.25 for each miss in a row (its own streak,
 * not the turrets'), a Pilot x2 (modifiers/skills/pilot.ts); 3 to 6 damage, +1 once Cygni is reached (comms.ts). The Pasiphae can't shoot. A Shoot point pays for
 * it and Persistent speeds up the streak, as at a turret; Gunner doesn't apply, so it has no `shoot` tag. Everything is
 * private to the shooter, the kill too (owner, 2026-10-28): the crew sees only the hunter count drop. Done from the
 * cockpit's hunter list (PatrolCockpit.tsx), so it is a terminal action and the inspect panel leaves it out. A merchant in
 * space can be shot the same way (owner, 2026-11-21, merchants.ts `hitMerchant`), privately too.
 */
export class PatrolAttackAction extends Action<PatrolAttackActionData> {
  override terminal = true;

  override visibility: ActionVisibility = "private";

  constructor() {
    super("patrol_attack", { equipment: isString, hunter: isString });
  }

  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.shoot > 0 ? { ap: 0, mp: 0, paidBy: "shoot" } : { ap: state.config.patrol.shot.cost.ap, mp: 0 };
  }

  override getSuccessChance(state: Readonly<GameState>): number {
    return state.config.patrol.shot.chance;
  }

  override getFailureMultiplier(state: Readonly<GameState>): number {
    return state.config.patrol.shot.failureMultiplier;
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): PatrolAttackActionData[] {
    const ship = armedShip(state, player);
    if (!ship) return [];
    const targets = [...state.hunters.list.map((h) => h.id), ...merchantsInSpace(state).map((m) => m.id)];
    return targets.map((hunter): PatrolAttackActionData => ({ type: "patrol_attack", equipment: commandId(ship), hunter }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: PatrolAttackActionData): string | null {
    const ship = shipAboard(player);
    if (!ship || ship.kind === "pasiphae" || commandId(ship) !== target.equipment) return "cant_shoot";
    if (onPlanet(state, ship)) return "on_planet";
    if (!state.hunters.list.some((hunter) => hunter.id === target.hunter) && !merchantInSpace(state, target.hunter)) return "no_such_hunter";
    if (state.patrolShips[ship.id]!.charges === 0) return "no_charges";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: PatrolAttackActionData): void {
    spendCharge(state, player);
    recordStat(state, player, "patrol_shots_fired");
    if (hasSkill(player, "pilot")) recordStat(state, player, "skill_pilot_piloting_actions");
    recordStat(state, player, "patrol_hits");
    const amount = roll(state, state.config.patrol.shot.damage) + patrolDamageBonus(state) + patrolBlasterBonus(state);
    const merchant = merchantInSpace(state, target.hunter)?.merchant?.kind;
    if (merchant) {
      if (hitMerchant(state, target.hunter, amount)) logPrivate(state, player.id, "merchantDestroyed", { merchant });
      else logPrivate(state, player.id, "merchantHit", { merchant, damage: amount });
      return;
    }
    const isAsteroid = state.hunters.list.find((h) => h.id === target.hunter)?.type === "asteroid";
    if (damageHunter(state, target.hunter, amount, true)) {
      recordStat(state, player, isAsteroid ? "asteroids_destroyed" : "hunters_killed");
      logPrivate(state, player.id, "patrolKill");
      grantGlory(state, "DAEDALUS_DEFENDER", player.id); // #544
      grantGlory(state, "HUNTER_NEMESIS", player.id); // #548: Roland's
    } else logPrivate(state, player.id, "turretHit", { damage: amount });
  }

  override fail(state: GameState, player: PlayerState, target: PatrolAttackActionData): void {
    spendCharge(state, player);
    recordStat(state, player, "patrol_shots_fired");
    if (hasSkill(player, "pilot")) recordStat(state, player, "skill_pilot_piloting_actions");
    const merchant = merchantInSpace(state, target.hunter)?.merchant?.kind;
    if (merchant) logPrivate(state, player.id, "merchantMiss", { merchant });
    else logPrivate(state, player.id, "turretMiss");
  }
}

/** The ship the player flies, if it can shoot and has a charge left. */
function armedShip(state: Readonly<GameState>, player: Readonly<PlayerState>): PatrolShip | undefined {
  const ship = shipAboard(player);
  return ship && ship.kind !== "pasiphae" && !onPlanet(state, ship) && state.patrolShips[ship.id]!.charges > 0 ? ship : undefined;
}

function spendCharge(state: GameState, player: PlayerState): void {
  state.patrolShips[shipAboard(player)!.id]!.charges -= 1;
}
