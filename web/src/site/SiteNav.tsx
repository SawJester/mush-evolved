import { Dialog } from "@base-ui/react/dialog";
import { wikiHomeUrl } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, useLocation } from "react-router";
import { AccountButton } from "../account/AccountButton.tsx";
import { useMe } from "../account/api.ts";
import { CONDUCT_PATH } from "../conduct/path.ts";
import { Hint } from "../hud/IconButton.tsx";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.tsx";
import { PRIVACY_PATH } from "../privacy/path.ts";
import { useMobile } from "../useMobile.ts";
import { ArtImg } from "../art/ArtImg.tsx";
import { WIKI_ICON } from "../art/assets.ts";
import staffIcon from "../../../Mush/www/img/icons/ui/marteau.png?url";
import conductIcon from "../../../Mush/www/img/icons/ui/guide.png?url";
import lobbyIcon from "../../../Mush/www/img/icons/ui/neron.png?url";
import notificationsIcon from "../../../Mush/www/img/icons/ui/private.png?url";
import watchIcon from "../../../Mush/www/img/icons/ui/camera.png?url";
import gamesIcon from "../../../Mush/www/img/icons/ui/wall.png?url";
import "./site-nav.css";

/** Pages without the site nav: the game, a replay and a watched ship (the game view again), and the dev-only ship editor and design kit. */
const NO_NAV = [/^\/play(\/|$)/, /^\/replay(\/|$)/, /^\/watch\/./, /^\/editor(\/|$)/, /^\/design-kit-mush2(\/|$)/];

/**
 * The site's navigation, mounted once in main.tsx for every page but those in `NO_NAV`, so a new page gets it without
 * doing anything. A sidebar on the left on desktop (the page moves right of it: site-nav.css), a drawer from the left
 * behind a menu button on phones. Both run the viewport's full height, flush with its left edge, in the Inspect panel's
 * look with its rim and glow on the right edge only; the links are drawn like item attributes' dark chips. A row heads
 * it: the account button (the player's name, or "Sign in"), drawn as a nav row, and for a signed-in player the
 * notifications button with its unread badge (#665). Each link has an icon before its label (`NavIcon` below).
 */
export function SiteNav() {
  const { pathname } = useLocation();
  // A separate component, so the hidden pages don't ask the server for the account.
  return NO_NAV.some((path) => path.test(pathname)) ? null : <SiteNavShown />;
}

function SiteNavShown() {
  const { t } = useTranslation();
  const mobile = useMobile();
  const [open, setOpen] = useState(false);
  const { me, refresh } = useMe();
  const account = me?.status === "signed_in" ? me.account : null;
  // Once /api/me has answered; not while signing up (the lobby's name step), when there is no account to show yet.
  const accountButton = me && me.status !== "signup" && (
    <div className="site-nav-account-row">
      <AccountButton nav account={account} onChange={refresh} />
      {account && <NotificationsButton unread={account.unreadNotifications} onNavigate={() => setOpen(false)} />}
    </div>
  );
  const staff = (account?.staffRoles.length ?? 0) > 0;
  if (!mobile)
    return (
      <nav className="site-nav site-nav-sidebar" aria-label={t(($) => $.siteNav.label)}>
        {accountButton}
        <NavLinks staff={staff} />
        <LanguageSwitcher inline />
        <PrivacyLink />
        <BuildInfo />
      </nav>
    );
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="site-nav-trigger" aria-label={t(($) => $.menu.open)}>
        <svg className="menu-trigger-icon" width="16" height="12" viewBox="0 0 16 12" aria-hidden="true">
          <path d="M0 1h16M0 6h16M0 11h16" stroke="currentColor" strokeWidth="2" />
        </svg>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="site-nav-backdrop" />
        <Dialog.Popup className="site-nav site-nav-drawer">
          <div className="site-nav-head">
            <Dialog.Title className="site-nav-title">{t(($) => $.menu.open)}</Dialog.Title>
            <Dialog.Close className="site-nav-close" aria-label={t(($) => $.siteNav.close)}>
              ×
            </Dialog.Close>
          </div>
          {accountButton}
          <nav aria-label={t(($) => $.siteNav.label)}>
            <NavLinks staff={staff} onNavigate={() => setOpen(false)} />
          </nav>
          <LanguageSwitcher inline />
          <PrivacyLink onNavigate={() => setOpen(false)} />
          <BuildInfo />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * A link to the notifications page (#665), drawn as a regular icon button, with the unread count as a badge (also in
 * its accessible name). The count is `/api/me`'s; it is asked again on returning to the tab, never on a timer.
 */
function NotificationsButton({ unread, onNavigate }: { unread: number; onNavigate: () => void }) {
  const { t } = useTranslation();
  const label = unread > 0 ? t(($) => $.notifications.navUnread, { count: unread }) : t(($) => $.notifications.nav);
  return (
    <Hint label={label}>
      <NavLink className="icon-regular site-nav-notifications" to="/notifications" aria-label={label} onClick={onNavigate}>
        <img src={notificationsIcon} alt="" />
        {unread > 0 && (
          <span className="tab-badge alert" aria-hidden="true">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </NavLink>
    </Hint>
  );
}

/** The privacy page's link (#966), small, between the language picker and the build line. */
function PrivacyLink({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <p className="site-nav-privacy">
      <Link to={PRIVACY_PATH} onClick={onNavigate}>
        {t(($) => $.siteNav.privacy)}
      </Link>
    </p>
  );
}

const REPO = "https://github.com/nearbear/mush-evolved";

/**
 * A small line under the language picker: the release (its tag, which is the GitHub Release's name, linking to it; left out
 * when the build isn't a release deploy), the build (the commit, shortened, linking to it; "dev" on the dev server) and a
 * link to the repository on GitHub. The game's version (`STATE_VERSION`, with the `siteNav.version` string) isn't shown.
 */
function BuildInfo() {
  const { t } = useTranslation();
  const commit = /^[0-9a-f]{40}/.exec(__RULES_VERSION__)?.[0];
  return (
    <p className="site-nav-build">
      {__RELEASE_TAG__ && (
        <>
          <a href={`${REPO}/releases/tag/${__RELEASE_TAG__}`} target="_blank" rel="noreferrer">
            {__RELEASE_TAG__}
          </a>
          {" · "}
        </>
      )}
      {commit ? (
        <a href={`${REPO}/commit/${commit}`} target="_blank" rel="noreferrer">
          {__RULES_VERSION__.replace(commit, commit.slice(0, 7))}
        </a>
      ) : (
        __RULES_VERSION__
      )}
      {" · "}
      <a href={REPO} target="_blank" rel="noreferrer">
        {t(($) => $.siteNav.source)}
      </a>
    </p>
  );
}

/**
 * A nav link's icon, before its label: a 16px Mush UI icon at the UI scale (site-nav.css), decorative since the label
 * names the page.
 */
function NavIcon({ src }: { src: string }) {
  return <ArtImg className="site-nav-icon" src={src} fit="center" />;
}

function NavLinks({ staff, onNavigate }: { staff: boolean; onNavigate?: () => void }) {
  const { t, i18n } = useTranslation();
  return (
    <>
      <ul className="site-nav-links">
        <li>
          <NavLink className="site-nav-link" to="/" end onClick={onNavigate}>
            <NavIcon src={lobbyIcon} />
            {t(($) => $.siteNav.lobby)}
          </NavLink>
        </li>
        <li>
          <NavLink className="site-nav-link" to="/games" onClick={onNavigate}>
            <NavIcon src={gamesIcon} />
            {t(($) => $.games.lobbyLink)}
          </NavLink>
        </li>
        <li>
          <NavLink className="site-nav-link" to="/watch" onClick={onNavigate}>
            <NavIcon src={watchIcon} />
            {t(($) => $.watchList.navLink)}
          </NavLink>
        </li>
        <li>
          {/* A separate static site, not a route of this app, so a plain link; a new tab, like the other links out. */}
          <a className="site-nav-link" href={wikiHomeUrl(i18n.resolvedLanguage ?? "en")} target="_blank" rel="noopener noreferrer" onClick={onNavigate}>
            <NavIcon src={WIKI_ICON} />
            {t(($) => $.siteNav.wiki)}
          </a>
        </li>
        <li>
          <NavLink className="site-nav-link" to={CONDUCT_PATH} onClick={onNavigate}>
            <NavIcon src={conductIcon} />
            {t(($) => $.siteNav.conduct)}
          </NavLink>
        </li>
        {staff && (
          <li>
            <NavLink className="site-nav-link" to="/staff" onClick={onNavigate}>
              <NavIcon src={staffIcon} />
              {t(($) => $.staff.navLink)}
            </NavLink>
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
