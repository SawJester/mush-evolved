// Write a post-it (owner, 2026-12-02): the block's action button opens this, the player writes, and Write sends the
// offered action with the text filled in (blank is fine: owner, 2026-12-03). The server moderates the text; the rules
// decide the rest. Writing is the dialog's confirm, so it takes one press (web/CLAUDE.md), as Tell joke does.

import { Dialog } from "@base-ui/react/dialog";
import { MAX_POST_IT_LENGTH, type Action } from "@mush2/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FramedDialog } from "./FramedDialog.tsx";

export type WritePostIt = Extract<Action, { type: "write_post_it" }>;

export function WritePostItDialog({
  offer,
  onClose,
  onAction,
}: {
  /** The offered Write post-it being written, or null while closed. */
  offer: WritePostIt | null;
  onClose: () => void;
  onAction: (action: Action) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const open = offer !== null;

  useEffect(() => {
    if (open) queueMicrotask(() => field.current?.focus());
  }, [open]);

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <FramedDialog heading={t("postIt.title")} closeLabel={t("postIt.cancel")}>
        <form
          className="rename-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!offer) return;
            onAction({ ...offer, text: draft });
            setDraft("");
            onClose();
          }}
        >
          <textarea
            ref={field}
            className="joke-input"
            value={draft}
            maxLength={MAX_POST_IT_LENGTH}
            rows={5}
            placeholder={t("postIt.placeholder")}
            aria-label={t("postIt.placeholder")}
            onChange={(e) => setDraft(e.target.value)}
          />
          <p className="sub rename-hint">{t("postIt.hint")}</p>
          <span className="sub" aria-hidden="true">
            {draft.length}/{MAX_POST_IT_LENGTH}
          </span>
          <div className="skill-confirm-buttons">
            <button type="button" onClick={onClose}>
              {t("postIt.cancel")}
            </button>
            <button type="submit">
              {t("postIt.write")}
            </button>
          </div>
        </form>
      </FramedDialog>
    </Dialog.Root>
  );
}
