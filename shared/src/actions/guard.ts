import { Action, IN_PRESELECTION } from "./action.ts";
import { logPublic } from "../log.ts";
import { hasSkill } from "../skills.ts";
import { addStatus, removeStatus } from "../statuses.ts";
import { recordStat } from "../stats.ts";
import type { ActionTag } from "./action.ts";
import type { GameState, PlayerState } from "../types.ts";

export type GuardActionData = { type: "guard" };
export type StopGuardingActionData = { type: "stop_guarding" };

export const GUARDIAN = "guardian";

/** Whether the player has the guardian status. */
export const isGuardian = (p: Readonly<PlayerState>): boolean => p.statuses.includes(GUARDIAN);

/**
 * Guard (owner, 2026-11-06): 1 AP, anyone, aggressive. Grants the `guardian` status, public to the room. While anyone
 * living in a room is a guardian, everyone else there can only leave by the door they came in through (`enteredFrom`);
 * someone who came in some other way (landing, waking from cryo, the start) can't leave by any door. A guardian is never
 * blocked by their own guarding, but two guardians in a room block each other (SawJester, 2027-01-02). Leaving, being
 * moved or dying ends the status (`arrive`, `board`, `killPlayer`).
 */
export class GuardAction extends Action<GuardActionData> {
  override tags: readonly ActionTag[] = ["aggressive"];

  constructor() {
    super("guard");
  }

  override getCandidates(_state: Readonly<GameState>, player: Readonly<PlayerState>): GuardActionData[] {
    return isGuardian(player) ? [] : [{ type: "guard" }];
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    if (state.preselection) return IN_PRESELECTION;
    return isGuardian(player) ? "already_guarding" : null;
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.guard.cost.ap, mp: 0 };
  }

  override apply(state: GameState, player: PlayerState): void {
    addStatus(player, GUARDIAN);
    recordStat(state, player, "guards_started");
    logPublic(state, player.room, "guarded", { name: player.character });
  }
}

/** Stops guarding (owner, 2026-11-06): free, and only for a guardian. */
export class StopGuardingAction extends Action<StopGuardingActionData> {
  constructor() {
    super("stop_guarding");
  }

  override getCandidates(_state: Readonly<GameState>, player: Readonly<PlayerState>): StopGuardingActionData[] {
    return isGuardian(player) ? [{ type: "stop_guarding" }] : [];
  }

  override validate(_state: Readonly<GameState>, player: Readonly<PlayerState>): string | null {
    return isGuardian(player) ? null : "not_guarding";
  }

  override apply(state: GameState, player: PlayerState): void {
    removeStatus(player, GUARDIAN);
    logPublic(state, player.room, "stoppedGuarding", { name: player.character });
  }
}

/**
 * Whether a living guardian other than `player` is in their room, so `player` may only leave by the door they came in by.
 * Guarding yourself doesn't exempt you (SawJester, 2027-01-02); the Escape (Sneak) skill does (owner, 2026-11-06). A hostile whose kind
 * `guards` (the pirate; owner, 2026-12-07) is always a guardian, but only for players (not other hostiles); it
 * holds back a player guardian too (owner, 2026-12-07); Escape still slips past it.
 */
/** A hostile's public statuses, floated over its head: `guardian` for a kind that `guards` (the pirate), as it holds players back. */
export function hostileStatuses(state: Readonly<Pick<GameState, "config">>, kind: string): string[] {
  return state.config.hostiles.kinds[kind]?.guards === true ? [GUARDIAN] : [];
}

export function isBlocked(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  if (hasSkill(player, "escape")) return false;
  if (state.hostiles.some((h) => h.room === player.room && state.config.hostiles.kinds[h.kind]?.guards === true)) return true;
  return state.players.some((o) => o.alive && o.id !== player.id && o.room === player.room && isGuardian(o));
}
