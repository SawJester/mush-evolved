import type { Modifier } from "../../modifiers.ts";
import { careSkill } from "./careSkill.ts";

// Skill "first_aid" (Nurse), per the owner 2026-10-15: 2 care points each day (twice that when picked: `skillPicked`). Owner, 2026-11-17: surgery's
// success chance is multiplied by `surgery.nurseFactor`.
export const first_aid: Modifier = {
  skillStats: { pointsGranted: { heal: "skill_first_aid_points_granted" } },
  ...careSkill("nursePointsPerDay"),
  actionSucessRate: (chance, { action, state }) => (action.type === "surgery" ? chance * state.config.surgery.nurseFactor : chance),
};
