// Account display names and the account HTTP API's shapes (#283, #284). The
// server checks every name with `checkDisplayName`; the client may call it too,
// for feedback before sending.

import { moderateName, SLUR_FILTER, type WordFilter } from "./moderation.ts";
import type { AuthProvider } from "./authProviders.ts";
import { MAX_NAME_LENGTH } from "./lobby.ts";
import type { AccountStanding } from "./sanctions.ts";
import type { StaffRole } from "./staff.ts";

/** Why a display name was refused. Error codes, translated by the client. */
export type DisplayNameError = "name_empty" | "name_too_long" | "name_rejected";

/**
 * A display name as it would be stored: whitespace runs folded to one space,
 * trimmed, at most MAX_NAME_LENGTH characters, and unchanged by name
 * moderation (a name with a link or a slur is refused, not masked; swearing is allowed).
 */
export function checkDisplayName(
  raw: string,
  filter: WordFilter = SLUR_FILTER,
): { ok: true; name: string } | { ok: false; reason: DisplayNameError } {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, reason: "name_empty" };
  if (name.length > MAX_NAME_LENGTH) return { ok: false, reason: "name_too_long" };
  if (moderateName(name, filter) !== name) return { ok: false, reason: "name_rejected" };
  return { ok: true, name };
}

export { AUTH_PROVIDERS, isAuthProvider, type AuthProvider } from "./authProviders.ts";

/**
 * `GET /api/me`. `signup`: back from a first sign-in, the name isn't confirmed
 * yet (`POST /api/signup`); `suggestedName` is the provider's name when it is
 * valid and free, else null (the field starts empty).
 */
export type MeResponse = (
  | { status: "signed_out" }
  | { status: "signup"; suggestedName: string | null }
  | {
      status: "signed_in";
      account: {
        /** The internal ID. Only ever sent to the account itself, never on a public route. */
        id: string;
        /** The permanent, random ID in the public profile link (#805). It never changes, whatever the player renames to. */
        publicId: string;
        displayName: string;
        /** Sign-in methods linked to the account, at most one per provider. */
        providers: AuthProvider[];
        /** When the next rename is allowed (Unix ms); null if allowed now. */
        renameAllowedAt: number | null;
        /**
         * Whether the account has an open `account_ships` row: it is aboard a multiplayer ship, so the lobby offers
         * Resume instead of the ships (#320). The room stays server-side. May be stale (the ship ended since), which
         * the matchmaker's `resume` answers with `notAboard`.
         */
        aboard: boolean;
        /** The account's staff roles (#352), for showing the staff page. The server checks every staff command itself. */
        staffRoles: StaffRole[];
        /** The account's unread site notifications (#22), for the site nav's badge (#665). */
        unreadNotifications: number;
        /**
         * The newest unread `inactive_kick` notice's id (#714): the account was taken off a ship in pre-selection for
         * inactivity, and a toast says so on every page until it is closed (marked read). Null when there is none.
         */
        inactiveKick: number | null;
        /** The account's own standing (#659): active bans and warnings to acknowledge. Never who issued them. */
        standing: AccountStanding;
        /** The account's private setting to enter its name twice in the Mush draw (#688). Only ever its own. */
        doubleMushOdds: boolean;
      };
    }
) & {
  /** Whether this server offers single player: only where cheats are on (`ALLOW_CHEATS`), so the lobby hides it elsewhere. */
  singlePlayer: boolean;
};

/** `POST /api/signup` with `{ name }`. */
export type SignupResponse = { ok: true } | { ok: false; reason: DisplayNameError | "name_taken" | "no_signup" | "rate_limited" };

/** `POST /api/rename` with `{ name }`. `too_soon`: within a day of the last rename. */
export type RenameResponse =
  | { ok: true }
  | { ok: false; reason: DisplayNameError | "name_taken" | "name_unchanged" | "too_soon" | "signed_out" | "rate_limited" };

/** `POST /api/me/double-mush-odds` with `{ on }`: sets the account's double Mush odds (#688); `on` is the new value. */
export type DoubleMushOddsResponse = { ok: true; on: boolean } | { ok: false; reason: "bad_request" | "signed_out" | "rate_limited" };

/**
 * Where an OAuth callback sends the browser back: `/` on a sign-in, otherwise
 * `/?auth=<outcome>`. `signup`: confirm the name (see MeResponse).
 * `identity_taken`: that provider account belongs to another player.
 * `provider_linked`: this account already has a sign-in from that provider.
 * `rate_limited`: too many sign-in requests from this address (#305).
 */
export type AuthOutcome = "signup" | "linked" | "identity_taken" | "provider_linked" | "denied" | "failed" | "rate_limited";
