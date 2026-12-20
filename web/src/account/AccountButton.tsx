import { Dialog } from "@base-ui/react/dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { AUTH_PROVIDERS, MAX_NAME_LENGTH } from "@mush2/shared";
import { DialogHeader } from "../hud/DialogHeader.tsx";
import { type Account, AccountDetails } from "./AccountDetails.tsx";
import { PROVIDER_NAMES, startSignIn } from "./api.ts";
import "../hud/settings.css";
import "./account.css";

/**
 * The lobby's account button (#66): the signed-in player's display name, opening a dialog with `AccountDetails`.
 * Signed out (`account` null) it reads "Sign in" and the dialog offers each provider's sign-in instead.
 * `onChange` reloads the account after a rename or logout. `nav` draws it as a site nav row (#665): just the name (or
 * "Sign in"). Once avatars exist (chosen from a fixed set: the game's characters or chosen icons), the player's avatar
 * goes before the name as the row's icon, like the other nav links' (`.site-nav-icon`).
 */
export function AccountButton({ account, onChange, nav = false }: { account: Account | null; onChange: () => Promise<void>; nav?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className={nav ? "site-nav-link site-nav-account" : "account-button"}
        aria-label={account ? t(($) => $.account.button, { name: account.displayName }) : nav ? t(($) => $.account.signIn) : undefined}
      >
        <span className={nav ? "site-nav-account-name" : "account-button-name"}>{account ? account.displayName : t(($) => $.account.signIn)}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="settings-backdrop" />
        <Dialog.Popup className="account-popup">
          <DialogHeader heading={t(($) => $.account.title)} closeLabel={t(($) => $.account.close)} />
          {account ? (
            <AccountDetails
              account={account}
              onChange={onChange}
              onNavigate={() => setOpen(false)}
              onLoggedOut={async () => {
                setOpen(false);
                await onChange();
              }}
            />
          ) : (
            <section className="account-section">
              <ul className="account-methods">
                {AUTH_PROVIDERS.map((provider) => (
                  <li key={provider}>
                    <button type="button" onClick={() => startSignIn(provider)}>
                      {t(($) => $.account.signInWith, { provider: PROVIDER_NAMES[provider] })}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {import.meta.env.DEV && (
            // Dev sign-in (#287), dev servers only: a plain GET form to /auth/dev, which signs in as that name and
            // redirects back to the lobby. English only, so no translations.
            <section className="account-section" aria-labelledby="account-dev-heading">
              <h2 id="account-dev-heading">Dev sign-in</h2> {/* i18n-ignore: dev servers only */}
              <form className="account-devsignin" method="get" action="/auth/dev">
                <input name="name" required maxLength={MAX_NAME_LENGTH} defaultValue={__DEV_SIGN_IN_NAME__.slice(0, MAX_NAME_LENGTH)} placeholder="Name" aria-label="Dev sign-in name" /> {/* i18n-ignore: dev servers only */}
                <button type="submit">Sign in</button> {/* i18n-ignore: dev servers only */}
              </form>
            </section>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
