import type { Modifier } from "../../modifiers.ts";

// The Expert Skill (owner, 2026-10-18): every action's success, dirt and injury chances times `config.expert.factor` (x1.2).
export const expert: Modifier = {
  skillStats: {
    oddsSuccess: "skill_expert_successes_gained",
    oddsDirty: "skill_expert_times_soiled",
    oddsInjury: "skill_expert_injuries_caused",
  },
  actionSucessRate: (chance, { state }) => chance * state.config.expert.factor,
  actionDirtRate: (chance, { state }) => chance * state.config.expert.factor,
  actionInjuryRate: (chance, { state }) => chance * state.config.expert.factor,
};
