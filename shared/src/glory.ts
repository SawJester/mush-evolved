// Glory (#354, #542; rules-design.md "Glory"): each mind's personal score, shown at the end. Cosmetic only. This file
// is the only place `PlayerState.glory` changes (tools/tests/glory/gloryWrites.test.ts): `grantGlory` adds a gain,
// `settleGlory` reveals the sealed ones when the game ends.
//
// Two ledgers (owner, 2026-11-28): `score` is the real score, earned from the receiver's current team's causes;
// `asHuman` earns every human cause whatever the role, so a Mush can quote a human figure in chat. A gain that
// would reveal hidden information is sealed: it reaches neither the score nor any view until the end.

import type { GameState, GloryCause, PlayerGlory, PlayerId, PlayerState } from "./types.ts";

/** A team-wide grant: `humans` reaches every living player (Mush on their human ledger only), `mush` the living Mush, `all` everyone living. */
export type GloryTeam = "humans" | "mush" | "all";

export function emptyGlory(): PlayerGlory {
  return { score: 0, asHuman: 0, byCause: {}, sealed: {} };
}

/**
 * Grants `cause`'s glory (`config.glory[cause]`) to one player or a team, counting only the living and claimed (and
 * the cause's `character`, if it has one). Does nothing outside play or during pre-selection. Sealed causes, or a
 * grant with `sealed`, wait in `sealed` until `settleGlory`. Mutates a state the caller already cloned.
 */
export function grantGlory(state: GameState, cause: GloryCause, target: PlayerId | GloryTeam, options?: { sealed?: boolean }): void {
  if (state.phase !== "playing" || state.preselection) return;
  const rule = state.config.glory[cause];
  const sealed = rule.sealed === true || options?.sealed === true;
  for (const p of receivers(state, target)) {
    if (rule.character !== undefined && p.character !== rule.character) continue;
    const glory = p.glory;
    // A `humans` grant reaches a Mush's human ledger only, never their real score.
    const teamMatches = rule.team === "both" || rule.team === p.role;
    if (teamMatches && (target !== "humans" || p.role === "human")) {
      if (sealed) add(glory.sealed, cause, rule.points);
      else {
        glory.score += rule.points;
        add(glory.byCause, cause, rule.points);
      }
    }
    // The human ledger: every unsealed human gain, whatever the role. Sealed gains never reach it.
    if (!sealed && rule.team !== "mush") glory.asHuman += rule.points;
  }
}

function receivers(state: GameState, target: PlayerId | GloryTeam): PlayerState[] {
  // `isUnclaimed` (preselection.ts) inlined: importing it would pull victory.ts, which imports this file, into a cycle.
  const living = state.players.filter((p) => p.alive && p.unclaimed !== true);
  switch (target) {
    case "humans":
    case "all":
      return living;
    case "mush":
      return living.filter((p) => p.role === "mush");
    default:
      return living.filter((p) => p.id === target);
  }
}

function add(tallies: Partial<Record<GloryCause, { n: number; points: number }>>, cause: GloryCause, points: number): void {
  const tally = (tallies[cause] ??= { n: 0, points: 0 });
  tally.n += 1;
  tally.points += points;
}

/**
 * Folds every player's sealed gains into `score` and `byCause` (marking them in `sealed` on the tally) and clears
 * them. Called once, from `endGame` (victory.ts). Mutates a state the caller already cloned.
 */
export function settleGlory(state: GameState): void {
  for (const p of state.players) {
    const glory = p.glory;
    for (const [cause, gain] of Object.entries(glory.sealed) as [GloryCause, { n: number; points: number }][]) {
      glory.score += gain.points;
      const tally = (glory.byCause[cause] ??= { n: 0, points: 0 });
      tally.n += gain.n;
      tally.points += gain.points;
      tally.sealed = (tally.sealed ?? 0) + gain.points;
    }
    glory.sealed = {};
  }
}
