// The lobby's notice that the account was taken off a ship in pre-selection for inactivity (#714). The server writes an
// `inactive_kick` site notice when it frees the seat; /api/me names the newest unread one, and OK marks it read.

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../account/api.ts";
import "../sanctions/sanctions.css";

/** Marks inactivity notices up to `id` read, and no other kind. */
async function dismissInactiveKick(id: number): Promise<boolean> {
  const response = await api.api.notifications.read.$post({ json: { upTo: id, kind: "inactive_kick" } });
  return response.ok;
}

export function InactiveKickNotice({ noticeId, onDismissed }: { noticeId: number; onDismissed: () => Promise<void> }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <section className="standing-banner" aria-labelledby="inactive-kick-heading">
      <h2 id="inactive-kick-heading">{t(($) => $.lobby.inactiveKick.heading)}</h2>
      <p>{t(($) => $.lobby.inactiveKick.body)}</p>
      <button
        type="button"
        className="inactive-kick-dismiss"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setFailed(false);
          const ok = await dismissInactiveKick(noticeId).catch(() => false);
          if (ok) await onDismissed();
          else setFailed(true);
          setBusy(false);
        }}
      >
        {t(($) => $.lobby.inactiveKick.dismiss)}
      </button>
      {failed && <p role="alert">{t(($) => $.lobby.inactiveKick.failed)}</p>}
    </section>
  );
}
