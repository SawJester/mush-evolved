import { Dialog } from "@base-ui/react/dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useMobile } from "../useMobile.ts";
import "./site-nav.css";

/**
 * The site's navigation, on every page but the game (and its replay), the ship editor and the design kit: a sidebar on
 * the left on desktop, a drawer from the left behind a menu button on phones. Both run the viewport's full height,
 * flush with its left edge, in the Inspect panel's look with its rim and glow on the right edge only; the links are
 * drawn like item attributes' dark chips.
 */
export function SiteNav({ staff = false }: { /** Show the staff page's link (#352): the account has a staff role. */ staff?: boolean }) {
  const { t } = useTranslation();
  const mobile = useMobile();
  const [open, setOpen] = useState(false);
  if (!mobile) return <nav className="site-nav site-nav-sidebar" aria-label={t("siteNav.label")}><NavLinks staff={staff} /></nav>;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="site-nav-trigger" aria-label={t("menu.open")}>
        <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
          <path d="M0 1h16M0 6h16M0 11h16" stroke="currentColor" strokeWidth="2" />
        </svg>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="site-nav-backdrop" />
        <Dialog.Popup className="site-nav site-nav-drawer">
          <div className="site-nav-head">
            <Dialog.Title className="site-nav-title">{t("menu.open")}</Dialog.Title>
            <Dialog.Close className="site-nav-close" aria-label={t("siteNav.close")}>
              ×
            </Dialog.Close>
          </div>
          <nav aria-label={t("siteNav.label")}>
            <NavLinks staff={staff} onNavigate={() => setOpen(false)} />
          </nav>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function NavLinks({ staff, onNavigate }: { staff: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <ul className="site-nav-links">
        <li>
          <Link className="site-nav-link" to="/games" onClick={onNavigate}>
            {t("games.lobbyLink")}
          </Link>
        </li>
        {staff && (
          <li>
            <Link className="site-nav-link" to="/staff" onClick={onNavigate}>
              {t("staff.navLink")}
            </Link>
          </li>
        )}
      </ul>
      {import.meta.env.DEV && (
        // Dev servers only: never in a production bundle's pages. English only, so no translations.
        <ul className="site-nav-links site-nav-dev">
          <li>
            <Link className="site-nav-link" to="/editor" onClick={onNavigate}>
              Ship editor {/* i18n-ignore: dev servers only */}
            </Link>
          </li>
          <li>
            <Link className="site-nav-link" to="/design-kit-mush2" onClick={onNavigate}>
              Design kit {/* i18n-ignore: dev servers only */}
            </Link>
          </li>
        </ul>
      )}
    </>
  );
}
