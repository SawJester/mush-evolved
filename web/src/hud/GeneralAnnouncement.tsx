// General announcements (#393, #581; shared/src/announcement.ts). Three pieces, all in the terminal frame:
// - `AnnouncementPopup`: the current announcement (`view.announcement`), once per announcement: it opens while
//   `you.announcementSeen` isn't its id, and closing it sends `seeAnnouncement`, so it stays closed on every device
//   (closed here at once, and sent until the view shows it seen: `Acknowledgements.tsx`).
// - `AnnounceButton`: on your iTrackie (Comms Officer access, above Factory reset) and/or your carried Megaphone
//   (no iTrackie needed), in the Inspect panel and the phone's peek bar, driven by `view.announceFrom`. No reopen
//   button: the Announcements tab entry is the record.
// - The composer behind Announce: free text with chat's limit; the server moderates it and the rules check it again.
// The announcement's entry in the Announcements tab is drawn by `MessageEntry` (Thread.tsx), from `ChatLine.announcement`.

import { Dialog } from "@base-ui/react/dialog";
import { MAX_CHAT_LENGTH, MEGAPHONE_ITEM, type AnnounceSource, type Announcement, type ItemView, type PlayerView } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { CrewAvatar } from "./FeedEntry.tsx";
import { FramedDialog } from "./FramedDialog.tsx";
import { Markdown } from "./Markdown.tsx";
import { useSubmitState, type Submitted } from "../reliableSubmit.ts";
import { SubmitError } from "./SubmitError.tsx";
import { isOwnITrackieHere } from "./targets.ts";

/**
 * The pop-up of an announcement you haven't seen. Absent in a read-only view (a replay). `dismissed`: closed here, though
 * the view may not show it seen yet (Acknowledgements.tsx).
 */
export function AnnouncementPopup({ view, dismissed = false, onSeen }: { view: PlayerView; dismissed?: boolean; onSeen: (id: number) => void }) {
  const a = view.announcement;
  const open = a !== null && view.you.announcementSeen !== a.id && !dismissed;
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && a && onSeen(a.id)}>
      {open && <AnnouncementFrame announcement={a} />}
    </Dialog.Root>
  );
}

/** The announcement in the frame: the author's bust and name over the text, OK centred below. */
function AnnouncementFrame({ announcement: a }: { announcement: Announcement }) {
  const { t } = useTranslation();
  const names = useNames();
  const name = names.character(a.character);
  return (
    <FramedDialog className="announcement-dialog" heading={t(($) => $.announcement.title)} closeLabel={t(($) => $.announcement.close)}>
      <div className="announcement-byline">
        <CrewAvatar character={a.character} />
        <strong>{name}</strong>
      </div>
      <div className="announcement-text">
        <Markdown text={a.text} />
      </div>
      <Dialog.Close className="announcement-ok">{t(($) => $.announcement.ok)}</Dialog.Close>
    </FramedDialog>
  );
}

/**
 * The announce source for `item`, or null if you can't announce from it now: your iTrackie, carried or on your room's
 * floor, or a carried Megaphone.
 */
export function announceSourceOf(
  view: Pick<PlayerView, "announceFrom" | "inventory" | "roomItems" | "you">,
  item: ItemView | undefined,
): AnnounceSource | null {
  if (!item) return null;
  const carried = view.inventory.some((i) => i.id === item.id);
  if (isOwnITrackieHere(view, item) && view.announceFrom.itrackie) return "itrackie";
  if (carried && item.type === MEGAPHONE_ITEM && view.announceFrom.megaphone) return "megaphone";
  return null;
}

/** Announce, on your iTrackie or Megaphone: opens the composer. The caller shows it only when `announceSourceOf` returns a source. */
export function AnnounceButton({ onAnnounce, hasAnnouncement }: { onAnnounce: (text: string) => Submitted; hasAnnouncement: boolean }) {
  const { t } = useTranslation();
  const [composing, setComposing] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setComposing(true)}>
        {t(($) => $.announcement.post)}
      </button>
      <Dialog.Root open={composing} onOpenChange={(open) => !open && setComposing(false)}>
        {composing && <Composer replaces={hasAnnouncement} onPost={onAnnounce} />}
      </Dialog.Root>
    </>
  );
}

/**
 * The composer. It unmounts when closed, so each opening starts empty; once the server acks the post (#589) it shows
 * a confirmation, and until then it keeps the text, with why it wasn't sent if it wasn't.
 */
function Composer({ replaces, onPost }: { replaces: boolean; onPost: (text: string) => Submitted }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [posted, setPosted] = useState(false);
  const posting = useSubmitState();
  return (
    <FramedDialog className="announcement-dialog" heading={t(($) => $.announcement.composeTitle)} closeLabel={t(($) => $.announcement.cancel)}>
      {posted ? (
        <>
          <p role="status">{t(($) => $.announcement.posted)}</p>
          <Dialog.Close className="announcement-ok">{t(($) => $.announcement.ok)}</Dialog.Close>
        </>
      ) : (
        <form
          className="share-planet-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim() || posting.pending) return;
            posting.run(onPost(text), () => setPosted(true));
          }}
        >
          <p className="sub">{t(($) => (replaces ? $.announcement.hintReplaces : $.announcement.hint))}</p>
          <label className="share-planet-text">
            <span>{t(($) => $.announcement.label)}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_CHAT_LENGTH} rows={5} />
          </label>
          <span className="sub share-planet-count" aria-hidden="true">
            {text.length}/{MAX_CHAT_LENGTH}
          </span>
          <SubmitError failure={posting.failure} />
          <button type="submit" disabled={!text.trim() || posting.pending}>
            {t(($) => $.announcement.send)}
          </button>
        </form>
      )}
    </FramedDialog>
  );
}
