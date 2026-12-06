// Per-viewer post-game draft in localStorage (#633): commentary text and chosen upvote body ids.
// Kept across closing/reopening the post-game page and page reloads until submitted (or 4001 close).
// Keyed by room and hashed seat token, like chatRead.ts, and pruned after KEEP_MS.

import { MAX_POST_GAME_COMMENTARY_LENGTH, MAX_POST_GAME_UPVOTES, type PlayerId } from "@mush2/shared";
import { defaultStorage, fnv1a, pruneOld, type StorageLike } from "./chatRead.ts";

export const POST_GAME_DRAFT_PREFIX = "mush2.postGameDraft.";

export interface PostGameDraft {
  commentary: string;
  upvotes: PlayerId[];
}

export const EMPTY_POST_GAME_DRAFT: PostGameDraft = { commentary: "", upvotes: [] };

interface StoredDraft {
  at: number;
  commentary: string;
  upvotes: PlayerId[];
}

/** The localStorage key for one seat's post-game draft in one game. */
export const postGameDraftKey = (roomId: string, token: string): string => `${POST_GAME_DRAFT_PREFIX}${roomId}.${fnv1a(token)}`;

/** Reads a seat's saved draft from storage, or an empty draft when missing or unreadable. */
export function loadPostGameDraft(key: string | undefined, storage: StorageLike | undefined = defaultStorage()): PostGameDraft {
  if (!key || !storage) return EMPTY_POST_GAME_DRAFT;
  try {
    pruneOld(storage, Date.now(), POST_GAME_DRAFT_PREFIX);
    const raw = JSON.parse(storage.getItem(key) ?? "null") as Partial<StoredDraft> | null;
    if (!raw || typeof raw !== "object") return EMPTY_POST_GAME_DRAFT;
    const commentary = typeof raw.commentary === "string" ? raw.commentary.slice(0, MAX_POST_GAME_COMMENTARY_LENGTH) : "";
    const rawUpvotes = Array.isArray(raw.upvotes) ? raw.upvotes : [];
    const upvotes = [...new Set(rawUpvotes.filter((u): u is string => typeof u === "string" && u.length > 0 && u.length <= 64))].slice(0, MAX_POST_GAME_UPVOTES);
    return { commentary, upvotes };
  } catch {
    return EMPTY_POST_GAME_DRAFT;
  }
}

/** Saves a seat's draft to storage, or removes the key when both commentary and upvotes are empty. */
export function savePostGameDraft(key: string | undefined, draft: PostGameDraft, storage: StorageLike | undefined = defaultStorage()): void {
  if (!key || !storage) return;
  try {
    if (!draft.commentary && draft.upvotes.length === 0) {
      storage.removeItem(key);
      return;
    }
    const stored: StoredDraft = {
      at: Date.now(),
      commentary: draft.commentary.slice(0, MAX_POST_GAME_COMMENTARY_LENGTH),
      upvotes: [...new Set(draft.upvotes)].slice(0, MAX_POST_GAME_UPVOTES),
    };
    storage.setItem(key, JSON.stringify(stored));
  } catch {
    // Full or blocked storage: the in-memory draft still works for this session.
  }
}

/** Drops a seat's saved draft (after submission or leaving the ship). */
export function clearPostGameDraft(key: string | undefined, storage: StorageLike | undefined = defaultStorage()): void {
  if (!key || !storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Blocked storage: nothing to clear.
  }
}
