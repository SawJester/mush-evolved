// Lobby constants with no imports, so the lobby screen can use them without loading the rules (protocol.ts imports
// every action). protocol.ts re-exports them.

/** A player's display name, at most this many characters. */
export const MAX_NAME_LENGTH = 24;

export const LOBBY_LANGUAGES = ["en", "fr", "es"] as const;
export type LobbyLanguage = (typeof LOBBY_LANGUAGES)[number];
