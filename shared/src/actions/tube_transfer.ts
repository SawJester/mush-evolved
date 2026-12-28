import { Action, isString } from "./action.ts";
import { recordStat } from "../stats.ts";
import { ITEM_TYPES } from "../itemTypes.ts";
import { canReachItem, isWorking, itemParams } from "../items.ts";
import { logPublic } from "../log.ts";
import { rollInt } from "../rng.ts";
import type { GameState, ItemState, PlayerState } from "../types.ts";
import { INPUT_TUBE_ITEM, OUTPUT_TUBE_ITEM } from "../itemIds.ts";

export type TubeTransferActionData = { type: "tube_transfer"; item: string };

/** Why sending through the tube is disabled: no installed output tube exists aboard. */
export const NO_OUTPUT_TUBE = "no_output_tube";

/** Whether an installed, working input tube is in this room. Uninstalled or carried tubes do nothing. */
const hasInputTube = (state: Readonly<GameState>, room: string): boolean =>
  state.items.some((i) => i.type === INPUT_TUBE_ITEM && i.installed === true && isWorking(i) && i.at.kind === "room" && i.at.id === room);

/** Whether at least one installed, working output tube exists in a room. */
const hasOutputTube = (state: Readonly<GameState>): boolean =>
  state.items.some((i) => i.type === OUTPUT_TUBE_ITEM && i.installed === true && isWorking(i) && i.at.kind === "room");

/** What the tube accepts: anything the player can reach (floor or own inventory) except the tubes, and except what can't be dropped or taken. */
function sendable(state: Readonly<GameState>, player: Readonly<PlayerState>, item: Readonly<ItemState>): boolean {
  if (item.type === INPUT_TUBE_ITEM || item.type === OUTPUT_TUBE_ITEM) return false;
  const type = ITEM_TYPES[item.type];
  return type?.canDrop !== false && type?.canTake !== false && canReachItem(state, player, item);
}

/**
 * The pneumatic tube (owner, 2026-11-04; docs/plans/project-buffs.md, Fruit Mover). An item you can reach (on the floor
 * or carried) is sent from a room with an input tube to the floor of the room of an output tube, picked at random when
 * there are several. Output tubes that are carried don't count. With none, the item stays put and the action still
 * resolves, so nobody learns where output tubes are. Input and output tubes can't be sent. Free by default
 * (`tubeTransfer.cost.ap`). The sender's room sees the item go; the output room sees it arrive.
 */
export class TubeTransferAction extends Action<TubeTransferActionData> {
  constructor() {
    super("tube_transfer", { item: isString });
  }

  override getCost(state: Readonly<GameState>): { ap: number; mp: number } {
    return { ap: state.config.tubeTransfer.cost.ap, mp: 0 };
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): TubeTransferActionData[] {
    if (!hasInputTube(state, player.room)) return [];
    return state.items.filter((i) => sendable(state, player, i)).map((i) => ({ type: "tube_transfer", item: i.id }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: TubeTransferActionData): string | null {
    const item = state.items.find((i) => i.id === target.item);
    if (!item) return "no_such_item";
    if (!hasInputTube(state, player.room)) return "no_input_tube";
    if (!sendable(state, player, item)) return "cant_transfer";
    if (!hasOutputTube(state)) return NO_OUTPUT_TUBE;
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: TubeTransferActionData): void {
    const item = state.items.find((i) => i.id === target.item)!; // checked, so it exists
    logPublic(state, player.room, "tubeSent", { name: player.character, ...itemParams(state, item) });
    recordStat(state, player, "tube_transfers");
    const outputs = state.items.filter((i) => i.type === OUTPUT_TUBE_ITEM && i.installed === true && isWorking(i) && i.at.kind === "room");
    if (outputs.length === 0) return;
    const room = outputs[outputs.length === 1 ? 0 : rollInt(state, outputs.length)]!.at.id;
    state.items.splice(state.items.indexOf(item), 1);
    delete item.hiddenBy;
    item.at = { kind: "room", id: room };
    state.items.push(item);
    logPublic(state, room, "tubeArrived", itemParams(state, item));
  }
}
