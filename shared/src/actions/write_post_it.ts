import { Action, isString } from "./action.ts";
import { canReachItem, produceItem } from "../items.ts";
import { POST_IT_BLOCK_ITEM, POST_IT_ITEM } from "../itemIds.ts";
import { logPublic } from "../log.ts";
import { recordStat } from "../stats.ts";
import type { GameState, PlayerState } from "../types.ts";

export type WritePostItActionData = { type: "write_post_it"; item: string; text: string };

/** Longest post-it, in characters and lines: the same as a joke or a chat message (moderation enforces it). */
export const MAX_POST_IT_LENGTH = 300;
export const MAX_POST_IT_LINES = 12;

/**
 * Write a post-it on a block of post-it notes (owner, 2026-12-02): free and unlimited, on a block you hold or that is
 * on your room's floor. The post-it (`POST_IT_ITEM`, carrying `ItemState.document` of kind `post_it`) goes into your
 * hands, or onto the floor if they are full. The room sees that a post-it was written, not what it says; anyone who
 * can see the post-it reads it on the client, like a document, and Tear destroys it.
 *
 * `text` is free text: the server moderates it before the action is queued (server/src/socialModeration.ts
 * `moderateActionText`), so the rules only cap its length. A candidate carries an empty text; the client asks for it.
 */
export class WritePostItAction extends Action<WritePostItActionData> {
  constructor() {
    super("write_post_it", { item: isString, text: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): WritePostItActionData[] {
    return state.items
      .filter((item) => item.type === POST_IT_BLOCK_ITEM && canReachItem(state, player, item))
      .map((item) => ({ type: "write_post_it", item: item.id, text: "" }));
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, action: WritePostItActionData): string | null {
    const block = state.items.find((i) => i.id === action.item);
    if (!block || block.type !== POST_IT_BLOCK_ITEM || !canReachItem(state, player, block)) return "no_such_item";
    if (action.text.length > MAX_POST_IT_LENGTH) return "post_it_invalid";
    return null;
  }

  override apply(state: GameState, player: PlayerState, action: WritePostItActionData): void {
    const { item } = produceItem(state, player, POST_IT_ITEM);
    item.document = { kind: "post_it", text: action.text };
    state.chatOutbox.texts.push({ kind: "post_it", id: item.id, writer: player.mind, cycle: state.cycle }); // for reports (#978)
    recordStat(state, player, "post_its_written");
    logPublic(state, player.room, "wrotePostIt", { name: player.character });
  }
}
