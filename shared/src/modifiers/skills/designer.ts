import type { Modifier } from "../../modifiers.ts";

// Skill "designer" (the original's Conceptor; renamed by the owner, 2026-10-24): 2 Designer points each day (twice that when
// picked: `skillPicked`), held up to config.designer.capPoints. They pay for NERON projects only (actions/project.ts), unlike the
// more flexible Computer points. Its NERON project bonus is in PROJECTS (projects.ts).
export const designer: Modifier = {
  skillStats: { pointsGranted: { core: "skill_designer_points_granted" } },
  designerPointsPerDay: (sum, _player, state) => sum + state.config.designer.pointsPerDay,
};
