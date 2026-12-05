import { isWorking, itemsIn } from "../../items.ts";
import type { Modifier } from "../../modifiers.ts";
import { hasSkill } from "../../skills.ts";
import type { GameState, ItemState, PlayerState } from "../../types.ts";

/** The first working Antigrav Scooter with a charge left that the player carries, if any. */
function chargedScooter(state: Readonly<GameState>, player: Readonly<PlayerState>): ItemState | undefined {
  return itemsIn(state, { kind: "player", id: player.id }).find((i) => i.type === "scooter" && isWorking(i) && (i.charges ?? 0) > 0);
}

// Item "scooter", the Antigrav Scooter (owner, 2026-11-17): carried, working and charged, it adds
// `config.scooter.extraMpPerConversion` (2) MP to every AP-to-MP conversion and spends 1 charge on each. Once however
// many are carried (`ItemType.modifier.stacks` false), and not at all for Sprinter (no bonus, no charge spent).
// Starting charges and the per-cycle recharge, which reaches scooters anywhere, are in charges.ts.
export const scooter_item: Modifier = {
  movement: (rules, player, state) =>
    !hasSkill(player, "sprint") && chargedScooter(state, player)
      ? { ...rules, mpPerConversion: rules.mpPerConversion + state.config.scooter.extraMpPerConversion }
      : rules,
  // After the move's arrival (owner, 2026-12-05: fine that a scooter dropped on the way in keeps its charge).
  onConvert(next, player) {
    if (hasSkill(player, "sprint")) return;
    const scooter = chargedScooter(next, player);
    if (scooter) scooter.charges = scooter.charges! - 1;
  },
};
