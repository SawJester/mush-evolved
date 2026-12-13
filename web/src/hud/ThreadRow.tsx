// One row in a list that opens a thread-like view: a global chat thread, a private channel, a feature. A `.list-row`
// (primitives.css) with an icon, the name, an optional detail (a message count) and the unread chip.
// A `stacked` row (a global chat thread, feature or private channel) puts the name across the top and, under it, the
// detail on the left with the unread chip beside it, and when it was last posted in on the right; its icon is 32×32
// like an author's bust or an icon button, so every row in the list lines up.

import type { ReactNode } from "react";

export function ThreadRow({
  icon,
  iconAlt = "",
  bust,
  smooth,
  iconButton,
  name,
  detail,
  unread,
  disabled,
  stacked,
  when,
  onOpen,
}: {
  icon: string;
  /** Empty (decorative) unless the icon says something the name doesn't, like a tapped channel's. */
  iconAlt?: string;
  /** The icon is a character's bust (a thread's author, #516), shown larger than a UI icon. */
  bust?: boolean;
  /** The icon is drawn with regular (smoothed) scaling instead of pixelated, like a planet's picture. */
  smooth?: boolean;
  /** The icon is drawn as a regular (32px) icon button, so a row (a private channel or a free channel slot) reads as
   * clickable. The whole row is still the one button. */
  iconButton?: boolean;
  name: ReactNode;
  detail?: ReactNode;
  /** An `UnreadChip` or `UnreadCount`, last in the row. */
  unread?: ReactNode;
  disabled?: boolean;
  /** The name gets its own line, with the detail, unread chip and `when` on a line under it. */
  stacked?: boolean;
  /** When the row's channel was last posted in, like "Day 2 · Cycle 5" (stacked rows only). */
  when?: ReactNode;
  onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" className={stacked ? "list-row thread-row stacked" : "list-row thread-row"} disabled={disabled} onClick={onOpen}>
        {iconButton ? (
          <span className="icon-regular">
            <img src={icon} alt={iconAlt} />
          </span>
        ) : (
          <img className={`tab-icon${bust ? " thread-bust" : ""}${smooth ? " smooth-icon" : ""}`} src={icon} alt={iconAlt} />
        )}
        {stacked ? (
          <span className="thread-text">
            <span className="thread-name">{name}</span>
            <span className="thread-meta">
              {detail != null && <span className="thread-count sub">{detail}</span>}
              {unread}
              {when != null && <span className="thread-when sub">{when}</span>}
            </span>
          </span>
        ) : (
          <>
            <span className="thread-name">{name}</span>
            {detail != null && <span className="thread-count sub">{detail}</span>}
            {unread}
          </>
        )}
      </button>
    </li>
  );
}
