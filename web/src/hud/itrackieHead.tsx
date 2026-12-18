// The iTrackie's header (owner, 2026-12-13): one title-bar band holding the title row (title, its buttons and the ⋯
// menu at the right), then the open feed's controls: the Room tab's Room, Personal and Both chips or a private channel's
// members, then a channel's page bar, always last. The feeds live in their tab panels, so each portals its controls
// into the header's slot while it is the one on screen (`active`). Outside an iTrackie (no slot provider) the controls
// render in place above the feed.

import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** The header's slot element: undefined outside an iTrackie, null until it has mounted. */
export const ITrackieHeadSlot = createContext<HTMLElement | null | undefined>(undefined);

/** A feed's header controls: in the iTrackie's header while `active`, otherwise above the feed. */
export function HeadTools({ active, children }: { active: boolean; children: ReactNode }) {
  const slot = useContext(ITrackieHeadSlot);
  if (slot === undefined) return <div className="feed-tools">{children}</div>;
  return active && slot ? createPortal(children, slot) : null;
}
