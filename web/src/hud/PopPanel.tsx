// The original site's pop-up box as a modal (styles in settings.css's .confirm-popup): a short title in the display
// font, an optional message and body, and a centred row of buttons. ConfirmPanel builds the "are you sure?" prompt on
// it; ConvertedDialog uses it directly. The caller keeps the `open` state and decides what dismisses it through
// `onOpenChange` (Base UI calls it with false for Escape and a click on the backdrop).

import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import "./settings.css";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The Dialog.Title: a few words (at most 24 characters in every language, owner 2026-12-06). */
  heading: ReactNode;
  /** The Dialog.Description: the sentence saying what is at stake. */
  message?: ReactNode;
  /** The button row. */
  buttons: ReactNode;
  /** Shown between the title and the message, e.g. a card for what is being confirmed. */
  above?: ReactNode;
  /** Shown between the message and the buttons. */
  children?: ReactNode;
}

export function PopPanel({ open, onOpenChange, heading, message, buttons, above, children }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="settings-backdrop confirm-backdrop" />
        <Dialog.Popup className="confirm-popup">
          <Dialog.Title className="confirm-heading">{heading}</Dialog.Title>
          {above}
          {message !== undefined && <Dialog.Description className="confirm-message">{message}</Dialog.Description>}
          {children}
          <div className="skill-confirm-buttons">{buttons}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
