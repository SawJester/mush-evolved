// Expo Plan (owner, 2026-12-18): a holder of U-turn, Traitor or Rebel picks, per skill, the sectors on which that
// skill's expedition action is used for them. Whenever one of those sectors becomes the next one of an expedition they
// are with (right after landing, after each sector, after a Divert, or when the plan is set), the action is done for
// them if it is legal and they can pay for it (`runExpoPlans` in expeditions.ts). A plan lasts until changed, across
// expeditions; it is private, and shown to its holder as a status per skill (`expoPlanStatuses`).
// The action that sets it is actions/expo_plan.ts.

import { PLANET_TAG_IDS, type PlanetTag } from "./planets.ts";
import { hasSkill } from "./skills.ts";
import type { Action, GameState, PlayerState } from "./types.ts";

/** The skills a plan can be made for, in the order their actions are tried, and the expedition action each uses. */
export const EXPO_PLAN_SKILLS = {
  fast_backward: "u_turn",
  traitor: "sabotage_expedition",
  rebel: "divert",
} as const;

export type ExpoPlanSkill = keyof typeof EXPO_PLAN_SKILLS;
export const EXPO_PLAN_SKILL_IDS = Object.keys(EXPO_PLAN_SKILLS) as ExpoPlanSkill[];

export const isExpoPlanSkill = (value: unknown): value is ExpoPlanSkill => typeof value === "string" && value in EXPO_PLAN_SKILLS;

/** A list of distinct sector tags (any tag a planet can have, Lost included). */
export const isSectorList = (value: unknown): value is PlanetTag[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string" && (PLANET_TAG_IDS as readonly string[]).includes(v)) && new Set(value).size === value.length;

/** The status id shown for a plan on `skill` (statuses.ts). */
export const expoPlanStatus = (skill: ExpoPlanSkill): string => `expo_plan_${skill}`;
export const EXPO_PLAN_STATUS_IDS: readonly string[] = EXPO_PLAN_SKILL_IDS.map(expoPlanStatus);

/** The skills `p` holds a plan for: the skill held and at least one sector picked. */
export const activeExpoPlans = (p: Readonly<PlayerState>): ExpoPlanSkill[] =>
  EXPO_PLAN_SKILL_IDS.filter((skill) => hasSkill(p, skill) && (p.expoPlans?.[skill]?.length ?? 0) > 0);

/** The holder's private plan statuses, one per active plan. */
export const expoPlanStatuses = (p: Readonly<PlayerState>): string[] => activeExpoPlans(p).map(expoPlanStatus);

/**
 * `performAction` (rules.ts), bound by rules.ts as it loads, as for the summons walk (actions/summon.ts): importing it
 * here would make an import cycle. A plan only runs inside an action or an expedition step, so it is bound by then.
 */
let perform: ((next: GameState, actor: PlayerState, action: Action) => boolean) | null = null;
export function bindExpoPerform(fn: (next: GameState, actor: PlayerState, action: Action) => boolean): void {
  perform = fn;
}

/** Does `skill`'s action for `p` through `performAction` (legality, cost, history, log). False if it was refused. */
export const performPlanned = (state: GameState, p: PlayerState, skill: ExpoPlanSkill): boolean => perform!(state, p, { type: EXPO_PLAN_SKILLS[skill] });
