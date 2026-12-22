// Phone layout only: switches which of the three panels is on screen.
// Plain buttons rather than Base UI Tabs, because on desktop all three panels
// are visible at once and Tabs.Panel would hide them.

import { memo } from "react";
import type { PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { TAB_ICONS } from "../art/assets.ts";
import { useReadSnapshot } from "../chatRead.ts";
import { hasUnreadDanger, unreadKeys, useLogRead, type LogViewPart } from "../logRead.ts";
import { hasAnyUnreadMention, totalUnread } from "./chatTabs.ts";

export type MobilePanel = "inspect" | "room" | "itrackie";

const BUTTONS = [
  { panel: "inspect", icon: TAB_ICONS.inspect },
  { panel: "room", icon: TAB_ICONS.room },
  { panel: "itrackie", icon: TAB_ICONS.itrackie },
] as const satisfies readonly { panel: MobilePanel; icon?: string }[];

export const BottomNav = memo(function BottomNav({
  panel,
  onChange,
  view,
}: {
  panel: MobilePanel;
  onChange: (panel: MobilePanel) => void;
  view: Pick<PlayerView, "readChannels" | "chatCounts" | "chatUnheard"> & { you?: Partial<Pick<PlayerView["you"], "mentions">> } & LogViewPart;
}) {
  const { t } = useTranslation();
  const read = useReadSnapshot();
  const logRead = useLogRead();
  // The iTrackie's chat plus its Room tab's unread room log lines (#513).
  const unread = (read ? totalUnread(view, read) : 0) + unreadKeys(view, logRead).length;
  const mention = read ? hasAnyUnreadMention(view, read) : false;
  const alert = hasUnreadDanger(view, logRead) || mention;
  return (
    <nav className="bottom-nav" aria-label={t(($) => $.nav.panels)}>
      {BUTTONS.map((b) => {
        const badge = b.panel === "itrackie" ? unread : 0;
        const badgeAlert = b.panel === "itrackie" && alert;
        const badgeMention = b.panel === "itrackie" && mention;
        const name = t(($) => $.nav[b.panel]);
        const ariaLabel = badge > 0 ? (badgeMention ? t(($) => $.itrackie.unreadTabMention, { name, count: badge }) : t(($) => $.itrackie.unreadTab, { name, count: badge })) : undefined;
        return (
          <button
            type="button"
            key={b.panel}
            className="bottom-nav-button"
            aria-current={b.panel === panel ? "page" : undefined}
            aria-label={ariaLabel}
            onClick={() => onChange(b.panel)}
          >
            <img className="tab-icon" src={b.icon} alt="" /> {name}
            {badge > 0 && (
              <span className={badgeAlert ? "tab-badge alert" : "tab-badge"} aria-hidden="true">
                {badge > 99 ? "99+" : badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}, (a, b) => {
  const [v, w] = [a.view, b.view];
  return (
    a.panel === b.panel &&
    a.onChange === b.onChange &&
    v.readChannels === w.readChannels &&
    v.chatCounts === w.chatCounts &&
    v.chatUnheard === w.chatUnheard &&
    v.you?.mentions === w.you?.mentions &&
    v.log === w.log &&
    v.you?.room === w.you?.room &&
    v.you?.id === w.you?.id &&
    v.you?.alive === w.you?.alive
  );
});
