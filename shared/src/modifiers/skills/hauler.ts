import type { Modifier } from "../../modifiers.ts";

// Skill "hauler" (Hauler), owner 2026-12-08: +1 inventory slot and no heavy-item MP penalty.
export const hauler: Modifier = {
  inventorySlots: (slots, _player, state) => slots + state.config.hauler.extraInventorySlots,
  heavyMpPenalty: () => 0,
};
