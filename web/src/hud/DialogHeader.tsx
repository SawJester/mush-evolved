// Sticky title bar for a scrolling dialog popup: title on the left, close icon in the upper right.
// Put it first inside a `modal-popup`; the popup's top padding is dropped automatically.

import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode, Ref } from "react";

/** `actions` sit between the title and close (the settings window's Main menu). */
export function DialogHeader({
  heading,
  closeLabel,
  className,
  actions,
  closeRef,
}: {
  heading: string;
  closeLabel: string;
  className?: string;
  actions?: ReactNode;
  closeRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <header className={className ? `dialog-header ${className}` : "dialog-header"}>
      <Dialog.Title className="modal-title">{heading}</Dialog.Title>
      {actions}
      <Dialog.Close ref={closeRef} className="dialog-header-close" aria-label={closeLabel} />
    </header>
  );
}
