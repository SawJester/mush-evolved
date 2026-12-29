// Modal dialog for renaming an owned item (friendly NPC, plant, or customized blaster).
// Submitting an empty name restores the item's default name. The dialog stays open with the draft until the server
// acks the rename (#589), and says why if it wasn't saved.

import { Dialog } from "@base-ui/react/dialog";
import { MAX_ITEM_NAME_LENGTH } from "@mush2/shared";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { DIALOG_LAYER, useDialogBack } from "./backButton.ts";
import { SubmitError } from "./SubmitError.tsx";
import "./settings.css";

export function RenameItemDialog({
  open,
  itemName,
  currentName,
  onClose,
  onRename,
}: {
  open: boolean;
  itemName: string;
  currentName?: string | undefined;
  onClose: () => void;
  onRename: (name: string) => Submitted;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(currentName ?? "");
  const saving = useSubmitState();
  const { clear } = saving;
  const inputRef = useRef<HTMLInputElement>(null);
  useDialogBack(open ? onClose : null, DIALOG_LAYER.confirm);

  useEffect(() => {
    if (open) {
      setDraft(currentName ?? "");
      clear();
      queueMicrotask(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      });
    }
  }, [open, currentName, clear]);

  return (
    <Dialog.Root open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="modal-backdrop confirm-backdrop" />
        <Dialog.Popup className="pop-box confirm-popup">
          <Dialog.Title className="confirm-message">{t(($) => $.rename.title, { item: itemName })}</Dialog.Title>
          <form
            className="rename-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!saving.pending) saving.run(onRename(draft), onClose);
            }}
          >
            <input
              ref={inputRef}
              type="text"
              className="rename-input"
              value={draft}
              maxLength={MAX_ITEM_NAME_LENGTH}
              placeholder={t(($) => $.rename.placeholder)}
              aria-label={t(($) => $.rename.placeholder)}
              onChange={(e) => setDraft(e.target.value)}
            />
            <p className="sub rename-hint">{t(($) => $.rename.hint)}</p>
            <SubmitError failure={saving.failure} />
            <div className="skill-confirm-buttons">
              <button type="button" onClick={onClose}>
                {t(($) => $.rename.cancel)}
              </button>
              <button type="submit" disabled={saving.pending}>
                {t(($) => $.rename.save)}
              </button>
            </div>
          </form>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
