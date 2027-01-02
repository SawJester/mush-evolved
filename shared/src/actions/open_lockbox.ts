import { Action, type ActionCost, NO_SPACE, isString } from "./action.ts";
import { LOCKBOX_ITEM } from "../itemIds.ts";
import { canReachItem, capacity, itemsIn, produceItem, removeItem } from "../items.ts";
import { logPublic } from "../log.ts";
import type { Container, GameState, ItemState, PlayerState } from "../types.ts";

export type OpenLockboxActionData = { type: "open_lockbox"; item: string };

/**
 * Open a lockbox, carried or in the room (owner, 2027-01-01, #989): `lockbox.cost.ap` AP (0), and one of its capsules
 * goes to your inventory. Public. Like taking a capsule from a tank, it needs a free slot, unless it empties a carried
 * lockbox: the empty box disappears, which frees its own.
 */
export class OpenLockboxAction extends Action<OpenLockboxActionData> {
  constructor() {
    super("open_lockbox", { item: isString });
  }

  override getCost(state: Readonly<GameState>): ActionCost {
    return { ap: state.config.lockbox.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): OpenLockboxActionData[] {
    return state.items.filter((item) => openable(state, player, item)).map((item) => ({ type: "open_lockbox", item: item.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: OpenLockboxActionData): string | null {
    const item = state.items.find((i) => i.id === target.item);
    if (!item) return "no_such_item";
    if (!openable(state, player, item)) return "cant_open";
    const mine: Container = { kind: "player", id: player.id };
    const freesItsSlot = item.at.kind === "player" && item.charges === 1;
    const occupiedAfter = itemsIn(state, mine).length - (freesItsSlot ? 1 : 0);
    return occupiedAfter < capacity(state, mine) ? null : NO_SPACE;
  }

  override apply(state: GameState, player: PlayerState, target: OpenLockboxActionData): void {
    const box = state.items.find((i) => i.id === target.item)!; // checked, so it exists
    const capsule = box.holds!;
    box.charges = box.charges! - 1;
    // Before the capsule is made, so a carried box's slot is free for it.
    if (box.charges <= 0) removeItem(state, box.id);
    produceItem(state, player, capsule);
    logPublic(state, player.room, "lockboxOpened", { name: player.character, item: capsule });
  }
}

const openable = (state: Readonly<GameState>, player: Readonly<PlayerState>, item: Readonly<ItemState>): boolean =>
  item.type === LOCKBOX_ITEM && item.holds !== undefined && (item.charges ?? 0) > 0 && canReachItem(state, player, item);
