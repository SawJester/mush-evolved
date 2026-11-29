// Per-channel chat drafts (#535): text, dragged composer height, and Radio Piracy's "Post as" choice.
//
// Created once per ITrackie mount (`useState(createDraftStore)`), never a module singleton (feature channel ids like
// "botany" are the same in every game) and never persisted to localStorage. No subscriptions: only one composer per
// channel is mounted at a time.

import { createContext, useContext } from "react";
import type { ChannelId, PlayerId } from "@mush2/shared";

export interface ChatDraft {
  text: string;
  height?: number | undefined;
  /** Radio Piracy target id to post as. Kept only while `text` is non-empty. */
  as?: PlayerId | undefined;
}

export interface ChatDraftStore {
  get: (channel: ChannelId) => ChatDraft | undefined;
  /** Updates fields of `channel`'s draft. An empty `text` drops `as`; a completely empty entry is removed. */
  set: (channel: ChannelId, patch: Partial<ChatDraft>) => void;
  /** Clears `text` and `as` (after sending), keeping any dragged `height`. */
  clear: (channel: ChannelId) => void;
}

export function createDraftStore(): ChatDraftStore {
  const entries = new Map<ChannelId, ChatDraft>();
  const set = (channel: ChannelId, patch: Partial<ChatDraft>) => {
    const prev = entries.get(channel);
    const text = "text" in patch ? (patch.text ?? "") : (prev?.text ?? "");
    const height = "height" in patch ? patch.height : prev?.height;
    const rawAs = "as" in patch ? patch.as : prev?.as;
    const as = text.trim() ? rawAs : undefined;
    if (!text && height === undefined) {
      entries.delete(channel);
      return;
    }
    const next: ChatDraft = { text };
    if (height !== undefined) next.height = height;
    if (as !== undefined) next.as = as;
    entries.set(channel, next);
  };
  return {
    get: (channel) => entries.get(channel),
    set,
    clear: (channel) => set(channel, { text: "", as: undefined }),
  };
}

export const ChatDraftsContext = createContext<ChatDraftStore | null>(null);

export const useChatDrafts = (): ChatDraftStore | null => useContext(ChatDraftsContext);
