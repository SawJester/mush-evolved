// Which messages of a channel its feed has loaded (#814): a run of consecutive pages that grows as the reader scrolls
// towards either end (FeedScroller.tsx), instead of one page at a time. Page n holds `seq` n·50 to n·50+49. The pure
// parts are at the top; the hook is `useChatRange`.

import { useCallback, useEffect, useRef, useState } from "react";
import { chatPageOf, type ChannelId, type ChatLine, type PlayerView, type SeqRange } from "@mush2/shared";
import { useChatPages } from "../chatPages.tsx";

/** Pages `from` to `to`, both included; `to` null follows the channel's latest page as new ones begin. */
export interface PageRange {
  from: number;
  to: number | null;
}

/** Growing one end drops the page at the other once this many messages would still be loaded, so a long read stays cheap to draw. */
export const KEEP_ROWS = 150;

/** The page of the first message that isn't in a leading run of unheard ones (what came before a Radio Piracy hack is unheard, and refused). */
export function firstReadablePage(total: number, unheard: readonly SeqRange[] | undefined): number {
  let first = 0;
  for (const [a, b] of [...(unheard ?? [])].sort((x, y) => x[0] - y[0])) if (a <= first && b > first) first = b;
  return total > 0 ? chatPageOf(Math.min(first, total - 1)) : 0;
}

const rowsIn = (from: number, to: number, count: (page: number) => number) => {
  let n = 0;
  for (let p = from; p <= to; p++) n += count(p);
  return n;
};

/** One page earlier, dropping the latest page when enough messages stay without it (`count`: messages on a loaded page). */
export function growOlder(range: PageRange, first: number, last: number, count: (page: number) => number): PageRange {
  if (range.from <= first) return range;
  const to = range.to ?? last;
  const drop = to > range.from && rowsIn(range.from, to - 1, count) >= KEEP_ROWS;
  return { from: range.from - 1, to: drop ? to - 1 : range.to };
}

/** One page later, dropping the earliest page likewise. Reaching the latest page follows it from then on. */
export function growNewer(range: PageRange, last: number, count: (page: number) => number): PageRange {
  if (range.to === null || range.to >= last) return range;
  const to = range.to + 1;
  const drop = range.from < range.to && rowsIn(range.from + 1, range.to, count) >= KEEP_ROWS;
  return { from: drop ? range.from + 1 : range.from, to: to >= last ? null : to };
}

/** `range` cut to the last two pages, which the view carries, for a reader at the bottom of the latest. */
const atBottomRange = (range: PageRange | null, last: number): PageRange | null =>
  range && range.to === null && range.from < last - 1 ? { from: last - 1, to: null } : range;

/** Where a feed goes after the reader asked for a page: its start or its end. `id` tells two moves apart. */
export interface FeedPlace {
  id: number;
  at: "top" | "bottom";
}

/**
 * The loaded range of `channel` and the ways to move it.
 *
 * At the bottom of the latest page (the default, `away` false) the range is short and follows new messages. Reading
 * back freezes its start, so a new page never takes away what is being read; `latest` returns. `allPages`: a replay,
 * where nothing older is refused.
 */
export function useChatRange(view: PlayerView, channel: ChannelId, allPages: boolean) {
  const pages = useChatPages();
  const total = view.chatCounts[channel] ?? 0;
  const last = total > 0 ? chatPageOf(total - 1) : 0;
  // The view carries the open page and the tail; without a page cache (no socket) nothing older can be shown.
  const readableFrom = allPages ? 0 : firstReadablePage(total, view.chatUnheard?.[channel]);
  const first = pages ? readableFrom : Math.max(readableFrom, last - 1);

  // Null: the latest page alone, which is all a feed at the bottom (or hidden) needs until it is scrolled.
  const [picked, setPicked] = useState<PageRange | null>(null);
  const [place, setPlace] = useState<FeedPlace>({ id: 0, at: "bottom" });
  // The page the bar shows as current: set by going to one, then followed as the reader scrolls.
  const [current, setCurrent] = useState<number | null>(null);
  // How many messages there were when the reader left the bottom; null while there.
  const [awaySince, setAwaySince] = useState<number | null>(null);
  const [shownChannel, setShownChannel] = useState(channel);
  if (shownChannel !== channel) {
    setShownChannel(channel);
    setPicked(null);
    setCurrent(null);
    setAwaySince(null);
    setPlace((p) => ({ id: p.id + 1, at: "bottom" }));
  }

  // At the bottom, a new page drops all but the pages the view carries: the feed would otherwise grow all game. During
  // render, so the page dropped is never fetched first.
  const [shownLast, setShownLast] = useState(last);
  if (shownLast !== last) {
    setShownLast(last);
    if (awaySince === null) setPicked((r) => atBottomRange(r, last));
  }

  // A replay stepped back can leave the range past the end.
  const range: PageRange = picked && picked.from <= last ? picked : { from: Math.max(first, last), to: null };
  const from = Math.max(first, Math.min(range.from, last));
  const following = range.to === null || range.to >= last;
  const to = following ? last : (range.to ?? last);

  // The tail leaves the view when a later page seals. Its messages stay drawn from here while the cache fetches it, so
  // nothing the reader is looking at goes away meanwhile.
  const reader = `${channel}:${view.you.id}:${view.spectating ? "watch" : "seat"}`;
  const kept = useRef<{ reader: string; pages: Map<number, readonly ChatLine[]> }>({ reader, pages: new Map() });
  const before = kept.current.reader === reader ? kept.current.pages : new Map<number, readonly ChatLine[]>();
  const live = view.chat.filter((m) => m.channel === channel);
  const loaded = new Map<number, readonly ChatLine[]>();
  const missing: number[] = [];
  for (let p = from; p <= to; p++) {
    const fetched = p >= last - 1 ? live.filter((m) => chatPageOf(m.seq) === p) : pages?.get(channel, p);
    if (!fetched) missing.push(p);
    const messages = fetched ?? before.get(p);
    if (messages) loaded.set(p, messages);
  }
  useEffect(() => {
    kept.current = { reader, pages: loaded };
  });

  const failed = (p: number) => pages?.failed?.(channel, p) ?? false;
  const wanted = missing.filter((p) => !failed(p)).join(",");
  useEffect(() => {
    if (!wanted) return;
    for (const p of wanted.split(",")) pages?.request(channel, Number(p));
  }, [wanted, channel, pages]);

  // Only the ends can be missing: a range starts as one page and grows a page at a time, each after the last arrived.
  // (After the cache was reset every page can be; then the feed fills in as they come.)
  const stateOf = (p: number): "ready" | "loading" | "failed" | "unavailable" => {
    if (p < last - 1 && pages?.error) return pages.error;
    if (loaded.has(p)) return "ready";
    return failed(p) ? "failed" : "loading";
  };
  const older = stateOf(from);
  const newer = from === to ? "ready" : stateOf(to);

  const count = (p: number) => loaded.get(p)?.length ?? 0;
  const move = (next: PageRange | null, at: FeedPlace["at"], page: number | null) => {
    setPicked(next);
    setCurrent(page);
    setAwaySince((since) => (next === null ? null : (since ?? total)));
    setPlace((p) => ({ id: p.id + 1, at }));
  };
  const page = Math.max(from, Math.min(current ?? last, to));
  const away = awaySince !== null;

  return {
    from,
    to,
    first,
    last,
    page,
    following,
    away,
    /** `chatCounts` when the reader left the bottom: what came since is new. */
    awaySince,
    place,
    messages: [...loaded.keys()].sort((a, b) => a - b).flatMap((p) => loaded.get(p) ?? []),
    older,
    newer,
    /** Whether a page is on screen, its messages loaded (or known not to come). */
    holds: (p: number) => p >= from && p <= to && stateOf(p) !== "loading",
    /** Opens page `p` on its own, or the latest: going back lands at its end, going forward at its start (owner, 2026-11-08). */
    go: (p: number) => {
      if (p >= last) move(null, "bottom", null);
      else move({ from: Math.max(first, p), to: Math.max(first, p) }, p < page ? "bottom" : "top", Math.max(first, p));
    },
    /** Makes sure page `p` is loaded, for a jump to a message on it, which does its own scrolling. */
    show: (p: number) => {
      if (p < from || p > to) move({ from: Math.max(first, p), to: p >= last ? null : Math.max(first, p) }, "top", p);
    },
    latest: () => move(null, "bottom", null),
    loadOlder: () => {
      if (older === "ready" && from > first) setPicked(growOlder({ from, to: following ? null : to }, first, last, count));
    },
    loadNewer: () => {
      if (newer === "ready" && !following) setPicked(growNewer({ from, to }, last, count));
    },
    /** The feed reached the bottom of the latest page, or left it. */
    onBottom: useCallback(
      (bottom: boolean) => {
        setAwaySince((since) => (bottom ? null : (since ?? total)));
        if (bottom) setCurrent(null);
        setPicked((r) => (bottom ? atBottomRange(r, last) : (r ?? { from, to: null })));
      },
      [total, from, last],
    ),
    /** The feed was hidden: opening the channel again shows its newest messages. */
    onHidden: useCallback(() => {
      setPicked(null);
      setCurrent(null);
      setAwaySince(null);
    }, []),
    /** The reader scrolled to where `seq` is the last message on screen. */
    onScrolledTo: useCallback((seq: number) => setCurrent(chatPageOf(seq)), []),
  };
}

export type ChatRange = ReturnType<typeof useChatRange>;
