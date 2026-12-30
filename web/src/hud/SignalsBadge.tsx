// The badge on the Com center's Signals tab (owner, 2026-12-29): how many signals still wait for the Comms Officer. Red
// while a rebel base is transmitting (its signal isn't fully decoded), else amber while a merchant hasn't been
// contacted, else a blue tick: every merchant here is at its trades and every rebel base is decoded.

import { isActiveSignal, type SignalView } from "@mush2/shared";
import { useTranslation } from "react-i18next";
import { TabBadge } from "./TabBadge.tsx";

/** A merchant still hailing: nobody has contacted it, so its feed is empty and its trades unseen. */
function isHailing(signal: SignalView): boolean {
  return signal.kind === "merchant" && isActiveSignal(signal) && signal.feed.length === 0;
}

/** A rebel base stops being active once it is fully decoded or lost. */
const isTransmitting = (signal: SignalView): boolean => signal.kind === "rebel" && isActiveSignal(signal);

export function SignalsBadge({ signals }: { signals: SignalView[] }) {
  const { t } = useTranslation();
  const rebels = signals.filter(isTransmitting).length;
  const waiting = rebels + signals.filter(isHailing).length;
  if (waiting === 0) return <TabBadge tone="info" text="✓" label={t(($) => $.signals.badge.done)} />;
  if (rebels > 0) {
    const label = t(($) => $.signals.badge.waitingRebel, { count: waiting });
    return <TabBadge tone="alert" text={waiting} label={label} />;
  }
  const label = t(($) => $.signals.badge.waiting, { count: waiting });
  return <TabBadge tone="warning" text={waiting} label={label} />;
}
