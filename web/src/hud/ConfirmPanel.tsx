// The shared "are you sure?" modal (a PopPanel): a message, a back button and a confirm button. The caller keeps the
// `open` state (set when the button that starts the action is pressed) and says what the buttons read. Back, Escape
// and a click on the backdrop all dismiss it.

import type { ReactNode } from "react";
import { PopPanel } from "./PopPanel.tsx";

interface Props {
  open: boolean;
  /** Called with false when dismissed without confirming. */
  onOpenChange: (open: boolean) => void;
  /** A few words in the display font (at most 24 characters); the message says the rest. */
  heading: string;
  message: string;
  yesLabel?: string;
  backLabel: string;
  onYes?: () => void;
  /** Gives the confirm button buttons.css's warning (orange) or danger (Mush pink) glow, for a step that is hard to undo. */
  yesStyle?: "warning" | "danger";
  /** Extra action buttons shown in the button row (e.g. room choices for Throw Out). */
  actions?: ReactNode;
  /** Shown above the message, e.g. a card for what is being confirmed. */
  children?: ReactNode;
}

export function ConfirmPanel({ open, onOpenChange, heading, message, yesLabel, backLabel, onYes, yesStyle, actions, children }: Props) {
  return (
    <PopPanel
      open={open}
      onOpenChange={onOpenChange}
      heading={heading}
      message={message}
      above={children}
      buttons={
        <>
          {actions}
          <button type="button" onClick={() => onOpenChange(false)}>
            {backLabel}
          </button>
          {yesLabel && onYes && (
            <button type="button" className={yesStyle} onClick={onYes}>
              {yesLabel}
            </button>
          )}
        </>
      }
    />
  );
}
