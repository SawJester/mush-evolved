import type { Modifier } from "../../modifiers.ts";

// Skill "polymath" (Polymathe), per the owner 2026-10-25: 2 more private channels, 1 Computer point a day (twice that when
// picked: `skillPicked`, which caps it after the bonus below) and room for 2 more. The original's -10% on every action attempt is not built.
export const polymath: Modifier = {
  skillStats: { pointsGranted: { comp: "skill_polymath_points_granted" } },
  channelLimit: (limit, _player, state) => limit + state.config.polymath.channels,
  computerPointsPerDay: (sum, _player, state) => sum + state.config.polymath.computerPointsPerDay,
  computerPointsCap: (cap, _player, state) => cap + state.config.polymath.computerCapBonus,
};
