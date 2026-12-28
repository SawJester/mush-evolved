// Take, a hostile NPC's action (owner, 2026-12-06): picking up an item from its room's floor, only while no living player
// is there. Free (a player's Take is), but it is the turn's action. With no free slot it may first drop one item it holds
// (`drop`) to make room. Only items a player in the room could see and take: not hidden, `canTake`. Which
// ones it wants is its kind's choice (the pirate's order, ../pirate.ts). Public room history: "Pirate (Steve) drops the
// knife.", "Pirate (Steve) picks up the blaster." Only the pirate has it so far.

import { HostileAction } from "./action.ts";
import { giveHostileItem, hostileHasRoom, hostileItems } from "../../hostiles.ts";
import { itemParams } from "../../items.ts";
import { ITEM_TYPES } from "../../itemTypes.ts";
import { logPublic } from "../../log.ts";
import type { GameState, ItemState } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type TakeHostileData = { type: "take"; item: string; drop?: string };

/** The items on its room's floor it could take: seen by anyone (not hidden) and takeable. None with a living player there. */
export function takeableHere(state: Readonly<GameState>, self: Readonly<HostileState>): ItemState[] {
  if (state.players.some((p) => p.alive && p.room === self.room)) return [];
  return state.items.filter(
    (i) =>
      i.at.kind === "room" &&
      i.at.id === self.room &&
      i.hiddenBy === undefined &&
      ITEM_TYPES[i.type]?.canTake !== false,
  );
}

class TakeAction extends HostileAction<TakeHostileData> {
  constructor() {
    super("take");
  }

  /** Each item it could take; when it is full, each paired with each item it holds to drop first. */
  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): TakeHostileData[] {
    const floor = takeableHere(state, self);
    if (hostileHasRoom(state, self)) return floor.map((i) => ({ type: "take", item: i.id }));
    const held = hostileItems(state, self);
    return floor.flatMap((i) => held.map((d) => ({ type: "take" as const, item: i.id, drop: d.id })));
  }

  override apply(state: GameState, self: HostileState, data: TakeHostileData): void {
    if (data.drop !== undefined) {
      const dropped = state.items.find((i) => i.id === data.drop)!; // a candidate, so it is held
      dropped.at = { kind: "room", id: self.room };
      logPublic(state, self.room, "hostileDropped", { ...hostileWho(self), ...itemParams(state, dropped) });
    }
    const item = state.items.find((i) => i.id === data.item)!;
    if (giveHostileItem(state, self, item)) logPublic(state, self.room, "hostileTook", { ...hostileWho(self), ...itemParams(state, item) });
  }
}

export const HOSTILE_TAKE: HostileAction = new TakeAction() as HostileAction;
