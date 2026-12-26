import { grantGlory } from "../glory.ts";
import { Action, type ActionVisibility } from "./action.ts";
import { onExpedition, sabotage } from "../expeditions.ts";
import { hasSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type SabotageExpeditionActionData = { type: "sabotage_expedition" };

/**
 * The Traitor's Sabotage (Mush skill `traitor`; owner, 2026-11-08, #358, docs/plans/archive/expedition.md): free, for a holder
 * still with the crew of the expedition under way, once per expedition. The next sector only draws negative events
 * (`sabotage`; owner, 2026-11-17). Secret: no log line and no bar anyone sees, but kept in the action history that
 * Interrogate, Chitchat and Premonition reveal (owner, 2026-12-07).
 */
export class SabotageExpeditionAction extends Action<SabotageExpeditionActionData> {
  override mushOnly = true;
  // Allowed on a planet (owner, 2026-12-01; action.ts `refusedOnPlanet`).
  override allowedOnPlanet = true;

  override visibility: ActionVisibility = "private";

  constructor() {
    super("sabotage_expedition");
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): SabotageExpeditionActionData[] {
    return this.validate(state, player) === null ? [{ type: "sabotage_expedition" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (!hasSkill(player, "traitor")) return "no_skill";
    if (!onExpedition(state, player)) return "not_on_expedition";
    if (state.expedition!.sabotaged) return "already_sabotaged";
    return null;
  }

  override apply(state: GameState, player: PlayerState): void {
    sabotage(state, player.id);
    recordStat(state, player, "expeditions_sabotaged");
    grantGlory(state, "EXPEDITION_SABOTAGE", player.id);
  }
}
