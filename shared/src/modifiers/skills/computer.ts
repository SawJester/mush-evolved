import type { Modifier } from "../../modifiers.ts";

// Skill "computer" (Computer Scientist), per the owner 2026-10-16: 2 Computer points each day (twice that when picked: `skillPicked`),
// held up to config.computer.capPoints. They pay for research (actions/research.ts), NERON projects
// (actions/project.ts, owner 2026-10-18), comms, planet analysis, and hack (actions/hack.ts); also doubles hack odds.
export const computer: Modifier = {
  skillStats: { pointsGranted: { comp: "skill_computer_points_granted" }, oddsSuccess: "skill_computer_hacks_gained" },
  computerPointsPerDay: (sum, _player, state) => sum + state.config.computer.pointsPerDay,
  actionSucessRate: (chance, { action, state }) => (action.type === "hack" ? chance * state.config.hack.computerFactor : chance),
};
