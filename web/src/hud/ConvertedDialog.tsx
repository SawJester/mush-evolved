// The pop-up a player sees once made Mush (`you.convertedNotice`), chosen at the start (alpha) or converted later: what
// happened and their goal, in the same pop-up box as the travel warning (PopPanel). Cosmetic; it opens again after a
// reload until acknowledged, and goes if they are cured first.

import type { PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { MUSH_ICON } from "../art/assets.ts";
import { PopPanel } from "./PopPanel.tsx";

/** `dismissed`: acknowledged here, though the view may not show it yet (Acknowledgements.tsx). */
export function ConvertedDialog({ view, dismissed = false, onAcknowledge }: { view: PlayerView; dismissed?: boolean; onAcknowledge: () => void }) {
  const { t } = useTranslation();
  const open = view.you.convertedNotice === true && !dismissed;
  const how = view.you.alpha ? "chosen" : "converted";
  if (!open) return null;
  // Escape and the backdrop don't close it (only the button, which acknowledges), so it isn't missed by a stray press.
  return (
    <PopPanel
      open
      onOpenChange={() => {}}
      heading={
        <>
          <img className="confirm-heading-icon" src={MUSH_ICON} alt="" />
          {t(($) => (how === "chosen" ? $.converted.chosenTitle : $.converted.convertedTitle))}
          <img className="confirm-heading-icon" src={MUSH_ICON} alt="" />
        </>
      }
      buttons={
        <button type="button" className="danger" onClick={onAcknowledge}>
          {t(($) => $.converted.ok)}
        </button>
      }
    >
      <p>{t(($) => (how === "chosen" ? $.converted.chosenText : $.converted.convertedText))}</p>
      <p>
        <strong>{t(($) => $.faction.goal.mush)}</strong>
      </p>
      <p>{t(($) => $.converted.channel)}</p>
    </PopPanel>
  );
}
