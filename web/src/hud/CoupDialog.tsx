// Title-picker confirmation dialog for Politician's Coup (`coup`). Collapses the server's per-title
// `coup` options on NERON's Core into a single button in InspectPanel / PeekBar, then asks which
// title to target using ConfirmPanel.

import type { Action, ActionOption, PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { ConfirmPanel } from "./ConfirmPanel.tsx";

/** Keeps at most one `coup` option in `options` (for the action button) and returns all of them in `coups`. */
export function collapseCoup(options: ActionOption[]): { options: ActionOption[]; coups: ActionOption[] } {
  const coups: ActionOption[] = [];
  const collapsed: ActionOption[] = [];
  for (const o of options) {
    if (o.action.type === "coup") {
      if (coups.length === 0) collapsed.push(o);
      coups.push(o);
    } else {
      collapsed.push(o);
    }
  }
  return { options: collapsed, coups };
}

export function CoupDialog({
  open,
  view,
  options,
  onClose,
  onAction,
}: {
  open: boolean;
  view: PlayerView;
  options: ActionOption[];
  onClose: () => void;
  onAction: (action: Action) => void;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const message = view.you.coupPending
    ? t(($) => $.coup.confirmSwitch, { title: names.title(view.you.coupPending) })
    : t(($) => $.coup.confirm);
  return (
    <ConfirmPanel
      open={open && options.length > 0}
      onOpenChange={(isOpen) => !isOpen && onClose()}
      heading={t(($) => $.coup.title)}
      message={message}
      backLabel={t(($) => $.coup.back)}
      actions={options.map((o) => {
        if (o.action.type !== "coup") return null;
        const title = o.action.title;
        const entry = view.titles.find((x) => x.id === title);
        const titleName = names.title(title);
        const label = entry?.holder
          ? t(($) => $.titles.holder, { title: titleName, name: names.characterGiven(entry.holder) })
          : t(($) => $.titles.holderVacant, { title: titleName });
        return (
          <button
            key={title}
            type="button"
            onClick={() => {
              onAction(o.action);
              onClose();
            }}
          >
            {label}
          </button>
        );
      })}
    />
  );
}
