import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { AUTH_PROVIDERS, type MeResponse } from "@mush2/shared";
import { logout, PROVIDER_NAMES, rename, setDoubleMushOdds, startSignIn } from "./api.ts";
import { NameForm } from "./NameForm.tsx";
import "./account.css";

export type Account = Extract<MeResponse, { status: "signed_in" }>["account"];

/**
 * The account's details and controls (#66), shared by the lobby's account dialog and the in-game settings (#321):
 * the display name and renaming (once a day, #284), adding the sign-in method not linked yet, the private double Mush
 * odds setting (#688), and logging out.
 * `onChange` reloads the account after a rename or a setting change; `onLoggedOut` runs after logging out. A site-banned account can't
 * rename (#661), and outside a game the details link to the player's public profile (#806) and their sanctions.
 */
export function AccountDetails({
  account,
  onChange,
  onLoggedOut,
  inGame = false,
  onNavigate,
}: {
  account: Account;
  onChange: () => Promise<void>;
  onLoggedOut: () => Promise<void> | void;
  /** On a ship: a rename doesn't change the name the ship already knows you by, so say so. */
  inGame?: boolean;
  /** Runs when a link leaves for another page (the lobby's dialog closes). */
  onNavigate?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [renamed, setRenamed] = useState(false);
  const renameAt = account.renameAllowedAt !== null && account.renameAllowedAt > Date.now() ? account.renameAllowedAt : null;
  const canRename = account.standing.siteBan === null && renameAt === null;
  const time = renameAt === null ? "" : new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: "medium", timeStyle: "short" }).format(renameAt);

  return (
    <>
      <section className="account-section" aria-labelledby="account-name-heading">
        <h2 id="account-name-heading">{t(($) => $.account.nameHeading)}</h2>
        <div className="account-name-row">
          <p className="account-name">{account.displayName}</p>
          {canRename && !renaming && (
            <button type="button" onClick={() => setRenaming(true)}>
              {t(($) => $.account.changeName)}
            </button>
          )}
        </div>
        {renamed && <p role="status">{t(($) => (inGame ? $.account.renamedInGame : $.account.renamed))}</p>}
        {account.standing.siteBan !== null ? (
          <p className="account-note">{t(($) => $.sanctions.renameBanned)}</p>
        ) : renameAt !== null ? (
          <p className="account-note">{t(($) => $.account.errors.too_soon, { time })}</p>
        ) : renaming ? (
          <NameForm
            initial={account.displayName}
            label={t(($) => $.account.newName)}
            submitLabel={t(($) => $.account.rename)}
            autoFocus
            onSubmit={async (name) => {
              const result = await rename(name);
              // Too soon (renamed on another device): reloading the account shows when it is allowed.
              if (result.ok || result.reason === "too_soon") {
                await onChange();
                setRenaming(false);
                setRenamed(result.ok);
                return null;
              }
              return result.reason;
            }}
            secondary={
              <button type="button" onClick={() => setRenaming(false)}>
                {t(($) => $.account.cancel)}
              </button>
            }
          >
            <p className="account-note">{t(($) => $.account.renameWarning)}</p>
            {inGame && <p className="account-note">{t(($) => $.account.renameNextShip)}</p>}
          </NameForm>
        ) : null}
      </section>
      <section className="account-section" aria-labelledby="account-methods-heading">
        <h2 id="account-methods-heading">{t(($) => $.account.methodsHeading)}</h2>
        <ul className="account-methods">
          {AUTH_PROVIDERS.map((provider) => (
            <li key={provider}>
              {account.providers.includes(provider) ? (
                <span>{t(($) => $.account.linked, { provider: PROVIDER_NAMES[provider] })}</span>
              ) : (
                <button type="button" onClick={() => startSignIn(provider, true)}>
                  {t(($) => $.account.addMethod, { provider: PROVIDER_NAMES[provider] })}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <DoubleMushOddsToggle account={account} onChange={onChange} />
      {!inGame && (
        <section className="account-section">
          <Link to={`/players/${account.publicId}`} onClick={onNavigate}>{t(($) => $.profile.link)}</Link>
          <Link to="/sanctions" onClick={onNavigate}>{t(($) => $.sanctions.link)}</Link>
        </section>
      )}
      <section className="account-section account-logout-section">
        {inGame && <p className="account-note">{t(($) => $.account.logoutInGame)}</p>}
        <button
          type="button"
          className="big account-logout"
          onClick={async () => {
            await logout().catch(() => undefined);
            await onLoggedOut();
          }}
        >
          {t(($) => $.account.logout)}
        </button>
      </section>
    </>
  );
}

/**
 * The account's private "enter my name twice in the Mush draw" setting (#688). It applies on change, like the rest of
 * Settings: the box shows the new value at once and goes back if the server refuses. A site-banned account can't change
 * it (the server refuses every such change), so the box is disabled.
 */
function DoubleMushOddsToggle({ account, onChange }: { account: Account; onChange: () => Promise<void> }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<boolean | null>(null);
  const [failed, setFailed] = useState<"rate_limited" | "other" | null>(null);
  const checked = pending ?? account.doubleMushOdds;
  return (
    <section className="account-section">
      <label className="account-toggle">
        <input
          type="checkbox"
          checked={checked}
          disabled={pending !== null || account.standing.siteBan !== null}
          onChange={async (e) => {
            const on = e.target.checked;
            setPending(on);
            setFailed(null);
            try {
              const result = await setDoubleMushOdds(on);
              if (!result.ok) setFailed(result.reason === "rate_limited" ? "rate_limited" : "other");
              await onChange();
            } catch {
              setFailed("other");
            } finally {
              setPending(null);
            }
          }}
        />
        {t(($) => $.account.doubleMushOdds)}
      </label>
      {failed !== null && <p role="alert" className="account-note">{t(($) => (failed === "rate_limited" ? $.account.errors.rate_limited : $.account.settingFailed))}</p>}
    </section>
  );
}
