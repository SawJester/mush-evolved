// The terminal frame as a modal, the owner's preferred modal style (web/CLAUDE.md): the iTrackie's glowing kit-panel
// around the light cut card, a fixed title bar (title left, × right), a scrolling body, and the gold outline
// (TabOutline) from the title bar down. The styles are in modal.css, terminal.css and settings.css.
// The caller keeps Dialog.Root (open state, and a Dialog.Trigger if it has one) and puts this inside it; `children` is
// the body. A body that is a single `.settings-tabs` Tabs.Root puts its tabs on the tab line (SettingsDialog).
// Terminals use TerminalFrame instead, whose title bar also has the login and the terminal's icon.

import { Dialog } from "@base-ui/react/dialog";
import { type ReactNode, type RefObject, useRef } from "react";
import { DIALOG_LAYER, useDialogBack } from "./backButton.ts";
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
  backLayer,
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
  /** Where it is among open dialogs for the phone's back button; set it with a `backdropClassName` that raises it. */
  backLayer?: number;
  /** Buttons in the title bar, between the title and close. */
  actions?: ReactNode;
  /** What takes focus on opening, instead of the first control (×). Focusing it from an effect loses to Base UI, a frame later. */
  initialFocus?: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  return (
    <Dialog.Portal>
      <Dialog.Backdrop className={backdropClassName ? `modal-backdrop ${backdropClassName}` : "modal-backdrop"} />
      <Dialog.Popup
        initialFocus={initialFocus}
        className={className ? `modal-popup terminal-popup kit-panel ${className}` : "modal-popup terminal-popup kit-panel"}
        render={(props, { open }) => (
          <div {...props}>
            <FramedCard open={open} heading={heading} closeLabel={closeLabel} backLayer={backLayer} actions={actions}>
              {children}
            </FramedCard>
            <TabOutline shape="cut" line=".terminal-body" />
          </div>
        )}
      />
    </Dialog.Portal>
  );
}

/** The card, a component of its own so its tab row is measured once the popup has mounted it. */
function FramedCard({
  open,
  heading,
  closeLabel,
  backLayer = DIALOG_LAYER.modal,
  actions,
  children,
}: {
  /** False while the closed popup is still mounted, which it is for a moment. */
  open: boolean;
  heading: string;
  closeLabel: string;
  backLayer?: number | undefined;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  useTabRowHeight(cardRef);
  // The phone's back button presses ×, so the caller's own onOpenChange decides, as for a tap on it.
  const closeRef = useRef<HTMLButtonElement>(null);
  useDialogBack(open ? () => closeRef.current?.click() : null, backLayer);
  return (
    <div ref={cardRef} className="cut-card cut-top terminal-card terminal-outlined">
      <div className="terminal-top">
        <DialogHeader className="terminal-header" heading={heading} closeLabel={closeLabel} actions={actions} closeRef={closeRef} />
      </div>
      <div className="terminal-body">{children}</div>
    </div>
  );
}
