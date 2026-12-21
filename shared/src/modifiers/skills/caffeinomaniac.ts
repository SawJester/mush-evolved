import { changeAP } from "../../adjustStats.ts";
import type { Modifier } from "../../modifiers.ts";
import { recordStat } from "../../stats.ts";

// Skill "caffeinomaniac", confirmed 2026-10-16: consuming a coffee gives `caffeinomaniac.ap` extra AP on top of the
// coffee's own, still capped at maxAp. Its NERON project bonus is in PROJECTS (projects.ts).
export const caffeinomaniac: Modifier = {
  onConsume(next, player, item) {
    if (item.type !== "coffee") return;
    recordStat(next, player, "skill_caffeinomaniac_ap_gained", changeAP(next, player, next.config.caffeinomaniac.ap));
  },
};
