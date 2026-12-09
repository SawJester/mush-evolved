import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import logoUrl from "../../../Mush/www/img/design/logo_welcome.png?url";
import "./site-page.css";

/**
 * The head of a site page (finished games, staff): the logo at the top centre, linking back to the lobby, with the
 * page's title centred under it.
 */
export function SitePageHeader({ heading }: { heading: string }) {
  const { t } = useTranslation();
  return (
    <header className="site-page-header">
      <Link className="site-page-logo" to="/" aria-label={t("siteNav.lobby")}>
        <img src={logoUrl} alt="" />
      </Link>
      <h1>{heading}</h1>
    </header>
  );
}
