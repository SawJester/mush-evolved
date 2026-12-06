import type { CostContext } from "../../modifiers.ts";

/** Accuracy factors of an aiming item: `space` on turret and patrol ship shots, `crew` on non-melee weapon attacks (on players or hostile NPCs). */
export interface AimFactors {
  spaceAccuracyFactor: number;
  crewAccuracyFactor: number;
}

/** The factor an aiming item applies to this action's success chance; 1 for anything that isn't one of its shots. */
export function aimFactor(factors: Readonly<AimFactors>, { action, tags }: Pick<CostContext, "action" | "tags">): number {
  if (action.type === "turret_attack" || action.type === "patrol_attack") return factors.spaceAccuracyFactor;
  if (action.type === "attack" && !tags.includes("melee")) return factors.crewAccuracyFactor;
  return 1;
}
