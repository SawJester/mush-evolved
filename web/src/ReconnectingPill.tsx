// "Reconnecting…" (#609): a pill over the top of the screen while the game socket is down. Debounced, so a blip
// shorter than `SHOW_AFTER_MS` never flashes it; fixed and out of the flow, so it never moves a panel or resizes the
// room canvas. The status region is always mounted, so screen readers hear the text when it appears.

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useConnected } from "./gameTransportContext.tsx";

/** How long the socket must be down before the pill shows. */
export const SHOW_AFTER_MS = 800;

export function ReconnectingPill() {
  const { t } = useTranslation();
  const connected = useConnected();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (connected) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [connected]);
  return (
    <div className="reconnecting-region" role="status">
      {shown && !connected && <span className="reconnecting-pill">{t(($) => $.common.reconnecting)}</span>}
    </div>
  );
}
