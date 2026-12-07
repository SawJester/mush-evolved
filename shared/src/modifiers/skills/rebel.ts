import { REBEL_BLASTER_ITEM } from "../../itemIds.ts";
import { produceItem } from "../../items.ts";
import type { Modifier } from "../../modifiers.ts";

// Skill "rebel", per the owner 2026-12-07:
// - Spawns a Rebel Blaster (`REBEL_BLASTER_ITEM`) owned by the taker (`owner = player.id`), into the inventory or the
//   room floor if full. Only the owner can fire it (`actions/attack.ts`); anyone carrying it, working, has every
//   channel an iTrackie gives (chat.ts `chatChannels`).
// - Sees the next expedition sector (expeditions.ts `nextSectorFor`) and Divert (actions/divert.ts).
export const rebel: Modifier = {
  onPick: (next, player) => {
    produceItem(next, player, REBEL_BLASTER_ITEM).item.owner = player.id;
  },
};
