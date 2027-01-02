import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import logoUrl from "../../../Mush/www/img/design/logo_welcome.png?url";
import "./site-page.css";

/**
 * The head of a site page (finished games, staff): the logo at the top centre, linking back to the lobby, with the
 * page's title centred under it. `hideHeading` keeps the title for screen readers only (the finished game page, whose
 * end screen heads it).
 */
export function SitePageHeader({ heading, hideHeading = false }: { heading: string; hideHeading?: boolean }) {
  const { t } = useTranslation();
  return (
    <header className="site-page-header">
      <Link className="site-page-logo" to="/" aria-label={t(($) => $.siteNav.lobby)}>
        <img src={logoUrl} alt="" />
      </Link>
      <h1 className={hideHeading ? "sr-only" : undefined}>{heading}</h1>
    </header>
  );
}
