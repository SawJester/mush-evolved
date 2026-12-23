// The Optimist's Tell joke (owner, 2026-11-28): the action button opens this, the Optimist writes the joke, and
// Tell sends the offered action with the text filled in (FreeTextActionDialog.tsx).

import { MAX_JOKE_LENGTH, type Action } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { FreeTextActionDialog } from "./FreeTextActionDialog.tsx";
import type { Submitted } from "../reliableSubmit.ts";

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
  onAction: (action: Action) => Submitted;
}) {
  const { t } = useTranslation();
  return (
    <FreeTextActionDialog
      open={offer !== null}
      heading={t(($) => $.joke.title, { name: listenerName })}
      placeholder={t(($) => $.joke.placeholder)}
      hint={t(($) => $.joke.hint, { name: listenerName })}
      cancelLabel={t(($) => $.joke.cancel)}
      submitLabel={t(($) => $.joke.tell)}
      maxLength={MAX_JOKE_LENGTH}
      onSubmit={(text) => (offer ? onAction({ ...offer, text }) : undefined)}
      onClose={onClose}
    />
  );
}
