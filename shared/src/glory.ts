// Glory (#354, #542; rules-design.md "Glory"): each mind's personal score, shown at the end. Cosmetic only. This file
// is the only place `PlayerState.glory` changes (tools/tests/glory/gloryWrites.test.ts): `grantGlory` adds a gain,
// `settleGlory` reveals the sealed ones when the game ends, and `unsealDeathGlory` those of one death when it becomes known.
//
// Two ledgers (owner, 2026-11-28): `score` is the real score, earned from the receiver's current team's causes;
// `asHuman` earns every human cause whatever the role, so a Mush can quote a human figure in chat. A gain that
// would reveal hidden information is sealed: it reaches neither the score nor any view until the end, or, for a Mush's
// death nobody has announced, until that death becomes known (#464).

import { logPrivate } from "./log.ts";
import { rollShuffle } from "./rng.ts";
import type { GameState, GloryCause, PlayerGlory, PlayerId, PlayerState } from "./types.ts";

/** A team-wide grant: `humans` reaches every living player (Mush on their human ledger only), `mush` the living Mush, `all` everyone living. */
export type GloryTeam = "humans" | "mush" | "all";

export function emptyGlory(): PlayerGlory {
  return { score: 0, asHuman: 0, byCause: {}, sealed: {} };
}

/**
 * Grants `cause`'s glory (`config.glory[cause]`) to one player or a team, counting only the living and claimed (and
 * the cause's `character`, if it has one). Does nothing outside play or during pre-selection. Sealed causes, or a
 * grant with `sealed`, wait in `sealed` until `settleGlory`. `negate` grants the cause's points negated (the
 * Persecutor's −8). Mutates a state the caller already cloned.
 */
export function grantGlory(state: GameState, cause: GloryCause, target: PlayerId | GloryTeam, options?: { sealed?: boolean; negate?: boolean }): void {
  if (state.phase !== "playing" || state.preselection) return;
  const rule = state.config.glory[cause];
  for (const p of receivers(state, target)) {
    if (rule.character !== undefined && p.character !== rule.character) continue;
    // A `humans` grant reaches a Mush's human ledger only, never their real score.
    credit(state, p, cause, options?.negate === true ? -rule.points : rule.points, target !== "humans" || p.role === "human", rule.sealed === true || options?.sealed === true, rule.team);
  }
}

/**
 * Grants `cause` to whichever body `mind` (`PlayerState.mind`) plays now, as `grantGlory` does: nothing if that mind
 * is dead, and nothing on a Mush cause if it has been cured. For cascades, which follow the mind through a Transfer.
 */
export function grantGloryToMind(state: GameState, cause: GloryCause, mind: PlayerId | undefined): void {
  if (mind === undefined) return;
  // `bodyOf` (mind.ts) inlined, for the same import-cycle reason as `isUnclaimed` below.
  const body = state.players.find((p) => p.mind === mind);
  if (body) grantGlory(state, cause, body.id);
}

/**
 * Counts `lost` hull points toward `HULL_LOST` (owner, 2026-11-30, #541): every 10 lost over the game, whatever the
 * cause, splits its glory among the living Mush; repairs don't lower the count. Called wherever the hull drops.
 */
export function hullLostGlory(state: GameState, lost: number): void {
  if (lost <= 0) return;
  const before = Math.floor(state.hullLost / 10);
  state.hullLost += lost;
  for (let i = before; i < Math.floor(state.hullLost / 10); i++) grantGlorySplit(state, "HULL_LOST", state.players.filter((p) => p.role === "mush"));
}

/**
 * Splits `cause`'s points (`config.glory[cause].points`) as evenly as possible among the living, claimed `among`
 * whose role earns it (owner, 2026-11-30, #541). The leftover goes to `leftoverTo` if they are among them (the
 * converter, for a conversion); otherwise one point each to receivers picked with the seeded RNG (owner, 2026-12-02,
 * #543). Same play-only and sealing rules as `grantGlory`. Mutates a state the caller already cloned.
 */
export function grantGlorySplit(state: GameState, cause: GloryCause, among: readonly PlayerState[], leftoverTo?: PlayerState): void {
  if (state.phase !== "playing" || state.preselection) return;
  const rule = state.config.glory[cause];
  const team = among.filter((p) => p.alive && p.unclaimed !== true && (rule.team === "both" || rule.team === p.role) && (rule.character === undefined || p.character === rule.character));
  if (team.length === 0) return;
  const share = Math.floor(rule.points / team.length);
  const leftover = rule.points - share * team.length;
  const points = new Map(team.map((p) => [p, share]));
  if (leftover > 0) {
    const lucky = leftoverTo !== undefined && points.has(leftoverTo) ? Array<PlayerState>(leftover).fill(leftoverTo) : rollShuffle(state, team).slice(0, leftover);
    for (const p of lucky) points.set(p, points.get(p)! + 1);
  }
  for (const [p, n] of points) if (n > 0) credit(state, p, cause, n, true, rule.sealed === true, rule.team);
}

/** Adds `points` (negative for a loss) of `cause` to one player: the real score when `real` and their role earns the cause, and the human ledger for an unsealed human or both cause. Logs a private line for each unsealed real-score gain or loss, the per-cycle `CYCLE_HUMAN` included (owner, 2026-12-15; #549 had left it out) unless `config.statLogs` is off, as for the per-cycle AP and MP lines. */
function credit(state: GameState, p: PlayerState, cause: GloryCause, points: number, real: boolean, sealed: boolean, team: "human" | "mush" | "both"): void {
  const glory = p.glory;
  if (real && (team === "both" || team === p.role)) {
    if (sealed) add(glory.sealed, cause, points);
    else score(state, p, cause, points);
  }
  // The human ledger: every unsealed human gain, whatever the role. Sealed gains never reach it.
  if (!sealed && team !== "mush") glory.asHuman += points;
}

/** Adds `points` to the real score, with its private line. */
function score(state: GameState, p: PlayerState, cause: GloryCause, points: number): void {
  p.glory.score += points;
  add(p.glory.byCause, cause, points);
  if (points !== 0 && (cause !== "CYCLE_HUMAN" || state.config.statLogs)) logPrivate(state, p.id, points > 0 ? "gloryGained" : "gloryLost", { gloryCause: cause, points: Math.abs(points) });
}

/**
 * Grants `cause` (a human cause) for the death of the Mush `dead`, as `grantGlory` does, but sealed, and noted on `dead`
 * so `unsealDeathGlory` can release exactly this death's glory. A Mush receiver gets nothing yet, only the note: their
 * human ledger gains with the others' scores. Mutates a state the caller already cloned.
 */
export function grantDeathGlory(state: GameState, dead: PlayerState, cause: GloryCause, target: PlayerId | GloryTeam): void {
  if (state.phase !== "playing" || state.preselection) return;
  const rule = state.config.glory[cause];
  for (const p of receivers(state, target)) {
    if (rule.character !== undefined && p.character !== rule.character) continue;
    const real = rule.team === "both" || rule.team === p.role;
    if (real) add(p.glory.sealed, cause, rule.points);
    (dead.pendingDeathGlory ??= []).push({ mind: p.mind, cause, points: rule.points, real });
  }
}

/**
 * `dead`'s death became known (#464): its sealed glory reaches each earner's score and human ledger, on whichever body
 * their mind plays now, even if they converted or died since. Does nothing once `settleGlory` has settled it. Mutates a
 * state the caller already cloned.
 */
export function unsealDeathGlory(state: GameState, dead: PlayerState): void {
  const pending = dead.pendingDeathGlory ?? [];
  delete dead.pendingDeathGlory;
  for (const { mind, cause, points, real } of pending) {
    const p = state.players.find((o) => o.mind === mind);
    if (!p) continue;
    if (real) {
      const sealed = p.glory.sealed[cause];
      if (sealed) {
        sealed.n -= 1;
        sealed.points -= points;
        if (sealed.n <= 0) delete p.glory.sealed[cause];
      }
      score(state, p, cause, points);
    }
    if (state.config.glory[cause].team !== "mush") p.glory.asHuman += points;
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
    delete p.pendingDeathGlory; // the earners' `sealed` holds it, folded in here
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
