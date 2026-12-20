// Write a post-it (owner, 2026-12-02): the block's action button opens this, the player writes, and Write sends the
// offered action with the text filled in (blank is fine: owner, 2026-12-03). The server moderates the text; the rules
// decide the rest. Writing is the dialog's confirm, so it takes one press (web/CLAUDE.md), as Tell joke does.

import { Dialog } from "@base-ui/react/dialog";
import { MAX_POST_IT_LENGTH, type Action } from "@mush2/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FramedDialog } from "./FramedDialog.tsx";
import { SubmitError } from "./SubmitError.tsx";
import { noticeFailure, useSubmitState, type Submitted } from "../reliableSubmit.ts";

export type WritePostIt = Extract<Action, { type: "write_post_it" }>;

export function WritePostItDialog({
  offer,
  onClose,
  onAction,
}: {
  /** The offered Write post-it being written, or null while closed. */
  offer: WritePostIt | null;
  onClose: () => void;
  /** Sends the action; its answer to come keeps the dialog open until it lands (#590). */
  onAction: (action: Action) => Submitted;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const open = offer !== null;
  // Only a success closes it: a refusal (moderation, the chat limit) or a lost answer keeps the draft, with why (#590).
  const { pending, failure, run, clear } = useSubmitState();
  /** The last send, so closing while it is in flight can still report its failure. */
  const inFlight = useRef<Submitted>(undefined);
  // Closing clears the draft, so text that may already have gone out is never there to send again. A send still in
  // flight then reports a failure as a notice, as the dialog is gone; a success shows in the room log.
  const close = () => {
    if (pending) noticeFailure(inFlight.current);
    clear();
    setDraft("");
    onClose();
  };

  useEffect(() => {
    if (open) queueMicrotask(() => field.current?.focus());
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && close()}>
      <FramedDialog heading={t(($) => $.postIt.title)} closeLabel={t(($) => $.postIt.cancel)}>
        <form
          className="rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!offer) return;
            const submitted = onAction({ ...offer, text: draft });
            inFlight.current = submitted;
            run(submitted, close);
          }}
        >
          <textarea
            ref={field}
            className="joke-input"
            value={draft}
            maxLength={MAX_POST_IT_LENGTH}
            rows={5}
            placeholder={t(($) => $.postIt.placeholder)}
            aria-label={t(($) => $.postIt.placeholder)}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="sub rename-hint">{t(($) => $.postIt.hint)}</p>
          <span className="sub" aria-hidden="true">
            {draft.length}/{MAX_POST_IT_LENGTH}
          </span>
          <SubmitError failure={failure} />
          <div className="skill-confirm-buttons">
            <button type="button" onClick={close}>
              {t(($) => $.postIt.cancel)}
            </button>
            <button type="submit" disabled={pending}>
              {t(($) => $.postIt.write)}
            </button>
          </div>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}
