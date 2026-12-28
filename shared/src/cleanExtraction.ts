// Clean extraction (owner, 2026-12-27, #917): stacks the alpha Mush start with. Each makes one spore extraction clean
// (actions/extract_spore.ts). They belong to the mind, so a Transfer moves them (mind.ts), and a cure ends them.

import { rollShuffle, type HasRng } from "./rng.ts";
import { addStack } from "./statuses.ts";
import type { GameState } from "./types.ts";

/** The private status an alpha shows while they have stacks (`PlayerState.statusStacks`, statuses.ts). */
export const CLEAN_EXTRACTION = "clean_extraction";

/** The whole ship's stacks for this many humans and Mush: those of the highest `spores.cleanExtraction` step reached. */
export function cleanExtractionTotal(config: GameState["config"], humans: number, mush: number): number {
  if (mush <= 0) return 0;
  const reached = config.spores.cleanExtraction.filter((step) => humans / mush >= step.humansPerMush);
  return Math.max(0, ...reached.map((step) => step.stacks));
}

/**
 * At Mush selection: shares the ship's stacks evenly between the living alpha Mush; what can't be split goes to random
 * ones. Unclaimed bodies count for nothing, as in the choice of Mush. Silent: only the holder's own view shows them.
 * `rng` is the caller's own stream, so this never moves `state.rng`. Mutates a state the caller already cloned.
 */
export function grantCleanExtractions(state: GameState, rng: HasRng): void {
  const aboard = state.players.filter((p) => p.alive && !p.unclaimed);
  const mush = aboard.filter((p) => p.role === "mush");
  const alphas = mush.filter((p) => p.alpha);
  if (alphas.length === 0) return;
  const total = cleanExtractionTotal(state.config, aboard.length - mush.length, mush.length);
  const order = rollShuffle(rng, alphas);
  for (let i = 0; i < total; i++) addStack(order[i % order.length]!, CLEAN_EXTRACTION);
}
