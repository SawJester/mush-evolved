import { dragFromBed } from "./bed.ts";
import type { GameState, PlayerState } from "./types.ts";
import { stopWatching } from "./watching.ts";

/**
 * What being attacked does to `victim` whoever did it, hit or miss: a player's attack (rules.ts `knockOffTarget`), a
 * hostile's, or a Space Rabies carrier's weapon or bite. It ends a Watchman's watching (owner, 2026-12-25, #713) and
 * drags them out of bed (owner, 2026-11-29), unless `staysInBed` (a bite; owner, 2026-12-07). Never call it for a covert
 * or private attack: either would give it away. Mutates a state the caller already cloned.
 */
export function wasAttacked(state: GameState, victim: PlayerState, { staysInBed = false }: { staysInBed?: boolean } = {}): void {
  stopWatching(victim);
  if (!staysInBed) dragFromBed(state, victim);
}
