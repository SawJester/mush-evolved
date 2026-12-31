// "Disqualify this game" (#663), the only staff action on the end screen (moderation.md): a button, for staff with
// `disqualify` only, that opens a dialog asking for the rule and the reason. The game screen's end screen and the
// finished game's page show it. The server checks the permission again.

import { Dialog } from "@base-ui/react/dialog";
import { hasPermission } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMe } from "../account/api.ts";
import { DIALOG_LAYER } from "../hud/backButton.ts";
import { FramedDialog } from "../hud/FramedDialog.tsx";
import { DisqualifyForm } from "./DisqualifyForm.tsx";
import "./disqualify.css";

export function DisqualifyGame({ roomId, onDone }: { roomId: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (me?.status !== "signed_in" || !hasPermission(me.account.staffRoles, "disqualify")) return null;
  if (done) {
    return (
      <p className="disqualify-game" role="status">
        {t(($) => $.staff.games.gameDone)}
      </p>
    );
  }
  return (
    <p className="disqualify-game">
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Trigger className="warning">{t(($) => $.staff.games.disqualifyGame)}</Dialog.Trigger>
        <FramedDialog
          className="disqualify-dialog"
          backdropClassName="disqualify-dialog-backdrop"
          backLayer={DIALOG_LAYER.confirm}
          heading={t(($) => $.staff.games.disqualifyGame)}
          closeLabel={t(($) => $.terminal.close)}
        >
          <Dialog.Description className="disqualify-effect">{t(($) => $.staff.games.gameEffect)}</Dialog.Description>
          <DisqualifyForm
            roomId={roomId}
            onDone={() => {
              setOpen(false);
              setDone(true);
              onDone?.();
            }}
            onCancel={() => setOpen(false)}
          />
        </FramedDialog>
      </Dialog.Root>
    </p>
  );
}
