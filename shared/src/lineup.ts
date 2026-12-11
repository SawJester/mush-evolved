// The ship's lineup: which characters it offers (owner, 2026-12-03). When a ship is created, each alternate character
// in `config.alternateCharacters` takes the place of the one it replaces with its own chance, rolled independently
// with the seeded RNG (Derek for Chao, Andie for Finola, 50% each). Players never choose it (owner, 2026-12-03): a
// multiplayer lobby draws the next ship's lineup before anyone picks (`drawLineup`), shows it, and the ship launches
// with it. Public: the lobby's picker shows it.

import { CHARACTERS, type CharacterId } from "./characters.ts";
import type { DeepReadonly, GameConfig } from "./types/config.ts";
import { nextFloat, nextInt, streamFor, type RngState } from "./rng.ts";

/** The characters that can be rolled in for another, by id. */
export function isAlternate(config: DeepReadonly<GameConfig>, id: CharacterId): boolean {
  return id in config.alternateCharacters;
}

/** The lineup with no alternate rolled in: every character that isn't an alternate. */
export function baseLineup(config: DeepReadonly<GameConfig>): CharacterId[] {
  return CHARACTERS.map((c) => c.id).filter((id) => !isAlternate(config, id));
}

/**
 * The lineup a new ship offers. `pinned` characters are already seated (a game created with its seats: single
 * player, tests), so a pair with one of them pinned keeps it without a roll. Pairs are rolled in the config's order.
 */
export function rollLineup(config: DeepReadonly<GameConfig>, rng: RngState, pinned: readonly CharacterId[] = []): CharacterId[] {
  const lineup = baseLineup(config);
  let state = rng;
  for (const [alternate, { replaces, chance }] of Object.entries(config.alternateCharacters)) {
    const i = lineup.indexOf(replaces as CharacterId);
    if (i < 0) continue;
    let swap: boolean;
    if (pinned.includes(alternate as CharacterId)) swap = true;
    else if (pinned.includes(replaces as CharacterId)) swap = false;
    else {
      const [value, next] = nextFloat(state);
      state = next;
      swap = value < chance;
    }
    if (swap) lineup[i] = alternate as CharacterId;
  }
  return CHARACTERS.map((c) => c.id).filter((id) => lineup.includes(id));
}

/** The character an alternate replaces, or the alternate that may replace a character: the other half of its pair. */
export function pairOf(config: DeepReadonly<Pick<GameConfig, "alternateCharacters">>, id: CharacterId): CharacterId | undefined {
  const entry = config.alternateCharacters[id];
  if (entry) return entry.replaces as CharacterId;
  const alternate = Object.entries(config.alternateCharacters).find(([, a]) => a.replaces === id);
  return alternate?.[0] as CharacterId | undefined;
}

/** A lineup drawn from `seed` alone, nobody aboard: what a lobby draws for its next ship. */
export function drawLineup(config: DeepReadonly<GameConfig>, seed: number): CharacterId[] {
  return rollLineup(config, streamFor(seed, "lineup"));
}

/** The lobby's Random pick (#576): the server boards the player as a free character it chooses. */
export const RANDOM_CHARACTER = "random";
/** What a joiner asks for: a character, or Random. */
export type CharacterChoice = CharacterId | typeof RANDOM_CHARACTER;

/**
 * A Random pick's character (#576): one of `free` (the characters nobody holds at boarding time, in the order given),
 * from `seed`. Undefined when none is free.
 */
export function randomFreeCharacter(free: readonly CharacterId[], seed: number): CharacterId | undefined {
  if (free.length === 0) return undefined;
  return free[nextInt(streamFor(seed, "random-character"), free.length)[0]];
}
