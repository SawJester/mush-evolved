// The notices about the player's account that stay until closed, as toasts on every page (Toasts.tsx): an active ban
// (#661) and being taken off a ship in pre-selection for inactivity (#714). Both come from `/api/me`.

import type { AccountStanding, StandingBan } from "@mush2/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { api, useMe } from "../account/api.ts";
import { showError, showNotice } from "../Toasts.tsx";
import { formatTime, ruleName } from "./text.ts";
import "./sanctions.css";

type ActiveBan = { which: "siteBan" | "gameBan"; ban: StandingBan };

/** The ban to tell the player about. A site ban covers everything a game ban does, so it wins when both are in force. */
export function activeBan(standing: AccountStanding): ActiveBan | null {
  if (standing.siteBan) return { which: "siteBan", ban: standing.siteBan };
  if (standing.gameBan) return { which: "gameBan", ban: standing.gameBan };
  return null;
}

const CLOSED_BAN_KEY = "mush2.closedBan";

/** Whether this ban's toast was closed on this device. A new ban has a new id, so it shows again. */
function wasBanClosed(sanctionId: number): boolean {
  try {
    return localStorage.getItem(CLOSED_BAN_KEY) === String(sanctionId);
  } catch {
    return false; // storage blocked: shown again on the next load
  }
}

function rememberBanClosed(sanctionId: number): void {
  try {
    localStorage.setItem(CLOSED_BAN_KEY, String(sanctionId));
  } catch {
    // storage blocked: closed until the page reloads
  }
}

/** Marks inactivity notices up to `id` read, and no other kind. */
async function markInactiveKickRead(id: number): Promise<boolean> {
  const response = await api.api.notifications.read.$post({ json: { upTo: id, kind: "inactive_kick" } });
  return response.ok;
}

/** Shows the account's notices as toasts. Draws nothing itself; mounted once, beside the routes (main.tsx). */
export function AccountNotices() {
  const { me, refresh } = useMe();
  const account = me?.status === "signed_in" ? me.account : null;
  const active = account && activeBan(account.standing);
  const which = active?.which;
  const ban = active?.ban;
  const banId = ban?.sanctionId;
  const kickId = account?.inactiveKick ?? null;
  // Counts failed tries to mark the kick notice read, so the toast comes back to be closed again.
  const [failures, setFailures] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every /api/me answer has a new `ban` object; only another ban is a new toast.
  useEffect(() => {
    if (!which || !ban || wasBanClosed(ban.sanctionId)) return;
    return showNotice({
      id: "ban",
      heading: <BanHeading which={which} />,
      body: <BanDetails which={which} ban={ban} />,
      onClose: () => rememberBanClosed(ban.sanctionId),
    });
  }, [which, banId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `failures` shows the toast again after a failed close.
  useEffect(() => {
    if (kickId === null) return;
    return showNotice({
      id: "inactive-kick",
      heading: <InactiveKickHeading />,
      body: <InactiveKickDetails />,
      automatic: true,
      onClose: async () => {
        const ok = await markInactiveKickRead(kickId).catch(() => false);
        if (ok) await refresh();
        else setFailures((n) => n + 1);
      },
    });
  }, [kickId, failures, refresh]);

  const { t } = useTranslation();
  useEffect(() => {
    if (failures > 0) showError(t(($) => $.lobby.inactiveKick.failed));
  }, [failures, t]);

  return null;
}

// The toasts' text is components, not strings, so it follows the language while a toast is open.

function BanHeading({ which }: { which: ActiveBan["which"] }) {
  const { t } = useTranslation();
  return t(($) => $.sanctions[which].heading);
}

/** When the ban ends, the rule and reason it cites, and what it stops. Never who issued it (the standing has no such field). */
export function BanDetails({ which, ban }: ActiveBan) {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const language = i18n.resolvedLanguage;
  const end = ban.until === null ? t(($) => $.sanctions.permanentBan) : t(($) => $.sanctions.until, { time: formatTime(language, ban.until) });
  // In the game the link opens a new tab, so it doesn't leave the ship.
  const newTab = pathname === "/play" ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <>
      <p>{end}</p>
      <p>{t(($) => $.sanctions.rule, { rule: ruleName(language, ban.ruleCode) })}</p>
      {ban.reason && <p className="standing-reason">{t(($) => $.sanctions.reason, { reason: ban.reason })}</p>}
      <p>{t(($) => $.sanctions[which].body)}</p>
      {pathname !== "/sanctions" && (
        <Link to="/sanctions" {...newTab}>
          {t(($) => $.sanctions.link)}
        </Link>
      )}
    </>
  );
}

function InactiveKickHeading() {
  const { t } = useTranslation();
  return t(($) => $.lobby.inactiveKick.heading);
}

function InactiveKickDetails() {
  const { t } = useTranslation();
  return <p>{t(($) => $.lobby.inactiveKick.body)}</p>;
}

/** Why the lobby's ships are disabled, in one line: it stays when the ban's toast has been closed. */
export function BanLine({ standing }: { standing: AccountStanding }) {
  const { t } = useTranslation();
  const active = activeBan(standing);
  if (!active) return null;
  return (
    <p className="ban-line">
      {t(($) => $.sanctions[active.which].heading)} <Link to="/sanctions">{t(($) => $.sanctions.link)}</Link>
    </p>
  );
}
