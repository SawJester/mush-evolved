import { Action, type ActionCost, type ActionVisibility, isString } from "./action.ts";
import { CREW_GAINS_MORALE, gainMorale } from "../adjustStats.ts";
import { neronAnnounce } from "../chat.ts";
import { recordPublicMoment } from "../moments.ts";
import { comTerminalsHere, solChance, solFailed } from "../comms.ts";
import { grantGlory } from "../glory.ts";
import { logPrivate } from "../log.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type ContactSolActionData = { type: "contact_sol"; equipment: string };

/**
 * Try to establish the link with Sol at the Com center terminal (owner, 2026-10-19 and 2026-10-21): 2 AP, open to anyone
 * alive and not dirty, Mush included, while the link is down. The ship-wide chance starts at 4% and each failure adds 4%
 * (comms.ts; Radio Expert raises it); the personal failure streak doesn't apply (owner, 2026-12-18). Once a day per character (`PlayerState.solTriedToday`, owner 2026-11-27; it stays
 * with the body in a Transfer; bypassed by the `freeHacking` cheat), success or failure. Failures are private; each
 * success posts a ship-wide public log naming the actor, and the first time the link is established grants every living
 * player +3 morale (owner, 2026-11-28). During pre-selection every attempt fails (owner, 2026-12-18): the action is offered and
 * paid as usual, shows 0%, and each failure still raises the signal quality; the link can only be made after Mush selection.
 */
export class ContactSolAction extends Action<ContactSolActionData> {
  override terminal = true;

  override visibility: ActionVisibility = "private";

  /**
   * Exempt from the personal failure streak (owner, 2026-12-18): only the ship-wide signal quality rises. A streak stored
   * before then is ignored. So Determination doesn't apply either (owner, 2026-12-30).
   */
  override usesFailureStreak = false;

  constructor() {
    super("contact_sol", { equipment: isString });
  }

  /** A Computer point (`resources.comp`) makes one use free (owner, 2026-11-09). */
  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>): ActionCost {
    return player.resources.comp > 0 ? { ap: 0, mp: 0, paidBy: "comp" } : { ap: state.config.comms.sol.cost.ap, mp: 0 };
  }

  override getSuccessChance(state: Readonly<GameState>, player: Readonly<PlayerState>): number {
    return solChance(state, player);
  }

  /** Exactly 0 during pre-selection, past every modifier (owner, 2026-12-18). */
  override chance(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ContactSolActionData): number {
    return state.preselection ? 0 : super.chance(state, player, target);
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): ContactSolActionData[] {
    if (state.comms.linked || (player.solTriedToday && !player.cheats.includes("freeHacking"))) return [];
    return comTerminalsHere(state, player).map((terminal): ContactSolActionData => ({ type: "contact_sol", equipment: terminal.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: ContactSolActionData): string | null {
    if (!comTerminalsHere(state, player).some((terminal) => terminal.id === target.equipment)) return "cant_contact_sol";
    if (state.comms.linked) return "already_linked";
    if (player.statuses.includes("dirty")) return "dirty";
    return player.solTriedToday && !player.cheats.includes("freeHacking") ? "daily_cap" : null;
  }

  override apply(state: GameState, player: PlayerState, target: ContactSolActionData, _cost?: ActionCost, roll?: number): void {
    player.solTriedToday = true;
    if (roll !== undefined) this.recordRadioExperts(state, player, target, roll);
    const firstTime = !state.comms.everLinked;
    state.comms.linked = true;
    state.comms.everLinked = true;
    recordStat(state, player, "sol_contacts");
    neronAnnounce(state, "solLinkEstablished", { name: player.character });
    recordPublicMoment(state, "solLinked");
    if (firstTime) {
      const morale = state.config.comms.sol.firstLinkMorale;
      if (morale > 0) for (const p of state.players) if (p.alive) gainMorale(state, p, morale, CREW_GAINS_MORALE);
      grantGlory(state, "SOL_CONTACT", "humans"); // #544
    }
  }

  /**
   * #761: each Radio Expert whose bonus made this link (the actor, or one in their room) is credited it, when the same
   * roll would have missed with that one expert's skill removed.
   */
  private recordRadioExperts(state: GameState, player: PlayerState, target: ContactSolActionData, roll: number): void {
    for (const expert of state.players) {
      if (!hasSkill(expert, "radio_expert") || !expert.alive || expert.room !== player.room) continue;
      const without = withoutSkill(expert, "radio_expert");
      const counterfactual = { ...state, players: state.players.map((p) => (p.id === expert.id ? without : p)) };
      if (roll >= this.chance(counterfactual, expert.id === player.id ? without : player, target)) recordStat(state, expert, "skill_radio_expert_sol_links");
    }
  }

  override fail(state: GameState, player: PlayerState, _target: ContactSolActionData): void {
    player.solTriedToday = true;
    solFailed(state);
    logPrivate(state, player.id, "solFailed");
  }
}
