import { Action, type ActionCost, type ActionVisibility, isString } from "./action.ts";
import { gainMorale } from "../adjustStats.ts";
import { neronAnnounce } from "../chat.ts";
import { comTerminalsHere, solChance, solFailed } from "../comms.ts";
import { grantGlory } from "../glory.ts";
import { logPrivate } from "../log.ts";
import type { GameState, PlayerState } from "../types.ts";

export type ContactSolActionData = { type: "contact_sol"; equipment: string };

/**
 * Try to establish the link with Sol at the Com center terminal (owner, 2026-10-19 and 2026-10-21): 2 AP, open to anyone
 * alive and not dirty, Mush included, while the link is down. The ship-wide chance starts at 4% and each failure adds 4%
 * (comms.ts; Radio Expert raises it). Once a day per character (`PlayerState.solTriedToday`, owner 2026-11-27; it stays
 * with the body in a Transfer; bypassed by the `freeHacking` cheat), success or failure. Failures are private; each
 * success posts a ship-wide public log naming the actor, and the first time the link is established grants every living
 * player +3 morale (owner, 2026-11-28).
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
