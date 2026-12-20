// Replay chat search and older-page source (#606): fetches `GET /api/games/<id>/replay/chat` once, on demand (first
// search or first request for an older chat page), and filters it against the current frame's full view (`replayChatSearch`
// and `replayChatPage` in shared/src/replayView.ts). After a failed load, only a new search or the feeds' Try again
// button (`ChatPages.retry`) tries again: page requests come from feeds re-rendering on every frame, so letting them
// retry would fetch once per step during playback.
//
// Render cost: a page is filtered at most once per frame, and a page equal to the last frame's keeps its objects
// (`shareUnchanged`), so playback doesn't rebuild every older row on every step.

import {
  chatPageOf,
  normalizeChatMessage,
  replayChatAccess,
  replayChatPage,
  replayChatSearch,
  replayRoomChatAccess,
  searchableChat,
  type ChannelId,
  type ChatLine,
  type ChatMessage,
  type ChatSearchFilter,
  type FullView,
  type PlayerId,
  type ReplayChatAccess,
  type RoomId,
  type SearchableChat,
} from "@mush2/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../account/api.ts";
import { shareUnchanged } from "../shareView.ts";
import type { ChatPages } from "../chatPages.tsx";
import type { ChatSearch, ChatSearchState } from "../chatSearchClient.tsx";

/** The chat file's load state: the messages exist only once it is ready. */
export type ReplayChat =
  | { status: "idle" | "loading" | "unavailable" | "failed" }
  | {
      status: "ready";
      /** Every message with its text folded once for search. */
      searchable: readonly SearchableChat[];
      byPage: ReadonlyMap<string, readonly ChatMessage[]>;
    };

export type ReplayChatStatus = ReplayChat["status"];

type LoadedChat = ReplayChat & { roomId: string };

const pageKey = (channel: ChannelId, page: number): string => `${channel}:${page}`;

const EMPTY_PAGE: readonly ChatLine[] = [];
const IDLE: ReplayChat = { status: "idle" };

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === "AbortError";

/** Groups `messages` by `(channel, page)` once on load so `pages.get` only scans one page instead of the whole game. */
export function indexReplayChat(messages: readonly ChatMessage[]): ReadonlyMap<string, readonly ChatMessage[]> {
  const byPage = new Map<string, ChatMessage[]>();
  for (const m of messages) {
    const k = pageKey(m.channel, chatPageOf(m.seq));
    let list = byPage.get(k);
    if (!list) byPage.set(k, (list = []));
    list.push(m);
  }
  return byPage;
}

/**
 * Builds the `ChatPages` adapter for a replay frame: returns `undefined` while loading (so feeds show "Loading…"),
 * `[]` with `error` set when the chat file is unavailable or failed (so feeds say so, with `retry` after a failure),
 * and the frame-filtered page when ready. Each page is filtered once per adapter (one frame); `shared` holds the pages last returned, across frames, so
 * an unchanged page comes back as the same objects.
 */
export function replayPagesFor(
  full: Readonly<FullView> | null,
  chat: ReplayChat,
  access: ReplayChatAccess | null,
  request: (channel: ChannelId, page: number) => void,
  retry: () => void = () => {},
  shared: Map<string, readonly ChatLine[]> = new Map(),
): ChatPages {
  const frame = new Map<string, readonly ChatLine[]>();
  const { status } = chat;
  return {
    get: (channel, page) => {
      if (status === "idle" || status === "loading") return undefined;
      if (chat.status !== "ready" || !full) return EMPTY_PAGE;
      const k = pageKey(channel, page);
      const done = frame.get(k);
      if (done) return done;
      const bucket = chat.byPage.get(k);
      const out = shareUnchanged(shared.get(k), bucket ? replayChatPage(full, bucket, channel, page, access) : EMPTY_PAGE);
      shared.set(k, out);
      frame.set(k, out);
      return out;
    },
    request,
    ...(status === "unavailable" && { error: status }),
    ...(status === "failed" && { error: status, retry }),
  };
}

/**
 * Lazy replay chat loader + `ChatSearch` + `ChatPages` providers for `ReplayPage` (#606).
 * Nothing is fetched until the viewer searches or asks for an older page; once loaded, scrubbing or switching
 * perspective recomputes results and pages from the in-memory file against the new frame (no spoilers).
 */
export function useReplayChat(
  roomId: string,
  full: Readonly<FullView> | null,
  followed: PlayerId | null,
  allSeeing: boolean,
  followedRoom: RoomId | null = null,
): { search: ChatSearch; pages: ChatPages } {
  const [loaded, setLoaded] = useState<LoadedChat>({ roomId, status: "idle" });
  const [query, setQuery] = useState<{ filter: ChatSearchFilter; answer: number } | null>(null);
  const inFlight = useRef<{ roomId: string; abort: AbortController } | null>(null);

  // The fallback is a constant, so the memos below that read `active` don't rerun on every render.
  const active: ReplayChat = loaded.roomId === roomId ? loaded : IDLE;
  const statusRef = useRef<ReplayChatStatus>(active.status);
  statusRef.current = active.status;

  // Abort any in-flight fetch on room change or unmount.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a trigger: reset search and abort any fetch when roomId changes.
  useEffect(() => {
    setQuery(null);
    return () => {
      inFlight.current?.abort.abort();
      inFlight.current = null;
    };
  }, [roomId]);

  const ensureLoaded = useCallback(() => {
    const s = statusRef.current;
    if (s === "ready" || s === "loading" || s === "unavailable") return;
    if (inFlight.current?.roomId === roomId) return;
    inFlight.current?.abort.abort();
    const abort = new AbortController();
    inFlight.current = { roomId, abort };
    statusRef.current = "loading";
    setLoaded({ roomId, status: "loading" });
    api.api.games[":id"].replay.chat
      .$get({ param: { id: roomId } }, { init: { signal: abort.signal } })
      .then(async (response) => {
        if (abort.signal.aborted) return;
        if (response.status === 404) {
          setLoaded({ roomId, status: "unavailable" });
          return;
        }
        if (!response.ok) {
          setLoaded({ roomId, status: "failed" });
          return;
        }
        const raw = (await response.json()) as ChatMessage[];
        if (abort.signal.aborted) return;
        const messages = raw.map(normalizeChatMessage);
        setLoaded({ roomId, status: "ready", searchable: searchableChat(messages), byPage: indexReplayChat(messages) });
        setQuery((old) => (old ? { ...old, answer: old.answer + 1 } : null));
      })
      .catch((e: unknown) => {
        if (isAbort(e)) return;
        setLoaded({ roomId, status: "failed" });
      })
      .finally(() => {
        if (inFlight.current?.abort === abort) inFlight.current = null;
      });
  }, [roomId]);

  const runSearch = useCallback(
    (filter: ChatSearchFilter) => {
      setQuery((old) => ({ filter, answer: (old?.answer ?? 0) + 1 }));
      ensureLoaded();
    },
    [ensureLoaded],
  );

  // The frame's chat access, once per frame (not on every page read or search).
  const access = useMemo(() => {
    if (!full) return null;
    if (followedRoom !== null) return replayRoomChatAccess(full, followedRoom, allSeeing);
    return followed !== null ? replayChatAccess(full, followed, allSeeing) : null;
  }, [full, followed, followedRoom, allSeeing]);

  const searchState = useMemo<ChatSearchState | null>(() => {
    if (!query) return null;
    if (active.status === "unavailable" || active.status === "failed") {
      return { filter: query.filter, hits: null, more: false, answer: query.answer, error: active.status };
    }
    if (active.status !== "ready" || !full) {
      return { filter: query.filter, hits: null, more: false, answer: query.answer };
    }
    // No access (nobody aboard to follow at this frame) finds nothing.
    const { hits, more } = replayChatSearch(full, active.searchable, query.filter, access);
    return { filter: query.filter, hits, more, answer: query.answer };
  }, [query, active, full, access]);

  const search = useMemo<ChatSearch>(() => ({ state: searchState, search: runSearch }), [searchState, runSearch]);
  const requestPage = useCallback(() => {
    if (statusRef.current !== "failed") ensureLoaded();
  }, [ensureLoaded]);
  // The feeds' Try again: unlike a page request, it loads again after a failure.
  const retry = useCallback(() => {
    if (statusRef.current === "failed") ensureLoaded();
  }, [ensureLoaded]);
  // The pages last handed out, kept across frames for one loaded file (a new load starts afresh).
  const byPage = active.status === "ready" ? active.byPage : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a trigger: each loaded file gets a fresh map.
  const sharedPages = useMemo(() => new Map<string, readonly ChatLine[]>(), [byPage]);
  const pages = useMemo<ChatPages>(
    () => replayPagesFor(full, active, access, requestPage, retry, sharedPages),
    [full, active, access, requestPage, retry, sharedPages],
  );

  return { search, pages };
}
