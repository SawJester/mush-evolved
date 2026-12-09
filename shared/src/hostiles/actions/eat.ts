// Eat, the vermin's meal (owner, 2026-12-08; `vermin.eat`): a consumable (food, drink, drug or fruit) or a corpse on
// its room's floor that any player there could see. Free. The item is gone; whatever it was, the vermin gains 2 AP and
// 2 MP, capped at its max, and is Full for 4 cycles. A full vermin doesn't eat. Public room history.

import { HostileAction } from "./action.ts";
import { verminStats } from "./bite.ts";
import { CORPSE_ITEM } from "../../itemIds.ts";
import { ITEM_TYPES } from "../../itemTypes.ts";
import { removeItem } from "../../items.ts";
import { logPublic } from "../../log.ts";
import type { GameState, ItemState, RoomId } from "../../types.ts";
import { hostileWho, type HostileState } from "../hostile.ts";

export type EatHostileData = { type: "eat"; item: string };

/** Whether a vermin would eat this item: a consumable or a corpse. */
export function isVerminFood(item: Readonly<ItemState>): boolean {
  if (item.type === CORPSE_ITEM) return true;
  const t = ITEM_TYPES[item.type];
  return !!(t?.consume || t?.drug || t?.fruit);
}

/** The food on a room's floor that anyone there could see (not hidden, not private). */
export const foodIn = (state: Readonly<GameState>, room: RoomId): ItemState[] =>
  state.items.filter((i) => i.at.kind === "room" && i.at.id === room && i.hiddenBy === undefined && i.privateTo === undefined && isVerminFood(i));

class EatAction extends HostileAction<EatHostileData> {
  constructor() {
    super("eat");
  }

  override candidates(state: Readonly<GameState>, self: Readonly<HostileState>): EatHostileData[] {
    return self.full ? [] : foodIn(state, self.room).map((i) => ({ type: "eat", item: i.id }));
  }

  override cost(state: Readonly<GameState>, self: Readonly<HostileState>) {
    return { ap: verminStats(state, self).eat.cost.ap, mp: 0 };
  }

  override apply(state: GameState, self: HostileState, data: EatHostileData): void {
    const { gain, fullCycles } = verminStats(state, self).eat;
    const item = removeItem(state, data.item);
    self.ap = Math.min(self.maxAp, self.ap + gain.ap);
    self.mp = Math.min(self.maxMp, self.mp + gain.mp);
    self.full = fullCycles;
    logPublic(state, self.room, "hostileAte", { ...hostileWho(self), item: item.type });
  }
}

export const HOSTILE_EAT: HostileAction = new EatAction() as HostileAction;
