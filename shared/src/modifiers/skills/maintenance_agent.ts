import type { Modifier } from "../../modifiers.ts";

// Skill "maintenance_agent" (owner, 2026-11-14): +1 Engineer, +1 Garden, and +1 Cook point each day (twice that
// when picked: `skillPicked`), held up to the shared caps (config.engineer.capPoints, config.botany.capPoints, config.cook.capPoints).
export const maintenance_agent: Modifier = {
  skillStats: {
    pointsGranted: {
      eng: "skill_maintenance_agent_repair_points_granted",
      garden: "skill_maintenance_agent_botany_points_granted",
      cook: "skill_maintenance_agent_cooking_points_granted",
    },
  },
  engineerPointsPerDay: (sum, _player, state) => sum + state.config.maintenanceAgent.pointsPerDay.eng,
  gardenPointsPerDay: (sum, _player, state) => sum + state.config.maintenanceAgent.pointsPerDay.garden,
  cookPointsPerDay: (sum, _player, state) => sum + state.config.maintenanceAgent.pointsPerDay.cook,
};
