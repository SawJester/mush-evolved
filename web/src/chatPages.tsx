// Sealed chat pages the client fetched (#355, docs/plans/archive/chat-pages.md): kept for the game, since a sealed page never
// changes except for its ticks, which `chatEdit` brings. The view carries only the open page and the tail; Thread asks
// for anything older through `request`. GameScreen owns the cache (it owns the socket); a view with no socket gets
// none, so it can show only the pages its view carries.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { chatPageOf, markedText, type ChannelId, type ChatLine, type GameClientMessage, type GameServerMessage } from "@mush2/shared";

export interface ChatPages {
  /** A fetched page, or undefined while it hasn't arrived. */
  get: (channel: ChannelId, page: number) => readonly ChatLine[] | undefined;
  /** Ask the server for a page, once: a page already held or on its way is not asked for again; one that never arrived is asked for again on reconnect. */
  request: (channel: ChannelId, page: number) => void;
  /**
   * Set when no older page can come: a replay whose chat file is missing (`unavailable`) or failed to load (`failed`,
   * #606). `get` then answers `[]`, and a feed showing an older page says this instead. The live cache never sets it.
   */
  error?: ChatPagesError;
  /**
   * Whether the server refused this page (too many asked for, or not available). `request` asks again; an effect that
   * requests what is missing must skip failed pages, or it would ask forever.
   */
  failed?: (channel: ChannelId, page: number) => boolean;
  /** Load again after a `failed` error or page (the feeds' Try again button); absent when nothing failed. */
  retry?: () => void;
}

export type ChatPagesError = "unavailable" | "failed";

const ChatPagesContext = createContext<ChatPages | null>(null);

/** The page cache, or null in a view with no socket (only the view's own pages can be shown). */
export const useChatPages = (): ChatPages | null => useContext(ChatPagesContext);

/** The server's limit is 5 pages per 10 s per seat: requests past it wait here rather than being refused. */
const PAGES_PER_WINDOW = 5;
const WINDOW_MS = 10_500;

const key = (channel: ChannelId, page: number) => `${channel}:${page}`;

/**
 * The cache and the handler for the server messages that fill it. `handle` returns false for a message it doesn't
 * take, so GameScreen can pass it on. GameScreen calls `opened` and `closed` as the socket opens and closes.
 *
 * Level-triggered (#609): what the screen wants is kept apart from what is on its way. A request that didn't go out
 * (`send` returned false), or went out on a socket that then closed, stays wanted and is asked for again on `opened`,
 * so a dropped send never leaves a page on "Loading…".
 */
export function useChatPageCache(send: (msg: GameClientMessage) => boolean) {
  const [pages, setPages] = useState<ReadonlyMap<string, readonly ChatLine[]>>(new Map());
  // Refs, so two renders asking at once send one request. `wanted`: asked for by the screen and not yet received.
  // `inFlight`: sent on the current socket and not yet answered.
  const wanted = useRef(new Map<string, { channel: ChannelId; page: number }>());
  const inFlight = useRef(new Set<string>());
  const held = useRef(pages);
  held.current = pages;
  const [failures, setFailures] = useState<ReadonlyMap<string, { channel: ChannelId; page: number }>>(new Map());
  // When the last few requests went out, and the timer that sends the ones waiting for the limit.
  const sentAt = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const askWanted = useRef(() => {});

  const ask = useCallback(
    (channel: ChannelId, page: number) => {
      const k = key(channel, page);
      if (held.current.has(k) || inFlight.current.has(k)) return;
      const now = Date.now();
      sentAt.current = sentAt.current.filter((at) => now - at < WINDOW_MS);
      const oldest = sentAt.current[0];
      if (oldest !== undefined && sentAt.current.length >= PAGES_PER_WINDOW) {
        timer.current ??= setTimeout(
          () => {
            timer.current = null;
            askWanted.current();
          },
          oldest + WINDOW_MS - now,
        );
        return;
      }
      if (!send({ type: "chatPage", channel, page })) return;
      inFlight.current.add(k);
      sentAt.current.push(now);
      setFailures((old) => without(old, k));
    },
    [send],
  );
  askWanted.current = () => {
    for (const { channel, page } of [...wanted.current.values()]) ask(channel, page);
  };
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );

  const request = useCallback(
    (channel: ChannelId, page: number) => {
      const k = key(channel, page);
      if (held.current.has(k)) return;
      wanted.current.set(k, { channel, page });
      ask(channel, page);
    },
    [ask],
  );

  const opened = useCallback(() => askWanted.current(), []);

  // Requests sent on a socket that closed are never answered.
  const closed = useCallback(() => inFlight.current.clear(), []);

  const handle = useCallback((msg: GameServerMessage): boolean => {
    if (msg.type === "chatPage") {
      const k = key(msg.channel, msg.page);
      inFlight.current.delete(k);
      wanted.current.delete(k);
      setFailures((old) => without(old, k));
      setPages((old) => new Map(old).set(k, msg.messages));
      return true;
    }
    if (msg.type === "chatEdit") {
      // Only a page already fetched is redrawn; one not fetched comes with its ticks when it is.
      setPages((old) => {
        const k = key(msg.channel, chatPageOf(msg.seq));
        const page = old.get(k);
        if (!page?.some((m) => m.seq === msg.seq)) return old;
        return new Map(old).set(k, page.map((m) => (m.seq === msg.seq ? { ...m, text: markedText(m.text, msg.mark) } : m)));
      });
      return true;
    }
    // A refusal doesn't say which page, so every page on its way is marked failed; one that arrives after all is not.
    // Unavailable pages stop being wanted, so a reconnect doesn't ask for them again unprompted. `too_many_messages`
    // (other tabs of this seat share the limit) keeps them.
    if (msg.type === "error" && (msg.message === "chat_page_unavailable" || msg.message === "too_many_messages") && inFlight.current.size > 0) {
      const refused = [...wanted.current].filter(([k]) => inFlight.current.has(k));
      inFlight.current.clear();
      if (msg.message === "chat_page_unavailable") for (const [k] of refused) wanted.current.delete(k);
      setFailures((old) => new Map([...old, ...refused]));
    }
    return false;
  }, []);

  // Pages are filtered for the body that read them: when another body reads for this seat (a Transfer, or watching a
  // teammate, #514), the old ones may hold too much or too little, so they are fetched again as they are wanted.
  const reset = useCallback(() => {
    wanted.current.clear();
    setFailures((old) => (old.size === 0 ? old : new Map()));
    setPages((old) => (old.size === 0 ? old : new Map()));
  }, []);

  // Clears the marks before asking, so the feeds say Loading while a page waits for the limit.
  const retry = useCallback(() => {
    setFailures(new Map());
    for (const { channel, page } of failures.values()) request(channel, page);
  }, [failures, request]);

  const value = useMemo<ChatPages>(
    () => ({
      get: (channel, page) => pages.get(key(channel, page)),
      request,
      failed: (channel, page) => failures.has(key(channel, page)),
      ...(failures.size > 0 && { retry }),
    }),
    [pages, request, failures, retry],
  );
  return { value, handle, opened, closed, reset };
}

function without<V>(map: ReadonlyMap<string, V>, k: string): ReadonlyMap<string, V> {
  if (!map.has(k)) return map;
  const next = new Map(map);
  next.delete(k);
  return next;
}

/** The pages around `current` worth a button: the first, the last, and the current one with its neighbours. */
export function pageItems(first: number, last: number, current: number): (number | "gap")[] {
  const wanted = [...new Set([first, current - 1, current, current + 1, last])].filter((p) => p >= first && p <= last).sort((a, b) => a - b);
  return wanted.flatMap((p, i) => (i > 0 && p - (wanted[i - 1] ?? p) > 1 ? ["gap" as const, p] : [p]));
}

export function ChatPagesProvider({ value, children }: { value: ChatPages; children: ReactNode }) {
  return <ChatPagesContext.Provider value={value}>{children}</ChatPagesContext.Provider>;
}
