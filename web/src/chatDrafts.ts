// Per-channel chat drafts (#535): text, dragged composer height, and Radio Piracy's "Post as" choice.
//
// Created once per ITrackie mount (`useState(createDraftStore)`), never a module singleton (feature channel ids like
// "botany" are the same in every game) and never persisted to localStorage.
//
// The single source of truth for each channel's composer (#588): `ChatInput` and `Thread` read their channel's entry
// through `useChatDraft`, so a composer that stays mounted while its channel changes (the Room tab's composer as you
// walk between rooms) shows the new channel's draft, and Edit on a failed send (`restore`) fills a composer already on
// screen.

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import type { ChannelId, PlayerId } from "@mush2/shared";

export interface ChatDraft {
  text: string;
  height?: number | undefined;
  /**
   * Radio Piracy target id to post as. Kept while the switch is on, whether or not there is text, so it stays where
   * the player left it after a send; `Thread` drops it when it opens a channel whose draft is empty (#535), and
   * ignores a target no longer hacked.
   */
  as?: PlayerId | undefined;
}

export interface ChatDraftStore {
  get: (channel: ChannelId) => ChatDraft | undefined;
  /** Updates fields of `channel`'s draft. A completely empty entry is removed. */
  set: (channel: ChannelId, patch: Partial<ChatDraft>) => void;
  /** Clears `text` (after sending), keeping the dragged `height` and the Post as choice. */
  clear: (channel: ChannelId) => void;
  /**
   * Puts a failed message's text back (Edit, #588) after anything typed since, on a new line, so newer text is never
   * overwritten, and sets Post as to the message's `as` in the same update, so a spoofed message is never resent under
   * the sender's own name.
   */
  restore: (channel: ChannelId, text: string, as: PlayerId | undefined) => void;
  /** Calls `fn` whenever `channel`'s draft changes. Returns the unsubscribe. */
  subscribe: (channel: ChannelId, fn: () => void) => () => void;
}

export function createDraftStore(): ChatDraftStore {
  const entries = new Map<ChannelId, ChatDraft>();
  const listeners = new Map<ChannelId, Set<() => void>>();
  const set = (channel: ChannelId, patch: Partial<ChatDraft>) => {
    const prev = entries.get(channel);
    const text = "text" in patch ? (patch.text ?? "") : (prev?.text ?? "");
    const height = "height" in patch ? patch.height : prev?.height;
    const as = "as" in patch ? patch.as : prev?.as;
    if (prev?.text === text && prev.height === height && prev.as === as) return;
    if (!text && height === undefined && as === undefined) {
      if (!prev) return;
      entries.delete(channel);
    } else {
      const next: ChatDraft = { text };
      if (height !== undefined) next.height = height;
      if (as !== undefined) next.as = as;
      entries.set(channel, next);
    }
    for (const fn of [...(listeners.get(channel) ?? [])]) fn();
  };
  return {
    get: (channel) => entries.get(channel),
    set,
    clear: (channel) => set(channel, { text: "" }),
    restore(channel, text, as) {
      const now = entries.get(channel)?.text ?? "";
      set(channel, { text: now.trim() ? `${now.replace(/\s+$/, "")}\n${text}` : text, as });
    },
    subscribe(channel, fn) {
      let set = listeners.get(channel);
      if (!set) listeners.set(channel, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(channel);
      };
    },
  };
}

export const ChatDraftsContext = createContext<ChatDraftStore | null>(null);

export const useChatDrafts = (): ChatDraftStore | null => useContext(ChatDraftsContext);

const noSubscribe = () => () => {};
const none = () => undefined;

/** `channel`'s draft in `store`, redrawing when it changes. Undefined without a store or channel. */
export function useChatDraft(store: ChatDraftStore | null, channel: ChannelId | undefined): ChatDraft | undefined {
  const subscribe = useCallback((fn: () => void) => (store && channel ? store.subscribe(channel, fn) : noSubscribe()), [store, channel]);
  const get = useCallback(() => (store && channel ? store.get(channel) : none()), [store, channel]);
  return useSyncExternalStore(subscribe, get);
}
