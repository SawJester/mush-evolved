import type { Modifier } from "../../modifiers.ts";

// Skill "gunman" (Tireur), per the owner 2026-10-25: 2 Shoot points each day (twice that when picked: `skillPicked`), held up to
// config.gunman.capPoints. A point makes one turret shot free (actions/turret_attack.ts), hit or miss.
// For firearms (`weapon.gun === true`), critical hit weights are multiplied by `critWeightFactor` and non-fumble miss weights by `plainMissWeightFactor`;
// its NERON project bonus is in PROJECTS (projects.ts).
export const gunman: Modifier = {
  skillStats: { pointsGranted: { shoot: "skill_gunman_points_granted" } },
  shootPointsPerDay: (sum, _player, state) => sum + state.config.gunman.pointsPerDay,
  weaponOutcomeWeight: (weight, ctx) => {
    if (!ctx.weapon.gun) return weight;
    if (ctx.kind === "hit" && ctx.critical) return weight * ctx.state.config.gunman.critWeightFactor;
    if (ctx.kind === "miss" && !ctx.fumble) return weight * ctx.state.config.gunman.plainMissWeightFactor;
    return weight;
  },
};
