import { Action, type ActionCost, type ActionVisibility, isString } from "./action.ts";
import { gainMorale } from "../adjustStats.ts";
import { neronAnnounce } from "../chat.ts";
import { comTerminalsHere, solChance, solFailed } from "../comms.ts";
import { grantGlory } from "../glory.ts";
import { logPrivate } from "../log.ts";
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

  /** Exempt from the personal failure streak (owner, 2026-12-18): only the ship-wide signal quality rises. A streak stored before then is ignored. */
  override failureStreak(): number {
    return 0;
  }

  override recordOutcome(): void {}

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

  override apply(state: GameState, player: PlayerState, _target: ContactSolActionData): void {
    player.solTriedToday = true;
    const firstTime = !state.comms.everLinked;
    state.comms.linked = true;
    state.comms.everLinked = true;
    recordStat(state, player, "sol_contacts");
    neronAnnounce(state, "solLinkEstablished", { name: player.character });
    if (firstTime) {
      const morale = state.config.comms.sol.firstLinkMorale;
      if (morale > 0) for (const p of state.players) if (p.alive) gainMorale(state, p, morale);
      grantGlory(state, "SOL_CONTACT", "humans"); // #544
    }
  }

  override fail(state: GameState, player: PlayerState, _target: ContactSolActionData): void {
    player.solTriedToday = true;
    solFailed(state);
    logPrivate(state, player.id, "solFailed");
  }
}
