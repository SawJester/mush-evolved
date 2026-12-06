import { Dialog } from "@base-ui/react/dialog";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_NAME_LENGTH } from "@mush2/shared";
import { DialogHeader } from "../hud/DialogHeader.tsx";
import { type Account, AccountDetails } from "./AccountDetails.tsx";
import "../hud/settings.css";
import "./account.css";

/**
 * The lobby's account button (#66): the signed-in player's display name, opening a dialog with `AccountDetails`.
 * `onChange` reloads the account after a rename or logout.
 */
export function AccountButton({ account, onChange }: { account: Account; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="account-button" aria-label={t("account.button", { name: account.displayName })}>
        <span className="account-button-name">{account.displayName}</span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="settings-backdrop" />
        <Dialog.Popup className="account-popup">
          <DialogHeader heading={t("account.title")} closeLabel={t("account.close")} />
          <AccountDetails
            account={account}
            onChange={onChange}
            onLoggedOut={async () => {
              setOpen(false);
              await onChange();
            }}
          />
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
