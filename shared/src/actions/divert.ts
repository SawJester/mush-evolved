import { Action, type ActionVisibility } from "./action.ts";
import { divert, divertPool, onExpedition } from "../expeditions.ts";
import { hasSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type DivertActionData = { type: "divert" };

/**
 * The Rebel's Divert (skill `rebel`; owner, 2026-12-07): `expedition.divert.cost` AP, for a holder still with the crew of
 * the expedition under way, once per sector: the next sector becomes another unexplored one, drawn by the usual weights
 * (`divert`). Refused when no other unexplored sector is left. Silent: no room line, but kept in the action history Interrogate, Chitchat and Premonition reveal (owner, 2026-12-07);
 * the members who see the next sector get a private line that it changed.
 */
export class DivertAction extends Action<DivertActionData> {
  // Allowed on a planet (action.ts `refusedOnPlanet`).
  override allowedOnPlanet = true;

  override visibility: ActionVisibility = "private";

  constructor() {
    super("divert");
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.expedition.divert.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): DivertActionData[] {
    return this.validate(state, player) === null ? [{ type: "divert" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (!hasSkill(player, "rebel")) return "no_skill";
    if (!onExpedition(state, player)) return "not_on_expedition";
    if (state.expedition!.diverted) return "already_diverted";
    if (divertPool(state).length === 0) return "no_sector_to_divert";
    return null;
  }

  override apply(state: GameState, player: PlayerState): void {
    divert(state);
    recordStat(state, player, "skill_rebel_diversions");
  }
}
