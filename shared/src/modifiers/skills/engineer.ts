import type { Modifier } from "../../modifiers.ts";

// Skill "engineer" (owner, 2026-10-28, docs/plans/archive/patrol.md phase 6): a patrol ship's renovation is
// `patrol.renovate.engineerFactor` times as likely to work (eMush's x2). Its PILGRED repair bonus is in pilgred.ts and its
// NERON project bonus in PROJECTS (projects.ts). Owner, 2026-11-09: 1 Engineer point a day (twice that when picked: `skillPicked`), held up to
// config.engineer.capPoints; they pay for repair, dismantle, reinforce, hull repair, install, uninstall and renovate.
export const engineer: Modifier = {
  skillStats: { pointsGranted: { eng: "skill_engineer_points_granted" }, oddsSuccess: "skill_engineer_repairs_gained" },
  engineerPointsPerDay: (sum, _player, state) => sum + state.config.engineer.pointsPerDay,
  actionSucessRate: (chance, { action, state }) =>
    action.type === "renovate" ? chance * state.config.patrol.renovate.engineerFactor : action.type === "repair" ? chance * state.config.repair.engineerFactor : chance,
};
