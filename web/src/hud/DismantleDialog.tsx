// Asks to confirm a dismantle, which can't be undone. Back sends nothing. It closes by itself once the target can no
// longer be dismantled (someone took it, you left the room or died).

import type { Action, PlayerView } from "@mush2/shared";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { ConfirmPanel } from "./ConfirmPanel.tsx";

export type Dismantle = Extract<Action, { type: "dismantle" }>;

interface Props {
  action: Dismantle;
  view: PlayerView;
  onSend: (action: Action) => void;
  onCancel: () => void;
}

const targetId = (action: Dismantle) => ("item" in action ? action.item : action.equipment);

/** The target's name, or null once the view no longer offers to dismantle it. */
function targetName(action: Dismantle, view: PlayerView, names: ReturnType<typeof useNames>): string | null {
  const id = targetId(action);
  if (!view.actions.some((o) => o.action.type === "dismantle" && targetId(o.action) === id)) return null;
  if ("item" in action) {
    const item = [...view.inventory, ...view.roomItems].find((i) => i.id === id);
    return item ? names.itemOf(item) : null;
  }
  const equipment = view.roomEquipment.find((e) => e.id === id);
  return equipment ? names.equipmentOf(equipment) : null;
}

export function DismantleDialog({ action, view, onSend, onCancel }: Props) {
  const { t } = useTranslation();
  const target = targetName(action, view, useNames());
  const gone = target === null;
  useEffect(() => {
    if (gone) onCancel();
  }, [gone, onCancel]);
  if (gone) return null;
  return (
    <ConfirmPanel
      open
      onOpenChange={(open) => !open && onCancel()}
      heading={t(($) => $.dismantleConfirm.title)}
      message={t(($) => $.dismantleConfirm.message, { target })}
      backLabel={t(($) => $.dismantleConfirm.back)}
      yesLabel={t(($) => $.dismantleConfirm.confirm)}
      yesStyle="warning"
      onYes={() => onSend(action)}
    />
  );
}
