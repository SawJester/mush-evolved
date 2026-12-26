// What the statements comparing two rooms share: picking the rooms.

import { daedalusRooms } from "../fire.ts";
import { rollInt } from "../rng.ts";
import type { GameState, LogParams, RoomId } from "../types.ts";

type Counts = Readonly<Record<RoomId, number>>;

/** Every pair of the Daedalus's rooms with different counts, the higher first. Never a tie (owner, 2026-12-26): "more in A than in B" with neither ahead would tell nothing. */
function unequalPairs(state: Readonly<GameState>, counts: Counts): [RoomId, RoomId][] {
  const rooms = daedalusRooms(state);
  const of = (room: RoomId) => counts[room] ?? 0;
  return rooms.flatMap((a) => rooms.filter((b) => of(a) > of(b)).map((b): [RoomId, RoomId] => [a, b]));
}

/** Whether any two rooms differ, so a comparison can be both true and false. `counts` is null in a game that was under way before they were kept. */
export const roomsDiffer = (state: Readonly<GameState>, counts: Counts | null): boolean => counts !== null && unequalPairs(state, counts).length > 0;

/** The two rooms of "more in `room` than in `other`": the higher count first if `truthful`, last if not. Needs `roomsDiffer`. */
export function compareRooms(state: GameState, counts: Counts, truthful: boolean): LogParams {
  const pairs = unequalPairs(state, counts);
  const [more, fewer] = pairs[rollInt(state, pairs.length)]!;
  return truthful ? { room: more, other: fewer } : { room: fewer, other: more };
}
