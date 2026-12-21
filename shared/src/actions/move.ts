import { Action, type ActionCost, isString } from "./action.ts";
import { wheelAlong } from "./accommodate.ts";
import { logPublic } from "../log.ts";
import { isBlocked } from "./guard.ts";
import { attackWithHeldWeapon } from "./attack.ts";
import { arrive } from "../spot.ts";
import { isDoorBroken } from "../doors.ts";
import { clampedChange } from "../adjustStats.ts";
import { convertedAp, enterRoom, enteredRoom, moveCost, movementRules } from "../modifiers.ts";
import { wheelchairHelpers } from "../modifiers/traits/wheelchair.ts";
import { hasSkill, withoutSkill } from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type MoveActionData = { type: "move"; to: string };

export class MoveAction extends Action<MoveActionData> {
  // Moving is left out of the action history (owner, 2026-10-24).
  override recorded = false;
  override throughDoor = true;

  constructor() {
    super("move", { to: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): MoveActionData[] {
    // Someone being pushed goes where their pusher goes (accommodate.ts).
    if (player.pushedBy !== undefined) return [];
    return (state.config.rooms[player.room] ?? []).filter((to) => !blockedDoor(state, player, to) && !isDoorBroken(state, player.room, to)).map((to) => ({ type: "move", to }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: MoveActionData): string | null {
    if (!(state.config.rooms[player.room] ?? []).includes(target.to)) return "not_adjacent";
    if (player.pushedBy !== undefined) return "being_pushed";
    // A broken door blocks everyone (#330); with a guardian in the room and your own door broken, you can't leave at all.
    if (isDoorBroken(state, player.room, target.to)) return "door_broken";
    if (blockedDoor(state, player, target.to)) return "guarded";
    // The price itself, not just the base check: a move can have a negative MP price (converting AP gives MP), so a
    // modifier lowering the AP could let a player with no AP move and gain MP; and a cap below one move's MP makes it
    // impossible, not unaffordable.
    return moveCost(movementRules(state, player), { ap: player.ap, mp: player.mp }) ? null : "cant_afford";
  }

  override getCost(state: Readonly<GameState>, player: Readonly<PlayerState>, target: MoveActionData): { ap: number; mp: number } {
    const rules = movementRules(state, player);
    const c = moveCost(rules, { ap: player.ap, mp: player.mp });
    // Unaffordable (a queued move repriced after the AP ran out): a nominal price; check() rejects it and it is dropped.
    if (!c) return { ap: rules.apPerConversion, mp: 0 };
    return { ap: c.ap, mp: player.mp - c.mpAfter };
  }

  override apply(state: GameState, player: PlayerState, target: MoveActionData, cost?: ActionCost): void {
    const from = player.room;
    const helper = wheelchairHelpers(state, player)[0];
    // Measured before `arrive` and `convertedAp` change the room, the helpers or item charges (#760).
    recordMoveSkillStats(state, player, cost);
    // Elusive (#762): a door a guardian or a guarding hostile would have closed without the skill.
    if (hasSkill(player, "escape") && blockedDoor(state, withoutSkill(player, "escape"), target.to)) recordStat(state, player, "skill_escape_guards_slipped");
    arrive(state, player, target.to, from);
    recordStat(state, player, "rooms_moved");
    if (helper) logPublic(state, from, "wheelchairHelped", { name: helper.character, target: player.character });
    logPublic(state, from, "left", { name: player.character, room: target.to });
    logPublic(state, target.to, "entered", { name: player.character, room: from });
    wheelAlong(state, player, from);
    enteredRoom(state, player, { attackWithHeldWeapon });
    enterRoom(state, player);
    // A move only costs AP when it converts AP into MP (getCost; no actionCost hook raises a move's AP).
    if (cost && cost.ap > 0) {
      convertedAp(state, player);
      recordStat(state, player, "ap_converted_to_mp", cost.ap);
    }
  }
}

/**
 * Sprinter's extra MP on this move's conversion, and the MP Hauler and Solid saved on it (#760), each measured with
 * `movementRules` on the holder without the skill. Both Hauler and Solid waive the heavy-item penalty, so each one's
 * saving is measured without either of them: a player with both counts it in both stats (owner, 2026-12-20).
 */
function recordMoveSkillStats(state: GameState, player: PlayerState, cost: ActionCost | undefined): void {
  const rules = movementRules(state, player);
  if (cost && cost.ap > 0 && hasSkill(player, "sprint")) {
    const mpBefore = player.mp + cost.mp; // the cost is already paid
    const without = movementRules(state, withoutSkill(player, "sprint"));
    const gained = clampedChange(mpBefore, rules.mpPerConversion, rules.mpCap) - clampedChange(mpBefore, without.mpPerConversion, without.mpCap);
    recordStat(state, player, "skill_sprint_mp_gained", gained);
  }
  const hauler = hasSkill(player, "hauler");
  const sturdy = hasSkill(player, "sturdy");
  if (!hauler && !sturdy) return;
  const saved = movementRules(state, withoutSkill(withoutSkill(player, "hauler"), "sturdy")).mpPerMove - rules.mpPerMove;
  if (hauler) recordStat(state, player, "skill_hauler_mp_saved", saved);
  if (sturdy) recordStat(state, player, "skill_sturdy_mp_saved", saved);
}

/** A guardian in the room (guard.ts) leaves a door to whoever came in by it; anyone who came another way has none. */
function blockedDoor(state: Readonly<GameState>, player: Readonly<PlayerState>, to: string): boolean {
  return isBlocked(state, player) && player.enteredFrom !== to;
}
