// One row in a list that opens a thread-like view: a global chat thread, a private channel, a feature. A `.list-row`
// (primitives.css) with an icon, the name, an optional detail (a message or member count) and the unread chip.

import type { ReactNode } from "react";

export function ThreadRow({
  icon,
  iconAlt = "",
  name,
  detail,
  unread,
  disabled,
  onOpen,
}: {
  icon: string;
  /** Empty (decorative) unless the icon says something the name doesn't, like a tapped channel's. */
  iconAlt?: string;
  name: ReactNode;
  detail?: ReactNode;
  /** An `UnreadChip` or `UnreadCount`, last in the row. */
  unread?: ReactNode;
  disabled?: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button type="button" className="list-row thread-row" disabled={disabled} onClick={onOpen}>
        <img className="tab-icon" src={icon} alt={iconAlt} />
        <span className="thread-name">{name}</span>
        {detail != null && <span className="thread-count sub">{detail}</span>}
        {unread}
      </button>
    </li>
  );
}
