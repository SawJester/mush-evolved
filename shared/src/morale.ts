// Morale at 0 (owner, 2026-11-11). A living player at 0 morale is Hopeless (`isHopeless`, a private status, Mush
// included); any morale gain ends it. When a cycle ends, every human still Hopeless dies, all at once (each death
// charges every living player via `killPlayer`). A Mush never dies of it. Resolving at the cycle's end rather than at
// once means a death's morale cost can only push others to 0 for the next cycle, so a chain moves one cycle at a time
// and leaves room to respond. The check runs at the end of the cycle change (owner, 2026-12-06): it takes only the
// humans already Hopeless when the cycle ended (`hopelessAtCycleEnd`) and still Hopeless after the cycle change's other
// steps, so a morale gain at the cycle change (a Shrink beside your bed) saves them, and anyone the cycle change itself
// takes to 0 still gets the next cycle. Self-sacrifice (`abnegation`; owner, 2026-12-01) replaces that death with a loss of
// `config.abnegation.hpPerCycle` HP each cycle end (cause `depression` if it kills), with a private line.

import { shipInvincible } from "./cheats.ts";
import { damage, killPlayer } from "./death.ts";
import { logPrivate } from "./log.ts";
import { hasSkill } from "./skills.ts";
import { recordStat } from "./stats.ts";
import { isHopeless } from "./statuses.ts";
import type { GameState, PlayerId } from "./types.ts";

/** The humans Hopeless as a cycle ends, before the cycle change runs: the only ones `hopelessCycle` may take. */
export function hopelessAtCycleEnd(state: Readonly<GameState>): PlayerId[] {
  return state.players.filter((p) => p.role === "human" && isHopeless(p)).map((p) => p.id);
}

/**
 * Kills those of `candidates` (from `hopelessAtCycleEnd`) still Hopeless humans after the cycle change, or takes HP
 * from those with Self-sacrifice. Mutates a state the caller already cloned.
 */
export function hopelessCycle(state: GameState, candidates: readonly PlayerId[]): void {
  if (shipInvincible(state) || state.phase !== "playing") return;
  const hopeless = state.players.filter((p) => candidates.includes(p.id) && p.role === "human" && isHopeless(p) && !p.cheats.includes("infiniteMorale"));
  const enduring = hopeless.filter((p) => hasSkill(p, "abnegation"));
  for (const p of hopeless) if (!enduring.includes(p)) killPlayer(state, p, "depression");
  for (const p of enduring) {
    if (!p.alive) continue;
    logPrivate(state, p.id, "selfSacrificeHpLoss", {});
    damage(state, p, state.config.abnegation.hpPerCycle, "depression");
    // #761: a death the skill put off, unless the HP loss killed them anyway.
    if (p.alive) recordStat(state, p, "skill_abnegation_deaths_avoided");
  }
}
