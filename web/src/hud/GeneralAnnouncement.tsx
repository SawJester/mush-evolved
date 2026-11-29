// General announcements (#393; shared/src/announcement.ts). Three pieces, all in the terminal frame:
// - `AnnouncementPopup`: the current announcement (`view.announcement`), once per announcement: it opens while
//   `you.announcementSeen` isn't its id, and closing it sends `seeAnnouncement`, so it stays closed on every device.
// - `AnnounceButton`: on your iTrackie, above its Factory reset (owner, 2026-11-28), in the Inspect panel and the
//   phone's peek bar, while `view.canAnnounce` (Comms Officer access or a carried Megaphone). No reopen button: the
//   chat entry is the record.
// - The composer behind Announce: free text with chat's limit; the server moderates it and the rules check it again.
// The announcement's entry in Global chat is drawn by `MessageEntry` (Thread.tsx), from `ChatLine.announcement`.

import { Dialog } from "@base-ui/react/dialog";
import { ITRACKIE_ITEM, MAX_CHAT_LENGTH, type Announcement, type ItemView, type PlayerView } from "@mush2/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { CrewAvatar } from "./FeedEntry.tsx";
import { FramedDialog } from "./FramedDialog.tsx";
import { Markdown } from "./Markdown.tsx";

/** The pop-up of an announcement you haven't seen. Absent in a read-only view (a replay). */
export function AnnouncementPopup({ view, onSeen }: { view: PlayerView; onSeen: (id: number) => void }) {
  const a = view.announcement;
  const open = a !== null && view.you.announcementSeen !== a.id;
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
    <FramedDialog className="announcement-dialog" heading={t("announcement.title")} closeLabel={t("announcement.close")}>
      <div className="announcement-byline">
        <CrewAvatar character={a.character} />
        <strong>{name}</strong>
      </div>
      <div className="announcement-text">
        <Markdown text={a.text} />
      </div>
      <Dialog.Close className="announcement-ok">{t("announcement.ok")}</Dialog.Close>
    </FramedDialog>
  );
}

/** Whether `item` is your own iTrackie and you may announce from it now, so its Announce button shows. */
export function announcesFrom(view: Pick<PlayerView, "canAnnounce" | "inventory">, item: ItemView | undefined): boolean {
  return view.canAnnounce && item !== undefined && item.type === ITRACKIE_ITEM && view.inventory.some((i) => i.id === item.id);
}

/** Announce, on your iTrackie: opens the composer. The caller shows it only when `announcesFrom` says so. */
export function AnnounceButton({ onAnnounce, hasAnnouncement }: { onAnnounce: (text: string) => void; hasAnnouncement: boolean }) {
  const { t } = useTranslation();
  const [composing, setComposing] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setComposing(true)}>
        {t("announcement.post")}
      </button>
      <Dialog.Root open={composing} onOpenChange={(open) => !open && setComposing(false)}>
        {composing && <Composer replaces={hasAnnouncement} onPost={onAnnounce} />}
      </Dialog.Root>
    </>
  );
}

/** The composer. It unmounts when closed, so each opening starts empty; after posting it shows a confirmation. */
function Composer({ replaces, onPost }: { replaces: boolean; onPost: (text: string) => void }) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [posted, setPosted] = useState(false);
  return (
    <FramedDialog className="announcement-dialog" heading={t("announcement.composeTitle")} closeLabel={t("announcement.cancel")}>
      {posted ? (
        <>
          <p role="status">{t("announcement.posted")}</p>
          <Dialog.Close className="announcement-ok">{t("announcement.ok")}</Dialog.Close>
        </>
      ) : (
        <form
          className="share-planet-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            onPost(text);
            setPosted(true);
          }}
        >
          <p className="sub">{t(replaces ? "announcement.hintReplaces" : "announcement.hint")}</p>
          <label className="share-planet-text">
            <span>{t("announcement.label")}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX_CHAT_LENGTH} rows={5} />
          </label>
          <span className="sub share-planet-count" aria-hidden="true">
            {text.length}/{MAX_CHAT_LENGTH}
          </span>
          <button type="submit" disabled={!text.trim()}>
            {t("announcement.send")}
          </button>
        </form>
      )}
    </FramedDialog>
  );
}
