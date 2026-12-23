// The terminal frame as a modal, the owner's preferred modal style (web/CLAUDE.md): the iTrackie's glowing kit-panel
// around the light cut card, a fixed title bar (title left, × right), a scrolling body, and the gold outline
// (TabOutline) from the title bar down. The styles are in terminal.css and settings.css.
// The caller keeps Dialog.Root (open state, and a Dialog.Trigger if it has one) and puts this inside it; `children` is
// the body. A body that is a single `.settings-tabs` Tabs.Root puts its tabs on the tab line (SettingsDialog).
// Terminals use TerminalFrame instead, whose title bar also has the login and the terminal's icon.

import { Dialog } from "@base-ui/react/dialog";
import { type ReactNode, type RefObject, useRef } from "react";
import { DialogHeader } from "./DialogHeader.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { useTabRowHeight } from "./useTabRowHeight.ts";
import "./settings.css";
import "./terminal.css";

export function FramedDialog({
  heading,
  closeLabel,
  className,
  backdropClassName,
  actions,
  initialFocus,
  children,
}: {
  heading: string;
  closeLabel: string;
  /** Extra classes on the popup, e.g. for its width. */
  className?: string;
  /** Extra classes on the backdrop, e.g. a higher z-index when opening above another modal. */
  backdropClassName?: string;
  /** Buttons in the title bar, between the title and close. */
  actions?: ReactNode;
  /** What takes focus on opening, instead of the first control (×). Focusing it from an effect loses to Base UI, a frame later. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop className={backdropClassName ? `settings-backdrop ${backdropClassName}` : "settings-backdrop"} />
      <Dialog.Popup initialFocus={initialFocus} className={className ? `settings-popup terminal-popup kit-panel ${className}` : "settings-popup terminal-popup kit-panel"}>
        <FramedCard heading={heading} closeLabel={closeLabel} actions={actions}>
          {children}
        </FramedCard>
        <TabOutline shape="cut" line=".terminal-body" />
      </Dialog.Popup>
    </Dialog.Portal>
  );
}

/** The card, a component of its own so its tab row is measured once the popup has mounted it. */
function FramedCard({ heading, closeLabel, actions, children }: { heading: string; closeLabel: string; actions?: ReactNode; children: ReactNode }) {
  const cardRef = useRef<HTMLDivElement>(null);
  useTabRowHeight(cardRef);
  return (
    <div ref={cardRef} className="cut-card cut-top terminal-card terminal-outlined">
      <div className="terminal-top">
        <DialogHeader className="terminal-header" heading={heading} closeLabel={closeLabel} actions={actions} />
      </div>
      <div className="terminal-body">{children}</div>
    </div>
  );
}
