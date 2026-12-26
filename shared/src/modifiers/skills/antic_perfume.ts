import type { Modifier } from "../../modifiers.ts";
import { logPrivate } from "../../log.ts";
import { grantTimedBuff, hasImmunityTrait } from "../../statuses.ts";

// Skill "antic_perfume", confirmed 2026-10-16: each shower makes you immune to infection for
// `anticPerfume.immuneCycles` cycles, without shortening a longer active immunity (owner, 2026-12-17, #732).
// The holder is told when that gives them more immunity than they had (#868), never with the Immunity trait.
export const antic_perfume: Modifier = {
  onShower(next, player) {
    const before = player.statusCycles.immune ?? 0;
    grantTimedBuff(player, "immune", next.config.anticPerfume.immuneCycles);
    if ((player.statusCycles.immune ?? 0) > before && !hasImmunityTrait(player)) logPrivate(next, player.id, "anticPerfumeImmune", { skill: "antic_perfume" });
  },
};
