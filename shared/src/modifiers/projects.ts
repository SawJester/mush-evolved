import type { Modifier } from "../modifiers.ts";
import { projectActive, type ProjectId } from "../projects.ts";
import type { GameState } from "../types.ts";

/** The hooks a NERON project can have: the ones about an action, since a project has no holder. */
export type ProjectModifier = Pick<Modifier, "actionCost" | "actionSucessRate" | "actionInjuryRate">;

/**
 * NERON projects that change every player's actions while they are active (`projectActive`). They are not in `MODIFIERS`,
 * whose hooks run per holder: modifiers.ts runs these once per action, after the hooks of the players involved. The
 * order matters, because some of those hooks (injuries) only apply to a price of at least 1 AP.
 */
export const PROJECT_MODIFIERS: Readonly<Partial<Record<ProjectId, ProjectModifier>>> = {
  CHIPSET_ACCELERATION: {
    actionCost: (cost, { action, state }) =>
      action.type === "scan_planet" ? { ...cost, ap: cost.ap - state.config.project.chipsetAcceleration.scanApDiscount } : cost,
  },
  // Spatial wave radar (owner, 2026-11-16): connection to Sol attempts and diplomacy trades cost 1 AP less.
  RADAR_TRANS_VOID: {
    actionCost: (cost, { action, state }) =>
      action.type === "contact_sol" || action.type === "close_deal" ? { ...cost, ap: cost.ap - state.config.project.radarTransVoid.apDiscount } : cost,
  },
  // Takeoff thruster (owner, 2026-11-14): patrol ship, Pasiphae, and Icarus takeoff cost 1 AP less.
  PATROL_SHIP_LAUNCHER: {
    actionCost: (cost, { action, state }) =>
      action.type === "takeoff" || action.type === "icarus_takeoff" ? { ...cost, ap: cost.ap - state.config.project.patrolShipLauncher.takeoffApDiscount } : cost,
  },
  // Heuristic targeting (owner, 2026-11-14): x1.25 aim on turret and patrol ship shots for everyone on the crew.
  NERON_TARGETING_ASSIST: {
    actionSucessRate: (chance, { action, state }) =>
      action.type === "turret_attack" || action.type === "patrol_attack" ? chance * state.config.project.neronTargetingAssist.accuracyFactor : chance,
  },
  // Floor heating (owner, 2026-11-15): halves the random injury chance on every action (50% reduction).
  FLOOR_HEATING: {
    actionInjuryRate: (chance, { state }) => chance * state.config.project.floorHeating.injuryFactor,
  },
};

const PROJECT_MODIFIER_IDS = Object.keys(PROJECT_MODIFIERS) as ProjectId[];

/** The modifiers of the projects active right now. */
export function activeProjectModifiers(state: Readonly<GameState>): ProjectModifier[] {
  return PROJECT_MODIFIER_IDS.filter((id) => projectActive(state, id)).map((id) => PROJECT_MODIFIERS[id]!);
}
