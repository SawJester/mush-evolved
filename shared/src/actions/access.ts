import { Action, isString } from "./action.ts";
import { canAccessTerminal } from "../bios.ts";
import { EQUIPMENT_TYPES, isEquipmentEnabled } from "../equipment.ts";
import { logPublic } from "../log.ts";
import { beginPreoccupation } from "../preoccupation.ts";
import { occupy } from "../spot.ts";
import type { GameState, PlayerState } from "../types.ts";

export type AccessActionData = { type: "access"; equipment: string };

/**
 * Access a terminal in your room (2026-10-16). Free; gated by NERON's crew lock on `NERON_CORE` (projects) and
 * `RESEARCH_LAB` (research) to match eMush (owner, 2026-11-24). The client opens the terminal's window when the action
 * goes through.
 */
export class AccessAction extends Action<AccessActionData> {
  // Only opens the terminal's window, which the client does at once; the terminal's own actions are timed.
  override instant = true;

  // Left out of the action history (owner, 2026-10-24).
  override recorded = false;

  // Instant, but you go to the terminal: a Watchman stops watching (owner, 2026-12-25, #713).
  override get endsWatching(): boolean {
    return true;
  }

  constructor() {
    super("access", { equipment: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): AccessActionData[] {
    return (state.equipment[player.room] ?? [])
      .filter((equipment) => EQUIPMENT_TYPES[equipment.type]?.terminal && isEquipmentEnabled(state, equipment) && canAccessTerminal(state, player, equipment))
      .map((equipment) => ({ type: "access", equipment: equipment.id }));
  }

  // Ends what else you were busy with first (preoccupation.ts): no terminal can be used lying down (owner, 2026-12-02) or
  // in a wheelchair push (#861). Sits you at it, on a free chair if there is one, until you close its window (#192, spot.ts). Every
  // access is a public room log line naming the terminal, reopening one you're already at included (owner, 2026-11-27).
  override apply(next: GameState, player: PlayerState, target: AccessActionData): void {
    beginPreoccupation(next, player, "terminal");
    const equip = next.equipment[player.room]?.find((eq) => eq.id === target.equipment);
    if (equip) logPublic(next, player.room, "accessedTerminal", { name: player.character, equipment: equip.type });
    occupy(next, player, target.equipment);
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: AccessActionData): string | null {
    const equip = state.equipment[player.room]?.find((eq) => eq.id === target.equipment);
    if (!equip || !EQUIPMENT_TYPES[equip.type]?.terminal || !isEquipmentEnabled(state, equip)) return "cant_access";
    if (!canAccessTerminal(state, player, equip)) return "crew_lock";
    return null;
  }
}
