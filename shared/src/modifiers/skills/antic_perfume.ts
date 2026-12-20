import type { Modifier } from "../../modifiers.ts";
import { grantTimedBuff } from "../../statuses.ts";

// Skill "antic_perfume", confirmed 2026-10-16: each shower makes you immune to infection for
// `anticPerfume.immuneCycles` cycles, without shortening a longer active immunity (owner, 2026-12-17, #732).
export const antic_perfume: Modifier = {
  onShower(next, player) {
    grantTimedBuff(player, "immune", next.config.anticPerfume.immuneCycles);
  },
};
