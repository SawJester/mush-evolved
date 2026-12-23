// A dialog for an action whose text the player writes (Tell joke, Write post-it): the action's button opens it, and its
// confirm submits the text. The server moderates the text; the rules decide the rest. Submitting is the dialog's
// confirm, so it takes one press (web/CLAUDE.md).

import { Dialog } from "@base-ui/react/dialog";
import { useRef, useState } from "react";
import { FramedDialog } from "./FramedDialog.tsx";
import { SubmitError } from "./SubmitError.tsx";
import { noticeFailure, useSubmitState, type Submitted } from "../reliableSubmit.ts";

export function FreeTextActionDialog({
  open,
  heading,
  placeholder,
  hint,
  cancelLabel,
  submitLabel,
  maxLength,
  allowBlank = false,
  onSubmit,
  onClose,
}: {
  open: boolean;
  heading: string;
  /** Also the text field's accessible name. */
  placeholder: string;
  hint: string;
  cancelLabel: string;
  submitLabel: string;
  maxLength: number;
  allowBlank?: boolean;
  /** Sends the text; its answer to come keeps the dialog open until it lands (#590). */
  onSubmit: (text: string) => Submitted;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  // Only a success closes it: a refusal (moderation, the chat limit) or a lost answer keeps the draft, with why (#590).
  const { pending, failure, run, clear } = useSubmitState();
  /** The last send, so closing while it is in flight can still report its failure. */
  const inFlight = useRef<Submitted>(undefined);
  const blocked = !allowBlank && !draft.trim();
  // Closing clears the draft, so text that may already have gone out is never there to send again. A send still in
  // flight then reports a failure as a notice, as the dialog is gone; a success shows in the room log.
  const close = () => {
    if (pending) noticeFailure(inFlight.current);
    clear();
    setDraft("");
    onClose();
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(isOpen, { reason }) => {
        // While an answer is awaited only × and Cancel close it: Escape may be meant for a confirmation opened above it.
        if (isOpen || (pending && reason !== "close-press")) return;
        close();
      }}
    >
      <FramedDialog heading={heading} closeLabel={cancelLabel} initialFocus={field}>
        <form
          className="rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (pending || blocked) return;
            const submitted = onSubmit(draft);
            inFlight.current = submitted;
            run(submitted, close);
          }}
        >
          <textarea
            ref={field}
            className="joke-input"
            value={draft}
            maxLength={maxLength}
            rows={5}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="sub rename-hint">{hint}</p>
          <span className="sub" aria-hidden="true">
            {draft.length}/{maxLength}
          </span>
          <SubmitError failure={failure} />
          <div className="skill-confirm-buttons">
            <button type="button" onClick={close}>
              {cancelLabel}
            </button>
            <button type="submit" disabled={pending || blocked}>
              {submitLabel}
            </button>
          </div>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}
