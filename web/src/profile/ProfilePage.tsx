// A player's public profile (#806), at /players/<publicId>: their current name, the date the account was made, and
// their finished multiplayer games as the Voyages page shows them, newest first, a page at a time. The player sees what
// anyone else does. An ID with no account, unknown or deleted, is not found.

import type { FinishedGamesResponse, PublicProfile } from "@mush2/shared";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { api, throwIfRateLimited, useMe } from "../account/api.ts";
import { PagedGames } from "../games/GamesPage.tsx";
import { SitePageHeader } from "../site/SitePageHeader.tsx";
import { LoadedView, useLoad } from "../useLoad.tsx";
import "../games/games.css";
import "./profile.css";

/** Null when no account has this ID. */
async function fetchProfile(publicId: string, signal: AbortSignal): Promise<PublicProfile | null> {
  const response = await api.api.profiles[":publicId"].$get({ param: { publicId } }, { init: { signal } });
  throwIfRateLimited(response);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(String((response as Response).status));
  return (await response.json()) as PublicProfile;
}

export default function ProfilePage() {
  const { t } = useTranslation();
  const { publicId = "" } = useParams();
  const { me } = useMe();
  const load = useLoad((signal) => fetchProfile(publicId, signal), [publicId]);
  const profile = load.status === "ok" ? load.value : null;
  // The player's own page follows a rename made from the account menu without loading again.
  const own = me?.status === "signed_in" && me.account.publicId === publicId ? me.account.displayName : null;
  const name = profile && (profile.name === null ? t(($) => $.gameOver.nameHidden) : (own ?? profile.name));
  return (
    <main className="games-page">
      {/* Until there is a name to show, the page's title is for screen readers only. */}
      <SitePageHeader heading={name ?? t(($) => $.profile.title)} hideHeading={name === null} />
      <LoadedView state={load} loading={t(($) => $.profile.loading)} error={t(($) => $.profile.error)} className="games-status">
        {(profile) =>
          profile === null ? (
            <p className="games-status load-status" role="alert">
              {t(($) => $.profile.notFound)}
            </p>
          ) : (
            <Profile key={profile.publicId} profile={profile} />
          )
        }
      </LoadedView>
    </main>
  );
}

function Profile({ profile }: { profile: PublicProfile }) {
  const { t, i18n } = useTranslation();
  const { publicId } = profile;
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "long" }).format(profile.createdAt);
  const fetchPage = useCallback(
    async (query: { limit: string; before?: string }, signal: AbortSignal): Promise<FinishedGamesResponse> => {
      // A variable, not a literal in the call: the typed client sends `query`, but a route with a path parameter doesn't list it.
      const args = { param: { publicId }, query };
      const response = await api.api.profiles[":publicId"].games.$get(args, { init: { signal } });
      throwIfRateLimited(response);
      if (!response.ok) throw new Error(String(response.status));
      return (await response.json()) as FinishedGamesResponse;
    },
    [publicId],
  );
  return (
    <>
      <p className="profile-joined">{t(($) => $.profile.joined, { date })}</p>
      <PagedGames fetchPage={fetchPage} empty={t(($) => $.profile.noGames)} />
    </>
  );
}
