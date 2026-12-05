import type { Modifier } from "../../../modifiers.ts";
import { bad_luck_curse } from "./bad_luck_curse.ts";

/**
 * Curse modifiers (curses.ts): one file per curse in this folder, registered here under the curse's id and spread into
 * `MODIFIERS` via `STATUS_MODIFIERS` (../index.ts).
 */
export const CURSE_MODIFIERS: Record<string, Modifier> = {
  bad_luck_curse,
};
