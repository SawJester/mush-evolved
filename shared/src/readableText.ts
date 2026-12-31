// The joke or post-it a player reports (#978): found only if they can read it now, so a report can't probe for others.

import type { ReportedText } from "./playerReports.ts";
import type { GameState, ItemId, PlayerState } from "./types.ts";
import { seatViewFor } from "./view.ts";

/** A joke by the id of the log line that told it, or a post-it by its item. */
export type ReadableText = { kind: "joke"; line: number; text: string } | { kind: "post_it"; item: ItemId; text: string };

/**
 * The joke in `body`'s log, or the post-it `body` can see, that `target` names; null for anything else, a blank post-it
 * included. Only while the game runs. Server only: `line` is never sent.
 */
export function readableText(state: GameState, body: Readonly<PlayerState>, target: ReportedText): ReadableText | null {
  if (state.phase !== "playing") return null;
  const view = seatViewFor(state, body.id);
  if (target.targetKind === "joke") {
    if (target.body !== body.id) return null;
    // Room lines count their `seq` apart, so only a private one is meant.
    const line = view.log.find((l) => l.key === "heardJoke" && l.visibleTo !== "all" && l.seq === target.seq);
    const text = line?.params?.text;
    return line && typeof text === "string" ? { kind: "joke", line: line.id, text } : null;
  }
  const item = [...view.inventory, ...view.roomItems, ...(view.watching?.roomItems ?? [])].find((i) => i.id === target.item);
  if (item?.document?.kind !== "post_it" || item.document.text === "") return null;
  return { kind: "post_it", item: item.id, text: item.document.text };
}
