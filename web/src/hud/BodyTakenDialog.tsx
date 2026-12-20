// The pop-up a Transfer's victim must acknowledge (`you.bodyTakenBy`): a Mush took their body, and they now play the
// character it left. In the pop-up box (PopPanel), as the conversion notice is. Cosmetic; it opens again after a
// reload until acknowledged, and only the button closes it.

import type { PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { PopPanel } from "./PopPanel.tsx";

/** `dismissed`: acknowledged here, though the view may not show it yet (Acknowledgements.tsx). */
export function BodyTakenDialog({ view, dismissed = false, onAcknowledge }: { view: PlayerView; dismissed?: boolean; onAcknowledge: () => void }) {
  const { t } = useTranslation();
  const names = useNames();
  const taker = view.you.bodyTakenBy;
  if (taker === undefined || dismissed) return null;
  // Escape and the backdrop don't close it (onOpenChange ignored): acknowledging is the only way out.
  return (
    <PopPanel
      open
      onOpenChange={() => {}}
      heading={t(($) => $.bodyTaken.title)}
      message={t(($) => $.bodyTaken.text, { name: names.character(taker) })}
      buttons={
        <button type="button" className="danger" onClick={onAcknowledge}>
          {t(($) => $.bodyTaken.ok)}
        </button>
      }
    />
  );
}
