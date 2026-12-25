// Chat messages not yet acked, at the tail of a feed (#588): a pulsing comm icon where the timestamp goes while pending
// (after a short wait, so a quick ack never flashes it; in the name row, so the message's height never changes), "Not sent" with the reason when it failed, with Retry and Edit in its "⋯" menu. Never a toast,
// and the text never goes back into the composer by itself.

import { useEffect, useState } from "react";
import i18n from "i18next";
import { useTranslation } from "react-i18next";
import { MAX_CHAT_LENGTH, MAX_CHAT_LINES, type ChannelId, type CharacterId, type PlayerId } from "@mush2/shared";
import { useChatDrafts } from "../chatDrafts.ts";
import { useChatOutbox, useOutbox, type OutboxFailure, type OutboxItem } from "../chatOutbox.ts";
import commIcon from "../../../Mush/www/img/icons/ui/comm.png?url";
import { dynamicKey } from "../i18n/dynamicKey.ts";
import { useNames } from "../i18n/names.ts";
import { continuesEntry, type EntryPart } from "./continuesEntry.ts";
import { CrewAvatar, FeedEntry } from "./FeedEntry.tsx";
import { Markdown } from "./Markdown.tsx";
import { MessageMenu } from "./MessageMenu.tsx";

/** How long a message is pending before it shows the sending icon. */
export const SENDING_AFTER_MS = 300;

/**
 * `channel`'s unsent messages as feed rows. `characterOf` names who a message is from: you, or your Radio Piracy
 * target when it was posted as them. `after` is the chat message drawn right above them: one from the same speaker is
 * continued (#818), as it will be once sent, so the row doesn't change shape on its ack.
 */
export function OutboxRows({
  channel,
  after,
  me,
  cycle,
  characterOf,
}: {
  channel: ChannelId;
  after: EntryPart | undefined;
  me: PlayerId;
  cycle: number;
  characterOf: (as: PlayerId | undefined) => CharacterId | undefined;
}) {
  const items = useOutbox(channel);
  const part = (item: OutboxItem): EntryPart => ({ from: item.as ?? me, cycle, at: item.at });
  return (
    <>
      {items.map((item, i) => {
        const above = items[i - 1];
        return <OutboxRow key={item.id} item={item} character={characterOf(item.as)} continued={continuesEntry(above ? part(above) : after, part(item))} />;
      })}
    </>
  );
}

/** How many unsent messages `channel` has to show. */
export const useOutboxCount = (channel: ChannelId): number => useOutbox(channel).length;

function OutboxRow({ item, character, continued }: { item: OutboxItem; character: CharacterId | undefined; continued: boolean }) {
  const { t } = useTranslation();
  const names = useNames();
  const outbox = useChatOutbox();
  const drafts = useChatDrafts();
  const failed = item.status === "failed";
  const sending = useAfter(SENDING_AFTER_MS, !failed);
  const edit = () => {
    const taken = outbox?.edit(item.id);
    if (taken) drafts?.restore(taken.channel, taken.text, taken.as);
  };
  return (
    <FeedEntry
      marker={<CrewAvatar character={character} />}
      name={<strong className="me">{names.character(character ?? "")}</strong>}
      at={undefined}
      stamp={sending ? <img className="outbox-sending" src={commIcon} width={16} height={14} alt={t(($) => $.itrackie.outbox.sending)} /> : undefined}
      layout="speech"
      continued={continued}
      className={failed ? "entry-outbox entry-failed" : "entry-outbox entry-pending"}
      tools={failed ? <MessageMenu onRetry={() => outbox?.retry(item.id)} onEdit={drafts ? edit : undefined} /> : undefined}
    >
      <Markdown text={item.text} />
      <p className="sub outbox-status" role="status">
        {failed && (
          <>
            <strong>{t(($) => $.itrackie.outbox.notSent)}</strong> <FailureText failure={item.failure} />
          </>
        )}
      </p>
    </FeedEntry>
  );
}

/** True once `on` has held for `ms`. */
function useAfter(ms: number, on: boolean): boolean {
  const [done, setDone] = useState(false);
  useEffect(() => {
    setDone(false);
    if (!on) return;
    const timer = setTimeout(() => setDone(true), ms);
    return () => clearTimeout(timer);
  }, [ms, on]);
  return on && done;
}

/** Why a message wasn't sent, as a sentence. */
function FailureText({ failure }: { failure: OutboxFailure | undefined }) {
  const { t } = useTranslation();
  if (failure && "error" in failure) {
    // A server refusal code, translated as the toast translates `error` (GameScreen.tsx).
    return i18n.t(dynamicKey(`errors.${failure.error}`), { defaultValue: failure.error, max: MAX_CHAT_LENGTH, lines: MAX_CHAT_LINES });
  }
  return failure?.lost === "offline" ? t(($) => $.itrackie.outbox.offline) : t(($) => $.itrackie.outbox.timeout);
}
