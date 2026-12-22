// The pop-ups that close by telling the server (#609): the body-taken and conversion notices and the general announcement. Each closes
// at once on this screen and is reconciled against the views that follow, never by a blind resend on `open` (which
// would meet `nothing_to_acknowledge` when the first send did land):
// - the dismissal goes out as an acked request with one `reqId`, kept with the local dismissal;
// - every later view that still shows the pop-up pending sends that same request again (the server applies a `reqId`
//   at most once, and acks a resend instead of refusing it), so one dropped on the way, or sent while the socket was
//   down, goes out on the first view of the new connection;
// - a view where it is no longer pending (acknowledged, or a different one) drops the local dismissal, so a second
//   Transfer or a new announcement still shows.

import { memo, useEffect, useRef, useState } from "react";
import type { AckedClientMessage, PlayerView } from "@mush2/shared";
import { useGameTransport } from "../gameTransportContext.tsx";
import { newReqId } from "../reqId.ts";
import { BodyTakenDialog } from "./BodyTakenDialog.tsx";
import { ConvertedDialog } from "./ConvertedDialog.tsx";
import { AnnouncementPopup } from "./GeneralAnnouncement.tsx";

interface Dismissal {
  /** What was dismissed, as `pending` named it then. */
  key: string;
  reqId: string;
  msg: AckedClientMessage;
}

/**
 * A pop-up that `view` shows while `pending` isn't null (its value names which one), closed locally by `dismiss`, which
 * sends `msg`. Returns whether it shows.
 */
export function useDismissal(view: PlayerView, pending: string | null): { shown: boolean; dismiss: (msg: AckedClientMessage) => void } {
  const transport = useGameTransport();
  const [dismissed, setDismissed] = useState<Dismissal | null>(null);
  // Read by the view effect without making it run again when the dismissal changes.
  const current = useRef(dismissed);
  current.current = dismissed;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `view` is a trigger: each view from the server reconciles.
  useEffect(() => {
    const d = current.current;
    if (!d) return;
    if (d.key !== pending) setDismissed(null);
    else if (transport.isOpen()) transport.request(d.msg, d.reqId);
  }, [view, pending, transport]);
  return {
    shown: pending !== null && dismissed?.key !== pending,
    dismiss(msg) {
      if (pending === null) return;
      const d = { key: pending, reqId: newReqId(), msg };
      setDismissed(d);
      transport.request(d.msg, d.reqId);
    },
  };
}

const hasPendingAck = (view: PlayerView): boolean =>
  view.you.bodyTakenBy !== undefined ||
  Boolean(view.you.convertedNotice) ||
  (view.announcement !== null && view.you.announcementSeen !== view.announcement.id);

/** The body-taken pop-up, then the conversion one, then the announcement once those are out of the way. */
export const Acknowledgements = memo(function Acknowledgements({ view }: { view: PlayerView }) {
  // A second Transfer leaves you in another body, so the body names which pop-up was dismissed.
  const bodyTaken = useDismissal(view, view.you.bodyTakenBy === undefined ? null : view.you.id);
  // Keyed by the body too: a Transfer moves the notice with the mind, and the new body names it again.
  const converted = useDismissal(view, view.you.convertedNotice ? view.you.id : null);
  const a = view.announcement;
  const announcement = useDismissal(view, a !== null && view.you.announcementSeen !== a.id ? String(a.id) : null);
  return (
    <>
      <BodyTakenDialog view={view} dismissed={!bodyTaken.shown} onAcknowledge={() => bodyTaken.dismiss({ type: "acknowledgeTransfer" })} />
      {/* After the body-taken pop-up, which is acknowledged first (it is about you). */}
      {!bodyTaken.shown && <ConvertedDialog view={view} dismissed={!converted.shown} onAcknowledge={() => converted.dismiss({ type: "acknowledgeConversion" })} />}
      {!bodyTaken.shown && !converted.shown && <AnnouncementPopup view={view} dismissed={!announcement.shown} onSeen={(id) => announcement.dismiss({ type: "seeAnnouncement", id })} />}
    </>
  );
}, (a, b) => !hasPendingAck(a.view) && !hasPendingAck(b.view));
