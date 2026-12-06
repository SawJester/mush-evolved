import type { Modifier } from "../../modifiers.ts";
import { plastenite_armor_item } from "./plastenite_armor.ts";
import { insectoid_shell_item } from "./insectoid_shell.ts";
import { ncc_lens_item } from "./ncc_lens.ts";
import { oscilloscope_item } from "./oscilloscope.ts";
import { alien_can_opener_item, wrench_item } from "./repair_tool.ts";
import { scooter_item } from "./scooter.ts";
import { rolling_boulder_item } from "./rolling_boulder.ts";
import { sniper_helmet_item } from "./sniper_helmet.ts";

/**
 * Item modifiers: one file per item in this folder, registered here as `<itemType>_item` (`itemModifierId`). An
 * item type opts in with `ItemType.modifier` (itemTypes.ts); while a player carries a working one (or, for `where:
 * "floor"`, one lies on their room's floor), its hooks run like a skill's (`allModifierIds` in modifiers.ts), once however many are carried unless `modifier.stacks`.
 * Hooks that only see the player (`isMute`, `isDeaf`, `spokenText`, `cantCarryHeavy`, `takesWorstDamage`,
 * `oneShowerADay`, `compelledToBurn`) don't reach items.
 */
export const ITEM_MODIFIERS: Record<string, Modifier> = {
  alien_can_opener_item,
  insectoid_shell_item,
  ncc_lens_item,
  oscilloscope_item,
  plastenite_armor_item,
  rolling_boulder_item,
  scooter_item,
  sniper_helmet_item,
  wrench_item,
};
