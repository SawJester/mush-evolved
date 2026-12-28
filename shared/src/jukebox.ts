// The jukebox (BEAT_BOX project; owner, 2026-11-22): each cycle it plays the favourite song of one living player.

import { nextInt, type RngState, streamFor } from "./rng.ts";
import { seemsAlive } from "./helpers.ts";
import type { GameState, PlayerId, PlayerState } from "./types.ts";

/** The coming cycles, from the current one, whose songs Check the jukebox shows (its log line has a slot for each). */
export const PLAYLIST_OFFSETS = [1, 2, 3] as const;

/**
 * Whose song plays `offset` cycles from now (0: this cycle), or undefined with nobody alive. The pick is fixed per cycle
 * (as eMush seeds it with the cycles elapsed plus the offset), from `state.jukeboxSeed` rather than `state.rng`, so asking
 * never moves a shared roll. It draws from the living players in seat order (eMush also counts the dead), so a death
 * can change the songs to come, once it is known: until then the dead count as living (owner, 2026-12-27, #466).
 *
 * A full view (fullView.ts) has no seed, only whose song was playing (`jukeboxSong`): from one, this cycle's song is
 * that, and any other is undefined, as is every song of a frame recorded before 2026-12-25.
 */
export function songAt(
  state: Readonly<Pick<GameState, "players" | "cycle"> & { jukeboxSeed?: RngState; jukeboxSong?: PlayerId }>,
  offset = 0,
): Readonly<PlayerState> | undefined {
  if (state.jukeboxSeed === undefined) return offset === 0 ? state.players.find((p) => p.id === state.jukeboxSong) : undefined;
  const living = state.players.filter(seemsAlive);
  if (living.length === 0) return undefined;
  const [index] = nextInt(streamFor(state.jukeboxSeed, `cycle-${state.cycle + offset}`), living.length);
  return living[index];
}
