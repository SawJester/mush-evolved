import { TREE_POT_ITEM } from "../../itemIds.ts";
import { produceItem } from "../../items.ts";
import type { Modifier } from "../../modifiers.ts";

// Its graft head start (`config.greenThumb.graftHeadStart`, #438) is applied in actions/graft.ts.
// Skill "green_thumb" (the original's Main Verte; owner, 2026-11-01): when picked, `config.greenThumb.pots` = 2 empty
// hydropots (`tree_pot`), into the inventory, or on the room floor if the inventory is full. Picking it again through a
// skill book gives them again, as on the wiki.
// No log line (picking a skill writes none).
export const green_thumb: Modifier = {
  onPick: (next, player) => {
    for (let i = 0; i < next.config.greenThumb.pots; i++) produceItem(next, player, TREE_POT_ITEM);
  },
};
