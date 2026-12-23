import { peopleHere } from "../../actions/action.ts";
import { gainMorale } from "../../adjustStats.ts";
import type { Modifier } from "../../modifiers.ts";
import { hasSkill } from "../../skills.ts";
import { recordStat } from "../../stats.ts";
import { STATUS_NUMBERS } from "./numbers.ts";

// Confirmed 2026-10-11: +1 AP per cycle while in a bed. The lie_down action
// adds it; get_up, or any other timed action, removes it (performAction).
// Shrink (owner, 2026-10-26): +`shrink.lyingMorale` morale per cycle while a living
// Shrink other than yourself is in your room; several Shrinks don't stack. A private morale line
// for the recipient (gainMorale), nothing public (owner, 2026-10-27). The morale gained goes to each Shrink's skill stat
// (#761; several Shrinks each count it in full, like overlapping savings).
export const lying_down: Modifier = {
  // Hyperactive (Chao, owner 2026-11-08) can't rest: the bed gives them nothing.
  apPerCycle: (gain, player) => (player.modifiers.includes("hyperactive") ? gain : gain + STATUS_NUMBERS.lying_down.ap),
  onCycle(next, player) {
    const shrinks = peopleHere(next, player).filter((o) => hasSkill(o, "shrink"));
    if (shrinks.length === 0) return;
    const gained = gainMorale(next, player, next.config.shrink.lyingMorale);
    for (const o of shrinks) recordStat(next, next.players.find((q) => q.id === o.id)!, "skill_shrink_morale_generated", gained);
  },
};
