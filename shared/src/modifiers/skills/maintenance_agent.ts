import type { Modifier } from "../../modifiers.ts";

// Skill "maintenance_agent" (owner, 2026-11-14): +1 Engineer, +1 Garden, and +1 Cook point each day (twice that
// when picked: `skillPicked`), held up to the shared caps (config.engineer.capPoints, config.botany.capPoints, config.cook.capPoints).
export const maintenance_agent: Modifier = {
  engineerPointsPerDay: (sum, _player, state) => sum + state.config.maintenanceAgent.pointsPerDay.eng,
  gardenPointsPerDay: (sum, _player, state) => sum + state.config.maintenanceAgent.pointsPerDay.garden,
  cookPointsPerDay: (sum, _player, state) => sum + state.config.maintenanceAgent.pointsPerDay.cook,
};
