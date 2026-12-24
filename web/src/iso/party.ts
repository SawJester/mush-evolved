// People who go about together: someone who `follows` another (`Occupant.follows`) walks a cell behind them wherever
// they go, and through doors with them. Pure. Why they do (who pushes whose wheelchair) is GameView's to know.

import { walkPath } from "./placement.ts";
import type { Occupant } from "./scene.ts";

type Cell = { x: number; y: number };
type Person = Pick<Occupant, "id" | "follows">;

/** Whoever walks behind `id`, if anyone. */
export const followerOf = <P extends Person>(people: readonly P[], id: string | undefined): P | undefined => (id === undefined ? undefined : people.find((p) => p.follows === id));

/** Whoever `id` walks behind, if they're here. */
export function leaderOf<P extends Person>(people: readonly P[], id: string | undefined): P | undefined {
  const leader = people.find((p) => p.id === id)?.follows;
  return leader === undefined ? undefined : people.find((p) => p.id === leader);
}

/** Who goes where you go: whoever you walk behind, or whoever walks behind you. */
export function companionOf(people: readonly (Person & Pick<Occupant, "you">)[]): string | undefined {
  const me = people.find((p) => p.you)?.id;
  return (leaderOf(people, me) ?? followerOf(people, me))?.id;
}

/**
 * Sending a leader (now at `leader`) to `to`, with a follower at `follower`: the leader's way there, if there is one,
 * and `behind`, where the follower ends up. That is the cell before the last on the way, as useWalkers draws them
 * following, or where they are if the leader has no step to take.
 */
export function steer(cells: readonly Cell[], leader: Cell, follower: Cell, to: Cell): { path: Cell[] | undefined; behind: Cell } {
  const path = walkPath(cells, leader, to) ?? undefined;
  return { path, behind: (path && path.length > 1 && path[path.length - 2]) || follower };
}
