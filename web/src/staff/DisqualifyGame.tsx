// "Disqualify this game" (#663), the only staff action on the end screen (moderation.md): a button, for staff with
// `disqualify` only, that opens a dialog asking for the rule and the reason. The game screen's end screen and the
// finished game's page show it. The server checks the permission again.
// The finished game's page already knows whether the game is disqualified; the live end screen (`LiveDisqualifyGame`) asks.

import { Dialog } from "@base-ui/react/dialog";
import { type FinishedGame, hasPermission } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api, useMe } from "../account/api.ts";
import { DIALOG_LAYER } from "../hud/backButton.ts";
import { FramedDialog } from "../hud/FramedDialog.tsx";
import { useLoad } from "../useLoad.tsx";
import { DisqualifyForm } from "./DisqualifyForm.tsx";
import "./disqualify.css";

/** Whether the signed-in account is staff who may disqualify games. Only for the layout: the server checks again. */
function useMayDisqualify(): boolean {
  const { me } = useMe();
  return me?.status === "signed_in" && hasPermission(me.account.staffRoles, "disqualify");
}

function GameDisqualified() {
  const { t } = useTranslation();
  return (
    <p className="disqualify-game" role="status">
      {t(($) => $.staff.games.gameDone)}
    </p>
  );
}

/** Whether the game is disqualified already. False when there is no answer, as for a game that only just ended. */
async function fetchDisqualified(roomId: string, signal: AbortSignal): Promise<boolean> {
  const response = await api.api.games[":id"].$get({ param: { id: roomId } }, { init: { signal } });
  if (!response.ok) return false;
  const game = (await response.json()) as FinishedGame;
  return game.disqualified;
}

/** The live end screen's. It asks each time it opens, so closing the page doesn't bring the button back. */
export function LiveDisqualifyGame({ roomId }: { roomId: string }) {
  const mayDisqualify = useMayDisqualify();
  return mayDisqualify ? <CheckedDisqualifyGame roomId={roomId} /> : null;
}

function CheckedDisqualifyGame({ roomId }: { roomId: string }) {
  const load = useLoad((signal) => fetchDisqualified(roomId, signal), [roomId]);
  if (load.status === "loading") return null;
  if (load.status === "ok" && load.value) return <GameDisqualified />;
  return <DisqualifyGame roomId={roomId} />;
}

export function DisqualifyGame({ roomId, onDone }: { roomId: string; onDone?: () => void }) {
  const { t } = useTranslation();
  const mayDisqualify = useMayDisqualify();
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (!mayDisqualify) return null;
  if (done) return <GameDisqualified />;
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
