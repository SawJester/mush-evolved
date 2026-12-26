// The camera picker for Watch (`watch`, Watchman #713). The server offers one option per room with a camera; these are
// collapsed into a single button on your own panel (InspectPanel / PeekBar), which opens this dialog to pick one.

import { Dialog } from "@base-ui/react/dialog";
import type { Action, ActionOption, PlayerView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { ActionButton } from "./ActionButton.tsx";
import { FramedDialog } from "./FramedDialog.tsx";
import "./watchDialog.css";

/** What stops every camera at once: the button itself is disabled for these, and the dialog's rows for the rest. */
const NO_CAMERA_AT_ALL: ReadonlySet<ActionOption["lacks"][number]> = new Set<ActionOption["lacks"][number]>(["broken", "noOtherCamera"]);

/** Keeps at most one `watch` option in `options` (for its button) and returns all of them in `watch`. */
export function collapseWatch(options: ActionOption[]): { options: ActionOption[]; watch: ActionOption[] } {
  const watch = options.filter((o) => o.action.type === "watch");
  const collapsed = options.flatMap((o) => {
    if (o.action.type !== "watch") return [o];
    if (o !== watch[0]) return [];
    return [{ ...o, lacks: o.lacks.filter((l) => NO_CAMERA_AT_ALL.has(l)) }];
  });
  return { options: collapsed, watch };
}

export function WatchDialog({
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
  return (
    <Dialog.Root open={open && options.length > 0} onOpenChange={(next) => !next && onClose()}>
      <FramedDialog heading={t(($) => $.cameraWatch.title)} closeLabel={t(($) => $.cameraWatch.close)}>
        <fieldset className="field">
          <legend className="field-label">{t(($) => $.cameraWatch.pick)}</legend>
          <div className="watch-rooms">
            {options.map((o) =>
              o.action.type === "watch" ? (
                // One press, as any dialog's choice.
                <ActionButton
                  key={o.action.room}
                  view={view}
                  option={o}
                  singlePress
                  onAction={(action) => {
                    onAction(action);
                    onClose();
                  }}
                >
                  {names.room(o.action.room)}
                </ActionButton>
              ) : null,
            )}
          </div>
        </fieldset>
      </FramedDialog>
    </Dialog.Root>
  );
}
