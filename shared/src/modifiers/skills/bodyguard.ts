import type { Modifier } from "../../modifiers.ts";
import { recordStat } from "../../stats.ts";

// Bodyguard (owner, 2026-11-14 & 2026-11-24):
// - Guard costs `bodyguard.guardApDiscount` (1) AP less (free), never below 0.
// - While the bodyguard and their VIP are both alive in the same room, every aggressive action targeting the VIP
//   costs +2 AP, including by the bodyguard themselves.
export const bodyguard: Modifier = {
  skillStats: { othersApAdded: "skill_bodyguard_ap_surcharged" },
  actionCost: (cost, { action, state }) =>
    action.type === "guard" ? { ...cost, ap: Math.max(0, cost.ap - state.config.bodyguard.guardApDiscount) } : cost,
  roomActionCost: (cost, { state, action, tags, holder }) => {
    if (!tags.includes("aggressive")) return cost;
    const target = (action as { target?: unknown }).target;
    if (typeof target !== "string") return cost;
    const vip = state.players.find((p) => p.id === target);
    if (!vip || !vip.alive || vip.room !== holder.room || vip.protectedBy !== holder.id) return cost;
    return { ...cost, ap: cost.ap + state.config.bodyguard.aggressiveApSurcharge };
  },
  // #761: a cycle change with the VIP alive in the bodyguard's room.
  onCycle(next, player) {
    if (next.players.some((v) => v.alive && v.protectedBy === player.id && v.room === player.room)) recordStat(next, player, "skill_bodyguard_cycles_with_vip");
  },
};
