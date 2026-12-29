// The original site's pop-up box as a modal (styles in settings.css's .confirm-popup): a short title in the display
// font, an optional message and body, and a centred row of buttons. ConfirmPanel builds the "are you sure?" prompt on
// it; ConvertedDialog uses it directly. The caller keeps the `open` state and decides what dismisses it through
// `onOpenChange` (called with false for Escape, a click on the backdrop and the phone's back button).

import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { DIALOG_LAYER, useDialogBack } from "./backButton.ts";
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
  useDialogBack(open ? () => onOpenChange(false) : null, DIALOG_LAYER.confirm);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="modal-backdrop confirm-backdrop" />
        <Dialog.Popup className="pop-box confirm-popup">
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
