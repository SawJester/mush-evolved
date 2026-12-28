import { Action, isString } from "./action.ts";
import { gainMorale } from "../adjustStats.ts";
import { revealHistory } from "../history.ts";
import { takesForLiving } from "../helpers.ts";
import { hasSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import { addStack, stacksOf } from "../statuses.ts";
import type { GameState, PlayerState } from "../types.ts";

export type PremonitionActionData = { type: "premonition"; subject: string };

/** The private status shown while a body has Terrible visions stacks (`PlayerState.statusStacks`, statuses.ts). */
export const TERRIBLE_VISIONS = "terrible_visions";

/**
 * What Premonition costs this player now (owner, 2026-12-20): `premonition.moraleCost` (1) plus `premonition.moralePerStack` (1) morale per Terrible
 * visions stack. Each use adds a stack; one wears off at each cycle change (`statusCycleChange`, diseases.ts). No cap.
 */
export function premonitionCost(state: Readonly<GameState>, player: Readonly<PlayerState>): number {
  return state.config.premonition.moraleCost + state.config.premonition.moralePerStack * stacksOf(player, TERRIBLE_VISIONS);
}

/**
 * The Premonition skill's action (`premonition`; owner, 2026-11-13; eMushpedia Pressentiment): costs `premonitionCost`
 * (1 morale, +1 per Terrible visions stack) and no AP, and shows you one living crewmate's most recent action, wherever they are (history.ts: the
 * action's name only, newest first, or "nothing" if they have done none). Someone whose death you don't know of is offered and works the same (#465). No daily limit. It needs the morale to pay, so
 * it is refused at 0. Unlogged (the wiki): no public line, and it isn't kept in your own action history, so a Torturer
 * or Confident can't reveal that you used it.
 *
 * The field is `subject`, not `target`, as Issue mission's is `subordinate` (owner, 2026-11-21): `actionTarget()` would
 * treat a `target` as someone in your room to walk up to, so the client offered it only on roommates. It is one button
 * on your own panel that opens a crewmate picker (web/src/hud/CrewPickerDialog.tsx), like Issue mission.
 */
export class PremonitionAction extends Action<PremonitionActionData> {
  override visibility = "private" as const;
  override recorded = false;

  constructor() {
    super("premonition", { subject: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): PremonitionActionData[] {
    if (!hasSkill(player, "premonition") || player.morale < premonitionCost(state, player)) return [];
    return state.players.filter((o) => o.id !== player.id && takesForLiving(player, o)).map((o) => ({ type: "premonition", subject: o.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: PremonitionActionData): string | null {
    if (!hasSkill(player, "premonition")) return "no_skill";
    if (player.morale < premonitionCost(state, player)) return "no_morale";
    return state.players.some((o) => o.id !== player.id && o.id === target.subject && takesForLiving(player, o)) ? null : "cant_see";
  }

  override apply(state: GameState, player: PlayerState, target: PremonitionActionData): void {
    const subject = state.players.find((o) => o.id === target.subject)!; // checked, so it exists
    gainMorale(state, player, -premonitionCost(state, player));
    addStack(player, TERRIBLE_VISIONS);
    recordStat(state, player, "skill_premonition_actions_revealed", revealHistory(state, player, subject, 1));
  }
}
