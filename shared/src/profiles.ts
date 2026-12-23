// Public player profiles (#806): what `GET /api/profiles/<publicId>` sends. The finished games beside it are a
// `FinishedGamesResponse` (`GET /api/profiles/<publicId>/games`). Anyone may read both, signed in or not, and the player
// sees the same as everyone else: never the internal account ID, sign-in methods, sanctions, settings, or anything
// about a ship still running.

/** A public account ID as the database makes them (#805): 24 lower-case hex characters. */
export const PUBLIC_ID = /^[0-9a-f]{24}$/;

export interface PublicProfile {
  /** The permanent ID in the profile's link (#805). */
  publicId: string;
  /** The current name, or null if it fails today's name moderation (as in a finished game). Never translated. */
  name: string | null;
  /** When the account was made, Unix ms. */
  createdAt: number;
}
