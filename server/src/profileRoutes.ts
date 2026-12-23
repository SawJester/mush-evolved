// The public profile routes (#806), routed by auth.ts after its rate limits.
//
//   GET /api/profiles/<publicId>                          PublicProfile: the current name and when the account was made
//   GET /api/profiles/<publicId>/games?before=&limit=     FinishedGamesResponse: its finished multiplayer games
//
// Public, by the owner's decision (2026-12-22, docs/rules/rules-design.md, "Player profiles"). The routes never read the
// session, so the player gets the same answer as anyone else, and never `account_ships`, so nothing here says that
// someone is on a ship now. The internal account ID stays in the server. An ID with no account (malformed, unknown or
// deleted) is always the same 404.

import { type FinishedGamesResponse, moderateName, PUBLIC_ID, type PublicProfile } from "@mush2/shared";
import type { AccountStore, PublicAccount } from "./accountStore.ts";
import { type GamesQuery, listGames } from "./gameRoutes.ts";
import type { GameStore } from "./gameStore.ts";
import { json, type JsonResponse } from "./http.ts";

export interface ProfileRouteDeps {
  accounts: AccountStore;
  games: GameStore;
}

type NotFound = JsonResponse<{ error: "not_found" }, 404>;
const notFound = (): NotFound => json({ error: "not_found" as const }, 404);

const accountOf = async (publicId: string, deps: ProfileRouteDeps): Promise<PublicAccount | null> =>
  PUBLIC_ID.test(publicId) ? deps.accounts.findAccountByPublicId(publicId) : null;

export async function profileRoute(publicId: string, deps: ProfileRouteDeps): Promise<JsonResponse<PublicProfile> | NotFound> {
  const account = await accountOf(publicId, deps);
  if (!account) return notFound();
  return json<PublicProfile>({ publicId, name: moderateName(account.displayName), createdAt: account.createdAt });
}

export async function profileGamesRoute(
  publicId: string,
  query: GamesQuery,
  deps: ProfileRouteDeps,
): Promise<JsonResponse<FinishedGamesResponse> | JsonResponse<{ error: "invalid_cursor" }, 400> | NotFound> {
  const account = await accountOf(publicId, deps);
  return account ? listGames(query, deps.games, account.id) : notFound();
}
