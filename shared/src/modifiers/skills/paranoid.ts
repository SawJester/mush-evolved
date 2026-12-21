import { produceItem } from "../../items.ts";
import type { Modifier } from "../../modifiers.ts";

// Skill "paranoid" (the original's Paranoïaque), per the owner 2026-10-27: when picked, one extra `camera` item
// (the original gives two; the owner chose one), into the inventory, or on the room floor if the inventory is full.
// Installing and uninstalling cameras (not pneumatic tubes, owner 2026-12-05) is free for them (`actionCost`), and no log line (picking a skill writes none).
export const paranoid: Modifier = {
  skillStats: { apSaved: "skill_paranoid_ap_saved" },
  actionCost: (cost, { action, state }) => {
    const isCamera =
      (action.type === "install" && state.items.find((i) => i.id === action.item)?.type === "camera") ||
      (action.type === "uninstall" && "equipment" in action);
    return isCamera ? { ...cost, ap: 0 } : cost;
  },
  onPick: (next, player) => {
    for (let i = 0; i < next.config.paranoid.cameras; i++) produceItem(next, player, "camera");
  },
};
