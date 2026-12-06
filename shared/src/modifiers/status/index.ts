import type { Modifier } from "../../modifiers.ts";
import { BUFF_MODIFIERS } from "./buffs/index.ts";
import { CURSE_MODIFIERS } from "./curse/index.ts";
import { DISEASE_MODIFIERS } from "./disease/index.ts";
import { DISORDER_MODIFIERS } from "./disorder/index.ts";
import { INJURY_MODIFIERS } from "./injury/index.ts";
import { lying_down } from "./lying_down.ts";

/**
 * Status modifiers: statuses like `lying_down` in this folder (with `shots.ts`, a helper diseases and injuries share),
 * and the diseases, disorders, curses, injuries and alien fruit buffs in their own folders, each registered in that folder's index.ts.
 * Spread into `MODIFIERS` (modifiers.ts).
 */
export const STATUS_MODIFIERS: Record<string, Modifier> = {
  lying_down,
  ...DISEASE_MODIFIERS,
  ...DISORDER_MODIFIERS,
  ...CURSE_MODIFIERS,
  ...INJURY_MODIFIERS,
  ...BUFF_MODIFIERS,
};
