// The unread bar in a chat feed (#400). Tracks the oldest unread message so the bar can offer a jump to it while it
// is out of sight (on an earlier page or scrolled above the feed). The pure parts are here; the hook is `useUnreadBar`
// in Thread.tsx.

import { chatPageOf, countInRanges, inRanges, type ChatLine, type SeqRange } from "@mush2/shared";

export interface DividerPlacement {
  /** The `seq` of the oldest unread row when its page is loaded, so the bar can observe and scroll to it. */
  targetSeq: number | null;
  /** The page holding the oldest unread message, when it is before the loaded pages (the bar's jump). */
  jumpPage: number | null;
  /** Messages from the oldest unread on. */
  count: number;
}

const NONE: DividerPlacement = { targetSeq: null, jumpPage: null, count: 0 };

/**
 * Where the oldest unread message at `at` is when pages `shown.from` to `shown.to` of a channel with `total` messages
 * are loaded. One on a later page (the reader went back past it) has no jump: the Back to latest button is there.
 */
export function dividerPlacement(at: number | null, total: number, shown: { from: number; to: number }, unheard?: readonly SeqRange[]): DividerPlacement {
  if (at === null || at < 0 || at >= total) return NONE;
  const page = chatPageOf(at);
  return { targetSeq: page >= shown.from && page <= shown.to ? at : null, jumpPage: page < shown.from ? page : null, count: total - at - countInRanges(unheard, at, total) };
}

/**
 * The `seq` of the oldest unread message from `read`, the channel's count, to `total`. Messages read one at a time
 * past the count (`local`, #513), the reader's own (never unread, though the read for one arrives a moment after the
 * view that carries it) and those they couldn't hear (`unheard`: Damaged or Destroyed Ears, never drawn) are skipped.
 * `messages` are the channel's messages in the view; one not in it counts as someone else's. Null when nothing is
 * unread.
 */
export function dividerAt(
  read: number,
  total: number,
  messages: readonly Pick<ChatLine, "seq" | "from">[],
  me: string,
  unheard?: readonly SeqRange[],
  local: readonly number[] = [],
): number | null {
  const skip = new Set(local);
  for (const m of messages) if (m.from === me) skip.add(m.seq);
  for (let at = read; at < total; at++) if (!skip.has(at) && !inRanges(unheard, at)) return at;
  return null;
}
