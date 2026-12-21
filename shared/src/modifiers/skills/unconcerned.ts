import type { Modifier } from "../../modifiers.ts";
import { hasSkill } from "../../skills.ts";
import type { GameState, PlayerState, RoomId } from "../../types.ts";

/** The private status an Independent holder shows while they have stacks (derived from `independentStacks`, statuses.ts). */
export const INDEPENDENT = "independent";

// Independent (skill id `unconcerned`, Raluca; owner, 2026-12-11). A cycle change the holder reaches without having been
// in the same room as another living player since the last one gives a stack (`PlayerState.independentStacks`, shown
// as a count on the private `independent` status). Each stack multiplies the success chance of the holder's next action
// with a chance below 100% by `independent.successFactor`, compounded (capped at 99% like every chance). The first such
// action that succeeds ends every stack; a failure keeps them. Being in a room with another living player (anyone
// entering, the holder entering, or still sharing one at the cycle change) ends every stack at once and blocks the next.
// `PlayerState.metThisCycle` remembers an encounter until the cycle change.
export const unconcerned: Modifier = {
  skillStats: { oddsSuccess: "skill_unconcerned_successes_gained" },
  actionSucessRate: (chance, { state, actor }) => chance * state.config.independent.successFactor ** independentStacks(actor),
  onPick(next, player) {
    if (hasCompany(next, player)) meet(player);
  },
  onCycle(next, player) {
    if (!player.metThisCycle && !hasCompany(next, player)) player.independentStacks = independentStacks(player) + 1;
    delete player.metThisCycle;
    if (hasCompany(next, player)) meet(player);
  },
};

/** The holder's stacks: 0 when they have none. */
export function independentStacks(player: Readonly<PlayerState>): number {
  return player.independentStacks ?? 0;
}

const hasCompany = (state: Readonly<GameState>, p: Readonly<PlayerState>): boolean =>
  state.players.some((o) => o.id !== p.id && o.alive && o.room === p.room);

function meet(player: PlayerState): void {
  player.metThisCycle = true;
  delete player.independentStacks;
}

/**
 * Every living Independent holder in `room` who shares it with another living player has met someone: their stacks
 * end. Called by `setRoom` (spot.ts) for the room a player leaves and the one they enter, which every room change
 * goes through. Mutates a state the caller already cloned.
 */
export function independentMeet(state: GameState, room: RoomId): void {
  const here = state.players.filter((p) => p.alive && p.room === room);
  if (here.length < 2) return;
  for (const p of here) if (hasSkill(p, "unconcerned")) meet(p);
}

/** An action with a chance below 100% by `player` succeeded: every Independent stack is used up. */
export function independentSucceeded(player: PlayerState): void {
  delete player.independentStacks;
}
