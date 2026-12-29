import { Action, AT_CAPACITY, isString, type ActionVisibility } from "./action.ts";
import { changeAP, clampedChange } from "../adjustStats.ts";
import { findPlayer, takesForLiving } from "../helpers.ts";
import { isInactive } from "../inactivity.ts";
import { logPrivate } from "../log.ts";
import { missionAp } from "../modifiers.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerId, PlayerState } from "../types.ts";

export type IssueMissionActionData = { type: "issue_mission"; subordinate: PlayerId };

/**
 * Commander's Issue mission (owner, 2026-11-18, #462): only the current Commander (Mush included; never via Hacker
 * Kit or `freeHacking`) may spend `commanderMission.cost.ap` (1) AP from any room, once per ship per day, to grant
 * any other living, active crewmate (in any room) `commanderMission.apGranted` (3) AP, capped at their max AP.
 * Someone whose death the Commander doesn't know of is offered too: it succeeds and is wasted (owner, 2026-12-28, #465).
 * Private: one log line for the Commander, one for the target; nobody else sees anything. Once used, the Commander
 * still sees the button, disabled (`AT_CAPACITY`), as the owner prefers disabled buttons to hidden ones.
 *
 * The target field is deliberately named `subordinate`, not `target`: `actionTarget()` would treat `target` as
 * someone to walk up to in the room view, whereas the recipient may be in another room.
 */
export class IssueMissionAction extends Action<IssueMissionActionData> {
  // Allowed on a planet (owner, 2026-12-01; action.ts `refusedOnPlanet`).
  override allowedOnPlanet = true;

  override visibility: ActionVisibility = "private";

  constructor() {
    super("issue_mission", { subordinate: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.commanderMission.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): IssueMissionActionData[] {
    if (state.titles.commander !== player.id) return [];
    return state.players
      .filter((o) => o.id !== player.id && takesForLiving(player, o) && !isInactive(o))
      .map((o): IssueMissionActionData => ({ type: "issue_mission", subordinate: o.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, action: IssueMissionActionData): string | null {
    if (state.titles.commander !== player.id) return "not_commander";
    const subordinate = findPlayer(state, action.subordinate);
    if (!subordinate || subordinate.id === player.id || !takesForLiving(player, subordinate) || isInactive(subordinate)) return "invalid_subordinate";
    if (state.missionIssuedToday) return AT_CAPACITY;
    return null;
  }

  override apply(state: GameState, player: PlayerState, action: IssueMissionActionData): void {
    const subordinate = findPlayer(state, action.subordinate);
    if (!subordinate) return;
    state.missionIssuedToday = true;
    recordStat(state, player, "missions_issued");
    logPrivate(state, player.id, "missionIssued", { target: subordinate.character });
    if (!subordinate.alive) return;
    const before = subordinate.ap;
    const amount = missionAp(state, subordinate);
    const gained = changeAP(state, subordinate, amount);
    if (hasSkill(subordinate, "devoted")) {
      const withoutDevotion = clampedChange(before, missionAp(state, withoutSkill(subordinate, "devoted")), subordinate.maxAp);
      recordStat(state, subordinate, "skill_devoted_ap_gained", gained - withoutDevotion);
    }
    logPrivate(state, subordinate.id, "missionReceived", { amount });
  }
}
