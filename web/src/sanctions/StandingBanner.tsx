// The player's ban, shown in the lobby and at the head of site pages (#661): which ban, the rule and reason it cites,
// when it ends, and a link to the player's sanctions. Never names who issued it (the standing carries no such field).

import type { AccountStanding, StandingBan } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatTime, ruleName } from "./text.ts";
import "./sanctions.css";

/**
 * The account's active ban, or nothing. A site ban covers everything a game ban does, so only it shows when both
 * are in force. `link` false leaves out the link to /sanctions (on that page itself).
 */
export function StandingBanner({ standing, link = true }: { standing: AccountStanding; link?: boolean }) {
  const { t, i18n } = useTranslation();
  const site = standing.siteBan !== null;
  const ban: StandingBan | null = standing.siteBan ?? standing.gameBan;
  if (!ban) return null;
  const which = site ? "siteBan" : "gameBan";
  return (
    <section className="standing-banner" aria-labelledby="standing-banner-heading">
      <h2 id="standing-banner-heading">{t(($) => $.sanctions[which].heading)}</h2>
      <p>{ban.until === null ? t(($) => $.sanctions.permanentBan) : t(($) => $.sanctions.until, { time: formatTime(i18n.resolvedLanguage, ban.until) })}</p>
      <p>{t(($) => $.sanctions.rule, { rule: ruleName(i18n.resolvedLanguage, ban.ruleCode) })}</p>
      {ban.reason && <p className="standing-reason">{t(($) => $.sanctions.reason, { reason: ban.reason })}</p>}
      <p>{t(($) => $.sanctions[which].body)}</p>
      {link && <Link to="/sanctions">{t(($) => $.sanctions.link)}</Link>}
    </section>
  );
}
