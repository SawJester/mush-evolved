// The launch dialog (#517): leaving the ship (a patrol ship's or the Pasiphae's takeoff, boarding the Icarus) while
// carrying critical items. A human may only leave them behind or cancel; a Mush may also keep them (the supercritical
// hacker kit stays behind either way). Showing the Mush the extra button leaks nothing: it is their own role, and the
// server rejects "keep" from a human. Cancel sends nothing.

import { isCriticalItem, isSupercriticalItem, type Action, type ItemView, type PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { ConfirmPanel } from "./ConfirmPanel.tsx";

interface Props {
  /** The launch waiting on the choice; null when closed. */
  action: Action | null;
  view: PlayerView;
  onSend: (action: Action) => void;
  onCancel: () => void;
}

export function LaunchDialog({ action, view, onSend, onCancel }: Props) {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const carried = view.inventory.filter(isCriticalItem);
  const list = (items: readonly ItemView[]) => new Intl.ListFormat(i18n.language, { type: "conjunction" }).format(items.map((i) => names.itemOf(i)));
  const supercritical = carried.filter(isSupercriticalItem);
  // Keeping only means something with a critical item that isn't supercritical.
  const canKeep = view.you.role === "mush" && carried.length > supercritical.length;
  const send = (critical: "leave" | "keep") => action && onSend({ ...action, critical } as Action);
  return (
    <ConfirmPanel
      open={action !== null}
      onOpenChange={(open) => !open && onCancel()}
      heading={t(($) => $.criticalItems.title)}
      message={t(($) => $.criticalItems.message, { items: list(carried) })}
      backLabel={t(($) => $.criticalItems.cancel)}
      yesLabel={t(($) => $.criticalItems.leave)}
      onYes={() => send("leave")}
      actions={
        canKeep && (
          <button type="button" className="danger" onClick={() => send("keep")}>
            {t(($) => $.criticalItems.keep)}
          </button>
        )
      }
    >
      {canKeep && supercritical.length > 0 && <p className="sub">{t(($) => $.criticalItems.superNote, { items: list(supercritical) })}</p>}
    </ConfirmPanel>
  );
}
