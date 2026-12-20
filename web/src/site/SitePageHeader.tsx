import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { useMe } from "../account/api.ts";
import { StandingBanner } from "../sanctions/StandingBanner.tsx";
import logoUrl from "../../../Mush/www/img/design/logo_welcome.png?url";
import "./site-page.css";

/**
 * The head of a site page (finished games, staff): the logo at the top centre, linking back to the lobby, with the
 * page's title centred under it, and the account's ban if it has one (#661).
 */
export function SitePageHeader({ heading }: { heading: string }) {
  const { t } = useTranslation();
  const { me } = useMe();
  const { pathname } = useLocation();
  const standing = me?.status === "signed_in" ? me.account.standing : null;
  return (
    <header className="site-page-header">
      <Link className="site-page-logo" to="/" aria-label={t(($) => $.siteNav.lobby)}>
        <img src={logoUrl} alt="" />
      </Link>
      <h1>{heading}</h1>
      {standing && <StandingBanner standing={standing} link={pathname !== "/sanctions"} />}
    </header>
  );
}
