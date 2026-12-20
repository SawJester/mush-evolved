// The Optimist's Tell joke (owner, 2026-11-28): the action button opens this, the Optimist writes the joke, and
// Tell sends the offered action with the text filled in. The server moderates the text; the rules decide the rest.
// Telling is the dialog's confirm, so it takes one press (web/CLAUDE.md).

import { Dialog } from "@base-ui/react/dialog";
import { MAX_JOKE_LENGTH, type Action } from "@mush2/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FramedDialog } from "./FramedDialog.tsx";
import { SubmitError } from "./SubmitError.tsx";
import { noticeFailure, useSubmitState, type Submitted } from "../reliableSubmit.ts";

export type TellJoke = Extract<Action, { type: "tell_joke" }>;

export function TellJokeDialog({
  offer,
  listenerName,
  onClose,
  onAction,
}: {
  /** The offered Tell joke being written, or null while closed. */
  offer: TellJoke | null;
  listenerName: string;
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
      <FramedDialog heading={t(($) => $.joke.title, { name: listenerName })} closeLabel={t(($) => $.joke.cancel)}>
        <form
          className="rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!offer || !draft.trim()) return;
            const submitted = onAction({ ...offer, text: draft });
            inFlight.current = submitted;
            run(submitted, close);
          }}
        >
          <textarea
            ref={field}
            className="joke-input"
            value={draft}
            maxLength={MAX_JOKE_LENGTH}
            rows={5}
            placeholder={t(($) => $.joke.placeholder)}
            aria-label={t(($) => $.joke.placeholder)}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="sub rename-hint">{t(($) => $.joke.hint, { name: listenerName })}</p>
          <span className="sub" aria-hidden="true">
            {draft.length}/{MAX_JOKE_LENGTH}
          </span>
          <SubmitError failure={failure} />
          <div className="skill-confirm-buttons">
            <button type="button" onClick={close}>
              {t(($) => $.joke.cancel)}
            </button>
            <button type="submit" disabled={pending || !draft.trim()}>
              {t(($) => $.joke.tell)}
            </button>
          </div>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}
