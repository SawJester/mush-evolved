// Chat search on the client (#618, epic #596; replay #606): what the Search tab last asked and the answer it got.
// GameScreen owns the live client (over the socket), and ReplayPage owns the replay one (over `chat.json.gz`); a view
// with neither hides the tab.

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { sameChatSearch, type ChatLine, type ChatSearchFilter, type GameClientMessage, type GameServerMessage } from "@mush2/shared";

/** The latest search: its filter, and the answer once it came (`hits` newest first, `more` past the 50 shown). */
export interface ChatSearchState {
  filter: ChatSearchFilter;
  /** Null while the answer is on its way (or when `error` is set). */
  hits: readonly ChatLine[] | null;
  more: boolean;
  /** Bumped by each answer shown, so a repeated search with the same hits still reads its count out. */
  answer: number;
  /** Replay chat load error (#606): missing file on an older replay (`unavailable`) or a fetch failure (`failed`). */
  error?: "unavailable" | "failed";
}

export interface ChatSearch {
  state: ChatSearchState | null;
  /** Sends a filter already checked with `chatSearchFilter`. */
  search: (filter: ChatSearchFilter) => void;
}

const ChatSearchContext = createContext<ChatSearch | null>(null);

/** The search, or null in a view with no socket. */
export const useChatSearch = (): ChatSearch | null => useContext(ChatSearchContext);

/**
 * The search state and the handler for the server's answers. `handle` returns false for a message it doesn't take, so
 * GameScreen can pass it on (an error is passed on even when taken, so it still shows as a toast).
 */
export function useChatSearchClient(send: (msg: GameClientMessage) => void) {
  const [state, setState] = useState<ChatSearchState | null>(null);
  // The filter last sent, read by `handle` without waiting for a render: an answer to any other is stale and dropped.
  const latest = useRef<ChatSearchFilter | null>(null);

  const search = useCallback(
    (filter: ChatSearchFilter) => {
      latest.current = filter;
      setState((old) => ({ filter, hits: null, more: false, answer: old?.answer ?? 0 }));
      send({ type: "chatSearch", ...filter });
    },
    [send],
  );

  const handle = useCallback((msg: GameServerMessage): boolean => {
    if (msg.type === "chatSearch") {
      const filter = latest.current;
      if (filter && sameChatSearch(msg, filter)) setState((old) => ({ filter, hits: msg.hits, more: msg.more, answer: (old?.answer ?? 0) + 1 }));
      return true;
    }
    // Refused for searching too often: nothing is coming, so stop waiting. The toast says why.
    if (msg.type === "error" && msg.message === "too_many_searches") {
      latest.current = null;
      setState(null);
    }
    return false;
  }, []);

  const value = useMemo<ChatSearch>(() => ({ state, search }), [state, search]);
  return { value, handle };
}

export function ChatSearchProvider({ value, children }: { value: ChatSearch; children: ReactNode }) {
  return <ChatSearchContext.Provider value={value}>{children}</ChatSearchContext.Provider>;
}
