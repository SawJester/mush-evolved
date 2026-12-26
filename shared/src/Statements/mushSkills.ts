// What the statements about Mush skills share: which skills they may name, and how one is chosen.

import { rollInt } from "../rng.ts";
import { PICKABLE_MUSH_SKILLS } from "../skills.ts";
import type { GameState } from "../types.ts";

/** The pickable Mush skills that at least one living Mush has selected (`held`), or that none has. Never Fertile, which every Mush has, nor a disabled one. */
function skills(state: Readonly<GameState>, held: boolean): string[] {
  const selected = new Set(state.players.filter((p) => p.alive && p.role === "mush").flatMap((p) => p.mushSkills));
  return PICKABLE_MUSH_SKILLS.filter((s) => selected.has(s) === held);
}

/** Whether there is a skill of each kind, so a statement about one can be both true and false. */
export const anySkillSelected = (state: Readonly<GameState>): boolean => skills(state, true).length > 0 && skills(state, false).length > 0;

/** A skill a living Mush has selected (`held`) or none has, never `avoid`; null if there is none. */
export function pickMushSkill(state: GameState, held: boolean, avoid: unknown): string | null {
  const pool = skills(state, held).filter((s) => s !== avoid);
  return pool.length === 0 ? null : pool[rollInt(state, pool.length)]!;
}
