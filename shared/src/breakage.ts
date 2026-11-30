// Broken equipment (owner, 2026-10-25, #184): which equipment can break, breaking it, and what broken equipment still
// does. Broken equipment does nothing: `Action.check` refuses every action on it but Repair and Examine, and
// `equipmentHere`, `hasCamera` and the turrets skip it. The exceptions the owner kept from the wiki: a broken oxygen
// tank leaks oxygen each cycle, a broken Com center cuts the link to Sol, and a broken turret shows 0 charges and
// gets its own back when repaired. Repairing is actions/repair.ts.

import { forgetReports } from "./reports.ts";
import { getUp } from "./actions/lie_down.ts";
import { pushChat } from "./chat.ts";
import { loseLink } from "./comms.ts";
import { GRAVITY_SIMULATOR, gravityLost } from "./gravity.ts";
import { isEquipmentEnabled } from "./equipment.ts";
import { INVERTEBRATE_SHELL_ITEM } from "./itemIds.ts";
import { ITEM_TYPES } from "./itemTypes.ts";
import { shellExplodes } from "./invertebrateShell.ts";
import { removeItem } from "./items.ts";
import { loseOxygen, PLASMA_SHIELD } from "./ship.ts";
import type { Equipment, GameState, ItemState, RoomId } from "./types.ts";

/** Whether equipment of this type can break: only types with a repair chance in `config.repair.chance`. */
export const isBreakable = (state: Readonly<GameState>, type: string): boolean => state.config.repair.chance[type] !== undefined;

/** The breakable equipment in a room that still works and is online. */
export const workingBreakable = (state: Readonly<GameState>, room: RoomId): Equipment[] =>
  (state.equipment[room] ?? []).filter((equipment) => !equipment.broken && isBreakable(state, equipment.type) && isEquipmentEnabled(state, equipment));

/**
 * Breaks a piece of equipment, if it can break, is online, and isn't broken yet. NERON names the equipment, not the room, in global
 * chat (owner, 2026-10-25) unless `announce` is false (sabotage is silent). Whoever lies on it gets up. Mutates a state the caller already cloned.
 */
export function breakEquipment(state: GameState, equipment: Equipment, announce = true): void {
  if (equipment.broken || !isBreakable(state, equipment.type) || !isEquipmentEnabled(state, equipment)) return;
  equipment.broken = true;
  forgetReports(state, { equipment: equipment.id }); // Broken again, it starts unreported (#444).
  for (const p of state.players) {
    if (p.lyingIn === equipment.id) getUp(p);
    if (p.hackedEquipment) {
      const rest = p.hackedEquipment.filter((id) => id !== equipment.id);
      if (rest.length === 0) delete p.hackedEquipment;
      else p.hackedEquipment = rest;
    }
  }
  if (equipment.type === "COM_CENTER") loseLink(state, 0, announce);
  if (equipment.type === GRAVITY_SIMULATOR) gravityLost(state);
  if (equipment.type === PLASMA_SHIELD) state.ship.plasmaShield = 0;
  if (announce) pushChat(state, "global", { from: null, isBot: false, text: "", system: { key: "equipmentBroken", params: { equipment: equipment.type } } });
}

/**
 * Breaks an item, if its type can break and it isn't broken yet: it is destroyed when its type says so
 * (`isDestroyedWhenBroken`), else flagged `broken`. An Invertebrate Shell then goes off (invertebrateShell.ts). `announce` posts NERON's `itemBroken` in global chat. Mutates a state the caller already cloned.
 */
export function breakItem(state: GameState, item: ItemState, announce = false): void {
  const type = ITEM_TYPES[item.type];
  // Gone already: a blast in the same loop (an Invertebrate Shell's, a grenade's) destroyed it.
  if (item.broken || !type?.canBreak || !state.items.some((i) => i.id === item.id)) return;
  if (type.isDestroyedWhenBroken) removeItem(state, item.id);
  else item.broken = true;
  // NERON names the item, not where it was or why, like an equipment breakdown.
  if (announce) pushChat(state, "global", { from: null, isBot: false, text: "", system: { key: "itemBroken", params: { item: item.type } } });
  if (item.type === INVERTEBRATE_SHELL_ITEM) shellExplodes(state, item);
}

/**
 * At each cycle change, after the fire: every green jelly (actions/green_jelly.ts) loses a cycle, and one at 0 breaks
 * its target. NERON announces only that it broke, as for any breakdown (owner, 2026-11-07). A target already broken
 * (or no longer breakable) just loses its jelly. Mutates a state the caller already cloned.
 */
export function jellyCycle(state: GameState): void {
  for (const equipment of Object.values(state.equipment).flat()) {
    if (equipment.jelly === undefined || --equipment.jelly > 0) continue;
    delete equipment.jelly;
    breakEquipment(state, equipment);
  }
  for (const item of [...state.items]) {
    if (item.jelly === undefined || --item.jelly > 0) continue;
    delete item.jelly;
    if (item.broken || !ITEM_TYPES[item.type]?.canBreak) continue;
    breakItem(state, item, true);
  }
}

/** At each cycle change: every broken oxygen tank leaks `config.repair.oxygenLeak` oxygen, unless Oxygenated ducts saved oxygen this cycle. */
export function leakOxygen(state: GameState, oxygenSaved = false): void {
  if (oxygenSaved) return;
  const leaking = Object.values(state.equipment).flat().filter((e) => e.type === "OXYGEN_TANK" && e.broken).length;
  loseOxygen(state, leaking * state.config.repair.oxygenLeak);
}
