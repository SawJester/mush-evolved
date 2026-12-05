import type { Action } from "../../../actions.ts";
import { diseaseAffects } from "../../../diseases.ts";
import type { Modifier } from "../../../modifiers.ts";

/** The piloting actions a sick pilot pays more for (owner, 2026-12-03): flying, not a patrol ship's shot. */
const PILOTING_ACTIONS: ReadonlySet<Action["type"]> = new Set<Action["type"]>(["takeoff", "land", "land_on_planet", "icarus_takeoff"]);

/**
 * Slight Nausea and Gastroenteritis (owner, 2026-12-03): each makes a human's piloting actions cost
 * `patrol.sickPilotingApSurcharge` more AP, so having both stacks. They used to ground the player instead. A Mush's
 * diseases have no effect (`diseaseAffects`); a price paid by a skill point stays free (`actionCost`).
 */
export const sickPiloting: Required<Pick<Modifier, "actionCost">> = {
  actionCost: (cost, { action, actor, state }) =>
    PILOTING_ACTIONS.has(action.type) && diseaseAffects(actor) ? { ...cost, ap: cost.ap + state.config.patrol.sickPilotingApSurcharge } : cost,
};
