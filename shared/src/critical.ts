// Critical and supercritical items (#517; owner, 2026-11-28): items that must stay aboard the Daedalus. On leaving the
// ship's rooms (a patrol ship or Pasiphae takeoff, the Icarus's takeoff) a human leaves every critical item behind; a
// Mush chooses, all or nothing, whether to leave them (`leave`, the same lines as a human's) or keep them (`keep`).
// Supercritical items (the hacker kit) are left behind by everyone. A player who goes super inactive leaves both kinds
// in their room. Each item left gets a public "left behind" line in the room it lands in; after a takeoff the player
// also gets a private notice in the craft. Neither flag protects an item from breaking, sabotage or dismantling.

import { ITEM_TYPES } from "./itemTypes.ts";
import { itemsIn, namedItemParams } from "./items.ts";
import { logPrivate, logPublic } from "./log.ts";
import type { GameState, ItemState, PlayerState, RoomId } from "./types.ts";

/** A Mush's answer in the launch dialog. A human may only send `leave`; leaving the field out means `leave`. */
export type CriticalChoice = "leave" | "keep";

/** The field check for an action's optional `critical` choice. */
export const isCriticalChoice = (value: unknown): boolean => value === undefined || value === "leave" || value === "keep";

/** The `validate` code for a human sending `keep`. */
export const ONLY_MUSH_KEEP = "only_mush_keep";

/** Whether `player` may send this choice: `keep` is for a Mush only. */
export function criticalChoiceRefusal(player: Readonly<PlayerState>, choice: CriticalChoice | undefined): string | null {
  return choice === "keep" && player.role !== "mush" ? ONLY_MUSH_KEEP : null;
}

/** Critical or supercritical: the launch dialog shows when the player holds one. */
export function isCriticalItem(item: Readonly<Pick<ItemState, "type">>): boolean {
  const t = ITEM_TYPES[item.type];
  return t?.critical === true || t?.supercritical === true;
}

/** Supercritical: left behind even by a Mush who keeps the rest. */
export function isSupercriticalItem(item: Readonly<Pick<ItemState, "type">>): boolean {
  return ITEM_TYPES[item.type]?.supercritical === true;
}

/** The actions that leave the ship and so carry the launch dialog's choice (the Icarus's at boarding). */
const LAUNCH_ACTIONS: readonly string[] = ["takeoff", "board_icarus"];

/**
 * For the client: whether sending `action` must first open the launch dialog (a launch with no choice made yet, while
 * carrying a critical item). Cancelling the dialog sends nothing.
 */
export function needsLaunchChoice(action: Readonly<{ type: string; critical?: unknown }>, inventory: readonly Readonly<Pick<ItemState, "type">>[]): boolean {
  return LAUNCH_ACTIONS.includes(action.type) && action.critical === undefined && inventory.some(isCriticalItem);
}

/**
 * Leaves `player`'s critical items in `room`: all of them, or only the supercritical ones when `keep` (a Mush who chose
 * to keep them; the caller checked the role). One public line per item in `room`. Returns the items left. Mutates a
 * state the caller already cloned.
 */
export function leaveBehind(state: GameState, player: Readonly<PlayerState>, room: RoomId, keep: boolean): ItemState[] {
  const left = itemsIn(state, { kind: "player", id: player.id }).filter((i) => isSupercriticalItem(i) || (!keep && isCriticalItem(i)));
  for (const item of left) {
    delete item.hiddenBy;
    item.at = { kind: "room", id: room };
    logPublic(state, room, "leftBehind", { name: player.character, ...namedItemParams(item) });
  }
  return left;
}

/** The private notice, once the player is in the craft, for each item `leaveBehind` left in `room`. */
export function noticeLeftBehind(state: GameState, player: Readonly<PlayerState>, room: RoomId, left: readonly ItemState[]): void {
  for (const item of left) logPrivate(state, player.id, "youLeftBehind", { ...namedItemParams(item), room });
}
