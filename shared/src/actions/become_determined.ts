import { Action, type ActionVisibility } from "./action.ts";
import { hasSkill } from "../skills.ts";
import { addStatus } from "../statuses.ts";
import { logPrivate } from "../log.ts";
import type { GameState, PlayerState } from "../types.ts";

export type BecomeDeterminedActionData = { type: "become_determined" };

/**
 * Determination, granted by the Determined skill (`persistent`; owner, 2026-12-20): free, instant, once per day
 * (`PlayerState.determinedToday`, cleared at the day change). Gives the private `determination` status, which lasts until
 * used: the holder's next action whose success odds are below 99% rolls at 99% instead and uses it up (`Action.chance`,
 * rules.ts `performAction`). It skips, and is not used up by, an action without the default failure streak
 * (`Action.usesFailureStreak`: contact_sol; owner, 2026-12-30). Private: only the actor gets a log line.
 */
export class BecomeDeterminedAction extends Action<BecomeDeterminedActionData> {
  override visibility: ActionVisibility = "private";
  override instant = true;

  constructor() {
    super("become_determined");
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): BecomeDeterminedActionData[] {
    return this.validate(state, player) === null ? [{ type: "become_determined" }] : [];
  }

  override validate(_state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (!hasSkill(player, "persistent")) return "no_skill";
    if (player.statuses.includes("determination")) return "already_determined";
    return player.determinedToday ? "determined_today" : null;
  }

  override apply(state: GameState, player: PlayerState): void {
    player.determinedToday = true;
    addStatus(player, "determination");
    logPrivate(state, player.id, "becameDetermined", { name: player.character });
  }
}
