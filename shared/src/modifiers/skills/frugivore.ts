import { changeAP } from "../../adjustStats.ts";
import { isAlienFruitType } from "../../itemIds.ts";
import type { Modifier } from "../../modifiers.ts";
import { recordStat } from "../../stats.ts";

// Skill "frugivore", owner 2026-11-14: eating a banana gives `frugivore.bananaAp` extra AP and eating an alien
// fruit (graft hybrids included, #438) gives `frugivore.alienFruitAp` extra AP on top of the fruit's own, still capped at maxAp. Humans only
// (`consumedByMush` skips skill `onConsume` hooks).
export const frugivore: Modifier = {
  onConsume(next, player, item) {
    const bonus =
      item.type === "fruit_banana"
        ? next.config.frugivore.bananaAp
        : isAlienFruitType(item.type)
          ? next.config.frugivore.alienFruitAp
          : 0;
    if (bonus <= 0) return;
    recordStat(next, player, "skill_frugivore_ap_gained", changeAP(next, player, bonus));
  },
};
