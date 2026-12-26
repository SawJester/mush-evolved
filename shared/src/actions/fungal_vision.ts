import { Action, IN_PRESELECTION } from "./action.ts";
import { gainMorale } from "../adjustStats.ts";
import { logPrivate } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { drawStatements } from "../Statements/index.ts";
import type { GameState, PlayerState } from "../types.ts";

export type FungalVisionActionData = { type: "fungal_vision" };

/**
 * The Sporacle skill's action (`sporacle`; owner, 2026-12-26): once a day (`PlayerState.fungalVisionToday`, cleared at
 * day start), for `fungalVision.moraleCost` (2) morale and no AP, shows you two statements about the Mush
 * (Statements/index.ts), one true and one false, without saying which. Never in pre-selection. It leaves no trace, as
 * Premonition: only private lines, and nothing in your own action history. Which one is true is stored nowhere.
 */
export class FungalVisionAction extends Action<FungalVisionActionData> {
  override visibility = "private" as const;
  override recorded = false;

  constructor() {
    super("fungal_vision");
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): FungalVisionActionData[] {
    return refusal(state, player) === null ? [{ type: "fungal_vision" }] : [];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    return refusal(state, player);
  }

  override apply(state: GameState, player: PlayerState): void {
    gainMorale(state, player, -state.config.fungalVision.moraleCost);
    player.fungalVisionToday = true;
    logPrivate(state, player.id, "fungalVision");
    for (const { key, params } of drawStatements(state, player)) logPrivate(state, player.id, key, params);
  }
}

function refusal(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
  if (state.preselection) return IN_PRESELECTION;
  if (!hasSkill(player, "sporacle")) return "no_skill";
  if (player.fungalVisionToday) return "daily_cap";
  return player.morale < state.config.fungalVision.moraleCost ? "no_morale" : null;
}
