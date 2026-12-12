// ---- Chat export (#701) ---------------------------------------------------------
// One channel, everything the seat could read in it by paging back now, oldest first, in one answer: the access rules
// are `chatPageView`'s, page by page (`readableFrom` and its start, `heardBy`, ticks drawn in, no `id`). Pure: the
// server reads the stored pages `chatExportPages` names and hands them to `chatExportView`, which checks access again
// on the state it is built from, so a Transfer, a channel left or a hack ended during the reads can't leak a line.
//
// An export is never an input: nothing is recorded and no view changes. Every refusal (a channel the seat can't read,
// one never begun, one with nothing readable yet) is the same null.

import { CHAT_PAGE, chatPageKey, chatPageOf } from "./chat.ts";
import { chatSearchSources } from "./chatSearch.ts";
import { findPlayer } from "./helpers.ts";
import { chatPageView } from "./rules.ts";
import type { ChannelId, ChatLine, ChatMessage, GameState, PlayerId } from "./types.ts";

/** One page an export reads, and whether it is stored (else it is held in the state). */
export interface ChatExportPage {
  page: number;
  stored: boolean;
}

/**
 * The pages of `channel` that `playerId` may read now, oldest first, or null for every refusal: from the page of the
 * first readable message (a Radio Piracy hack's start, `chatSearchSources`) to the last readable one.
 */
export function chatExportPages(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId): ChatExportPage[] | null {
  const body = findPlayer(state, playerId);
  const source = body && chatSearchSources(state, body).find((s) => s.channel === channel);
  return source ? [...source.pages].reverse() : null;
}

/**
 * The stored pages `chatExportView` still needs for `playerId` now: every stored page of `channel` they may read that
 * isn't in `have`. The server reads these, then asks again, since pages may seal while it reads.
 */
export function chatExportWanted(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, have: ReadonlyMap<number, readonly ChatMessage[]>): number[] {
  return (chatExportPages(state, playerId, channel) ?? []).filter((p) => p.stored && !have.has(p.page)).map((p) => p.page);
}

/**
 * The whole channel as `playerId` may read it now, oldest first, or null for every refusal. `have` has the stored
 * pages read before (`chatExportWanted`), or full pages copied from the state when the reads began
 * (`chatExportHeld`), so a page that sealed meanwhile is neither lost nor read twice. A page held in the state now is
 * read from the state. A stored page missing from `have` reads as empty (the server logs it), so one lost page
 * doesn't refuse the rest.
 */
export function chatExportView(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, have: ReadonlyMap<number, readonly ChatMessage[]>): ChatLine[] | null {
  const pages = chatExportPages(state, playerId, channel);
  if (!pages) return null;
  const lines: ChatLine[] = [];
  for (const { page } of pages) {
    const view = chatPageView(state, playerId, channel, page, have.get(page) ?? []);
    if (!view) return null;
    lines.push(...view);
  }
  return lines;
}

/**
 * The full pages of `channel` held in the state now, copied, by page: a start for `chatExportView`'s `have`, so a full
 * page that seals during the reads needn't be read. The open page is left out: it may grow and seal meanwhile, and
 * is then read from storage.
 */
export function chatExportHeld(state: Readonly<GameState>, channel: ChannelId): Map<number, ChatMessage[]> {
  const held = new Map<number, ChatMessage[]>();
  for (const m of state.chat) {
    if (m.channel !== channel) continue;
    const page = chatPageOf(m.seq);
    const list = held.get(page) ?? [];
    list.push({ ...m });
    held.set(page, list);
  }
  for (const [page, list] of held) if (list.length < CHAT_PAGE) held.delete(page);
  return held;
}

/** A whole export at once, reading stored pages with `read` (keyed by `chatPageKey`): for tests and a replay (#606). */
export function exportChatNow(state: Readonly<GameState>, playerId: PlayerId, channel: ChannelId, read: (key: string) => readonly ChatMessage[] | undefined): ChatLine[] | null {
  const have: Map<number, readonly ChatMessage[]> = chatExportHeld(state, channel);
  for (const page of chatExportWanted(state, playerId, channel, have)) have.set(page, read(chatPageKey(channel, page)) ?? []);
  return chatExportView(state, playerId, channel, have);
}
