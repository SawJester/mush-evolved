// Chat limits with no imports, so moderation (and the lobby's name check through it) doesn't load chat.ts and the
// rules behind it. chat.ts re-exports them.

/** Longest chat message in characters. */
export const MAX_CHAT_LENGTH = 300;

/** Longest chat message in lines (moderation enforces it; messages are markdown and may span lines). */
export const MAX_CHAT_LINES = 12;
