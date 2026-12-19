import { Action } from "./action.ts";
import { EXPO_PLAN_SKILL_IDS, isExpoPlanSkill, isSectorList, type ExpoPlanSkill } from "../expoPlan.ts";
import { runExpoPlans } from "../expeditions.ts";
import type { PlanetTag } from "../planets.ts";
import { hasSkill } from "../skills.ts";
import type { GameState, PlayerState } from "../types.ts";

export type ExpoPlanActionData = { type: "expo_plan"; skill: ExpoPlanSkill; sectors: PlanetTag[] };

/**
 * Expo Plan (owner, 2026-12-18; expoPlan.ts): on yourself, once per U-turn, Traitor or Rebel skill you hold. Sets the
 * sectors on which that skill's expedition action is used for you; an empty list clears the plan. Free, at once, any
 * time (on the ship or on a planet), private, and not in the action history. If the next sector of an expedition you
 * are with is already one of them, the plan runs at once. A candidate carries the current plan; the client picks.
 */
export class ExpoPlanAction extends Action<ExpoPlanActionData> {
  override instant = true;
  override recorded = false;
  override visibility = "private" as const;
  override allowedOnPlanet = true;

  constructor() {
    super("expo_plan", { skill: isExpoPlanSkill, sectors: isSectorList });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ExpoPlanActionData[] {
    return EXPO_PLAN_SKILL_IDS.filter((skill) => hasSkill(player, skill)).map((skill) => ({ type: "expo_plan", skill, sectors: [...(player.expoPlans?.[skill] ?? [])] }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, action: ExpoPlanActionData): string | null {
    if (!isExpoPlanSkill(action.skill) || !hasSkill(player, action.skill)) return "no_skill";
    if (!isSectorList(action.sectors)) return "invalid_sectors";
    return null;
  }

  override apply(state: GameState, player: PlayerState, action: ExpoPlanActionData): void {
    const plans = { ...player.expoPlans };
    if (action.sectors.length > 0) plans[action.skill] = [...action.sectors];
    else delete plans[action.skill];
    if (Object.keys(plans).length > 0) player.expoPlans = plans;
    else delete player.expoPlans;
    runExpoPlans(state, player.id);
  }
}
