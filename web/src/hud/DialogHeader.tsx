// Sticky title bar for a scrolling dialog popup: title on the left, close icon in the upper right.
// Put it first inside a `settings-popup`; the popup's top padding is dropped automatically.

import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";

/** `actions` sit between the title and close (the settings window's Main menu). */
export function DialogHeader({
  heading,
  closeLabel,
  className,
  actions,
}: {
  heading: string;
  closeLabel: string;
  className?: string;
  actions?: ReactNode;
}) {
  return (
    <header className={className ? `dialog-header ${className}` : "dialog-header"}>
      <Dialog.Title className="settings-title">{heading}</Dialog.Title>
      {actions}
      <Dialog.Close className="dialog-header-close" aria-label={closeLabel} />
    </header>
  );
}
