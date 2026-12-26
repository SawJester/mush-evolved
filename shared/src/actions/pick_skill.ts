import { Action, type ActionVisibility } from "./action.ts";
import { skillPicked } from "../modifiers.ts";
import {
  CHARACTER_SKILLS,
  MUSH_SKILL_SLOTS,
  PICKABLE_MUSH_SKILLS,
  SKILLS,
  SKILL_SLOTS,
  hasSkill,
  isDisabledMushSkill,
  isInnateMushSkill,
  isMushSkill,
  isSkill,
  type SkillId,
} from "../skills.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type PickSkillActionData = { type: "pick_skill"; skill: string };

const isAnySkill = (value: unknown): boolean => isSkill(value) || isMushSkill(value);

/**
 * Pick a skill (confirmed 2026-10-15): free, permanent, any time there is an empty slot (SKILL_SLOTS), one
 * of each skill, only from the character's own list (CHARACTER_SKILLS, owner 2026-10-25; the `anySkill` cheat
 * offers them all). No log line. A Mush also picks Mush skills this way, into their own slots (MUSH_SKILL_SLOTS;
 * owner, 2026-10-24); the skill id says which slots it goes in. Private, so roommates never see a busy bar for it:
 * a Mush picking a Mush skill must not be publicized (owner, 2026-10-24).
 */
export class PickSkillAction extends Action<PickSkillActionData> {
  // Allowed on a planet (owner, 2026-12-01; action.ts `refusedOnPlanet`).
  override allowedOnPlanet = true;

  override visibility: ActionVisibility = "private";

  // Choosing a skill isn't something your character does, so not in the action history.
  override recorded = false;

  // Nor does it take a Watchman off their camera (owner, 2026-12-25, #713).
  override get endsWatching(): boolean {
    return false;
  }

  constructor() {
    super("pick_skill", { skill: isAnySkill });
  }

  override getCandidates(_state: Readonly<GameState>, player: Readonly<PlayerState>): PickSkillActionData[] {
    const mush = player.role === "mush" ? PICKABLE_MUSH_SKILLS : [];
    return [...pickable(player), ...mush].filter((s) => !hasSkill(player, s) && !spent(player, s)).map((skill) => ({ type: "pick_skill", skill }));
  }

  override validate(_state: Readonly<GameState>, player: Readonly<PlayerState>, target: PickSkillActionData): string | null {
    if (isMushSkill(target.skill)) {
      if (player.role !== "mush") return "not_mush";
      if (isInnateMushSkill(target.skill) || hasSkill(player, target.skill)) return "have_skill";
      if (isDisabledMushSkill(target.skill)) return "skill_disabled";
      return player.mushSkills.filter((s) => !isInnateMushSkill(s)).length < MUSH_SKILL_SLOTS ? null : "no_free_slot";
    }
    if (!isSkill(target.skill)) return "no_such_skill";
    if (hasSkill(player, target.skill)) return "have_skill";
    if (spent(player, target.skill)) return "already_used";
    if (!pickable(player).includes(target.skill)) return "not_your_skill";
    return player.skills.length < SKILL_SLOTS ? null : "no_free_slot";
  }

  override apply(state: GameState, player: PlayerState, target: PickSkillActionData): void {
    if (isMushSkill(target.skill)) player.mushSkills.push(target.skill);
    else player.skills.push(target.skill as SkillId);
    skillPicked(state, player, target.skill);
    recordStat(state, player, "skills_picked");
  }
}

/** The human skills this player may pick: their character's list, or every one with the `anySkill` cheat. */
function pickable(player: Readonly<PlayerState>): readonly SkillId[] {
  return player.cheats.includes("anySkill") ? SKILLS : CHARACTER_SKILLS[player.character];
}

/** Apprentice gives way to the skill it copied (apprenticeship.ts), and can't be picked again. */
const spent = (player: Readonly<PlayerState>, skill: string): boolean => skill === "apprentice" && !!player.apprenticeUsed;
