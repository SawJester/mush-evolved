// Write a post-it (owner, 2026-12-02): the block's action button opens this, the player writes, and Write sends the
// offered action with the text filled in (blank is fine: owner, 2026-12-03; FreeTextActionDialog.tsx).

import { MAX_POST_IT_LENGTH, type Action } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { FreeTextActionDialog } from "./FreeTextActionDialog.tsx";
import type { Submitted } from "../reliableSubmit.ts";

export type WritePostIt = Extract<Action, { type: "write_post_it" }>;

export function WritePostItDialog({
  offer,
  onClose,
  onAction,
}: {
  /** The offered Write post-it being written, or null while closed. */
  offer: WritePostIt | null;
  onClose: () => void;
  onAction: (action: Action) => Submitted;
}) {
  const { t } = useTranslation();
  return (
    <FreeTextActionDialog
      open={offer !== null}
      heading={t(($) => $.postIt.title)}
      placeholder={t(($) => $.postIt.placeholder)}
      hint={t(($) => $.postIt.hint)}
      cancelLabel={t(($) => $.postIt.cancel)}
      submitLabel={t(($) => $.postIt.write)}
      maxLength={MAX_POST_IT_LENGTH}
      allowBlank
      onSubmit={(text) => (offer ? onAction({ ...offer, text }) : undefined)}
      onClose={onClose}
    />
  );
}
