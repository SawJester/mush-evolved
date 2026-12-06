// The pop-up a player sees once made Mush (`you.convertedNotice`), chosen at the start (alpha) or converted later: what
// happened and their goal. Cosmetic; it
// opens again after a reload until acknowledged (OK or ×), and goes if they are cured first.

import { Dialog } from "@base-ui/react/dialog";
import type { PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { FramedDialog } from "./FramedDialog.tsx";

/** `dismissed`: acknowledged here, though the view may not show it yet (Acknowledgements.tsx). */
export function ConvertedDialog({ view, dismissed = false, onAcknowledge }: { view: PlayerView; dismissed?: boolean; onAcknowledge: () => void }) {
  const { t } = useTranslation();
  const open = view.you.convertedNotice === true && !dismissed;
  const how = view.you.alpha ? "chosen" : "converted";
  // Escape and the backdrop don't close it (only OK and ×, which acknowledge), so it isn't missed by a stray press.
  return (
    <Dialog.Root open={open} onOpenChange={(next, details) => {
        if (!next && details.reason === "close-press") onAcknowledge();
      }}>
      {open && (
        <FramedDialog className="announcement-dialog" heading={t(`converted.${how}Title`)} closeLabel={t("converted.close")}>
          <p>{t(`converted.${how}Text`)}</p>
          <p>
            <strong>{t("faction.goal.mush")}</strong>
          </p>
          <p>{t("converted.channel")}</p>
          <Dialog.Close className="announcement-ok">{t("converted.ok")}</Dialog.Close>
        </FramedDialog>
      )}
    </Dialog.Root>
  );
}
