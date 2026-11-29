// The iTrackie's Room tab: the log of the room you stand in interleaved with verbal room chat, with per-room unread
// state (#513). Lines from others stay unread until hovered, tapped, focused, or cleared by Mark all read; your own
// actions and messages are auto-read. A "New messages" divider sits before the oldest unread item while the tab is open.

import { Fragment, memo, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { chatPageOf, jsonEqual, logLineKey, roomChannel, type ChannelId, type CharacterId, type ChatLine, type LogLine, type PlayerView, type SeqRange } from "@mush2/shared";
import { useChatPages } from "../chatPages.tsx";
import { useChatReadStore, useLocalReads, useReadCount } from "../chatRead.ts";
import { LogText } from "../emotes/LogText.tsx";
import { isLineUnread, shownIn, useLogRead, useLogReadStore } from "../logRead.ts";
import { ChatInput } from "./ChatInput.tsx";
import { CycleDivider } from "./CycleDivider.tsx";
import { FeedEntry, InfoMarker, NeronAvatar, NeronName, WarningMarker, isNeronMessage } from "./FeedEntry.tsx";
import { Scroller } from "./Scroller.tsx";
import { MessageEntry, senderOf } from "./Thread.tsx";
import { MarkAllContext } from "./unreadDivider.ts";
import { useFeedReading } from "./useFeedReading.ts";
import { DefacedBadge, VisibilityBadge } from "./VisibilityBadge.tsx";

const CHAT_POS_PREFIX = "chat:";
const chatRowPos = (seq: number): string => `${CHAT_POS_PREFIX}${seq}`;

type RoomFeedRow =
  | { kind: "log"; entry: LogLine; pos: string; cycle: number; at: number; order: number }
  | { kind: "chat"; message: ChatLine; pos: string; cycle: number; at: number; order: number };

/**
 * A log line's look: a warning (an alarm, or a secret line that leaked) in amber, a covert line that leaked in red
 * (covert actions are usually malicious; owner, 2026-11-05), and a line others didn't see muted. An Outcast's leaked
 * line has no warning level and keeps the plain look (owner, 2026-11-08); its badge still shows.
 */
function logRowClass(e: LogLine): string | undefined {
  if (e.level === "danger") return "warning danger";
  if (e.level === "warning") return "warning";
  return e.visibleTo === "all" ? undefined : "private";
}

/**
 * One room log line, memoized by content: the log tab stays mounted, so every new view would otherwise redraw each
 * line and its time popover (web/CLAUDE.md "Render cost"). `onRead` must be stable (a state setter).
 */
const LogRow = memo(
  function LogRow({ entry: e, pos, unread, canRead, onRead }: { entry: LogLine; pos: string; unread: boolean; canRead: boolean; onRead: (report: string) => void }) {
    const { t } = useTranslation();
    const neron = !e.kind && e.level !== "warning" && e.level !== "danger" && isNeronMessage(e.key);
    const marker = neron ? (
      <NeronAvatar />
    ) : e.kind ? (
      <VisibilityBadge kind={e.kind} leaked={e.leaked === true} />
    ) : e.level === "warning" || e.level === "danger" ? (
      <WarningMarker />
    ) : (
      <InfoMarker />
    );
    return (
      <FeedEntry marker={marker} name={neron ? <NeronName /> : undefined} at={e.at} className={logRowClass(e)} pos={pos} unread={unread}>
        {e.defaced && <DefacedBadge />}
        <LogText entry={e} />
        {canRead && (
          <button type="button" className="expedition-read" onClick={() => onRead(String(e.params?.report))}>
            {t("expedition.read")}
          </button>
        )}
      </FeedEntry>
    );
  },
  (a, b) => a.pos === b.pos && a.unread === b.unread && a.canRead === b.canRead && a.onRead === b.onRead && jsonEqual(a.entry, b.entry),
);

/** One room chat message, memoized by content like `LogRow` and `ChatRow`. */
const RoomChatRow = memo(
  function RoomChatRow({
    message,
    character,
    mine,
    pos,
    unread,
    canToggle,
    onToggle,
  }: {
    message: ChatLine;
    character: CharacterId | undefined;
    mine: boolean;
    pos: string;
    unread: boolean;
    canToggle: boolean;
    onToggle: ((channel: ChannelId, seq: number, line: number) => void) | undefined;
  }) {
    return (
      <MessageEntry
        character={character}
        mine={mine}
        message={message}
        pos={pos}
        unread={unread}
        onToggle={canToggle && onToggle ? (line) => onToggle(message.channel, message.seq, line) : undefined}
      />
    );
  },
  (a, b) =>
    a.pos === b.pos &&
    a.character === b.character &&
    a.mine === b.mine &&
    a.unread === b.unread &&
    a.canToggle === b.canToggle &&
    a.onToggle === b.onToggle &&
    jsonEqual(a.message, b.message),
);

export function RoomLog({
  view,
  active,
  onRead,
  onSend,
  onToggle,
}: {
  view: Pick<PlayerView, "log" | "chat" | "chatCounts" | "chatUnheard" | "chatChannels" | "readChannels" | "players" | "you" | "expeditions" | "config">;
  /** The Room tab is the one on screen: opening it places the divider. */
  active: boolean;
  /** Opens an expedition report. Must be stable (a state setter). */
  onRead: (report: string) => void;
  /** Sends verbal room chat in the current room. Absent in read-only views (a replay). */
  onSend?: ((text: string) => void) | undefined;
  /** Tick or untick a checkbox in one of your own room chat messages. */
  onToggle?: ((channel: ChannelId, seq: number, line: number) => void) | undefined;
}) {
  const { t } = useTranslation();
  const here = view.you.room;
  const channel = roomChannel(here);
  const readable = view.readChannels.includes(channel);
  const canPost = !!onSend && view.chatChannels.includes(channel);
  const total = view.chatCounts[channel] ?? 0;
  const unheard = view.chatUnheard?.[channel];

  // Room chat pagination: the view carries the open page and tail; older sealed pages can be loaded on demand.
  const pages = useChatPages();
  const lastPage = total > 0 ? chatPageOf(total - 1) : 0;
  const liveStartPage = Math.max(0, lastPage - 1);
  const [loadedFrom, setLoadedFrom] = useState<number | null>(null);
  const prevRoom = useRef(here);
  useEffect(() => {
    if (prevRoom.current !== here) {
      prevRoom.current = here;
      setLoadedFrom(null);
    }
  }, [here]);
  const oldestShown = loadedFrom !== null && loadedFrom < liveStartPage ? loadedFrom : liveStartPage;
  const olderChat: ChatLine[] = [];
  if (readable && pages) {
    for (let p = oldestShown; p < liveStartPage; p++) {
      const fetched = pages.get(channel, p);
      if (fetched) olderChat.push(...fetched);
    }
  }
  const liveChat = readable ? view.chat.filter((m) => m.channel === channel) : [];
  const roomChat = olderChat.length > 0 ? [...olderChat, ...liveChat] : liveChat;

  const logState = useLogRead();
  const chatStore = useChatReadStore();
  const chatRead = useReadCount(channel, total);
  const chatLocal = useLocalReads(channel);

  // Interleave this room's log lines and verbal room chat chronologically by cycle, then timestamp.
  const logEntries = view.log.filter((entry) => shownIn(entry, here));
  const rows: RoomFeedRow[] = [
    ...logEntries.map((entry, i): RoomFeedRow => ({ kind: "log", entry, pos: logLineKey(entry), cycle: entry.cycle, at: entry.at ?? 0, order: i })),
    ...roomChat.map((message, i): RoomFeedRow => ({ kind: "chat", message, pos: chatRowPos(message.seq), cycle: message.cycle, at: message.at ?? 0, order: logEntries.length + i })),
  ].sort((a, b) => a.cycle - b.cycle || a.at - b.at || a.order - b.order);

  const isLogRowUnread = (entry: LogLine) => logState.body === view.you.id && isLineUnread(logState, entry);
  const isChatRowUnread = (m: ChatLine) => !!chatStore && m.seq >= chatRead && !chatLocal.includes(m.seq) && (m.system !== undefined || m.from !== view.you.id);
  const isRowUnread = (row: RoomFeedRow) => (row.kind === "log" ? isLogRowUnread(row.entry) : isChatRowUnread(row.message));

  const firstUnread = rows.find(isRowUnread)?.pos ?? null;
  const divider = useDivider(active, firstUnread);
  const feedRef = useRef<HTMLOListElement>(null);
  useLiveChatRead(feedRef, channel, total, readable, unheard);
  const marking = useHoverTapFocus(rows, channel, total, unheard, isChatRowUnread);

  return (
    <div className="thread">
      <Scroller items={rows.length} scrollKey={here}>
        {/* aria-live is off here: new entries are spoken by the announcer (announce.ts), so a hidden tab still announces and bursts are batched. */}
        <div role="log" aria-live="off" aria-label={t("itrackie.tabs.room")}>
          {readable && pages && oldestShown > 0 && (
            <button
              type="button"
              className="room-load-older"
              onClick={() => {
                const target = oldestShown - 1;
                pages.request(channel, target);
                setLoadedFrom(target);
              }}
            >
              {t("itrackie.roomLoadOlder")}
            </button>
          )}
          {rows.length === 0 ? (
            <p className="sub">{t("itrackie.roomEmpty")}</p>
          ) : (
            // The feed is one tab stop; arrow keys move between lines (feedKeys.ts), as in chat.
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard-navigable feed, as chat's (Thread.tsx).
            <ol ref={feedRef} className="feed" tabIndex={0} {...marking}>
              {rows.map((row, i) => (
                <Fragment key={row.pos}>
                  {rows[i - 1]?.cycle !== row.cycle && <CycleDivider cycle={row.cycle} cyclesPerDay={view.config.cyclesPerDay} />}
                  {row.pos === divider && <li className="unread-divider">{t("itrackie.unread.divider")}</li>}
                  {row.kind === "log" ? (
                    <LogRow
                      entry={row.entry}
                      pos={row.pos}
                      unread={isLogRowUnread(row.entry)}
                      canRead={row.entry.key === "expeditionReturned" && view.expeditions.some((r) => r.id === row.entry.params?.report)}
                      onRead={onRead}
                    />
                  ) : (
                    <RoomChatRow
                      message={row.message}
                      character={senderOf(view as PlayerView, row.message)}
                      mine={row.message.from === view.you.id}
                      pos={row.pos}
                      unread={isChatRowUnread(row.message)}
                      canToggle={row.message.from === view.you.id && canPost}
                      onToggle={onToggle}
                    />
                  )}
                </Fragment>
              ))}
            </ol>
          )}
        </div>
      </Scroller>
      {onSend && <ChatInput enabled={canPost} placeholder={t("itrackie.roomPlaceholder")} disabledPlaceholder={t("itrackie.roomReadOnly")} onSend={onSend} />}
    </div>
  );
}

/** Marks arriving room chat messages read while the Room feed is visible on screen and focused, matching `Thread.tsx`. */
function useLiveChatRead(
  feed: React.RefObject<HTMLOListElement | null>,
  channel: ChannelId,
  total: number,
  readable: boolean,
  unheard: readonly SeqRange[] | undefined,
) {
  const store = useChatReadStore();
  const seen = useRef<{ channel: ChannelId; total: number } | null>(null);
  const latestUnheard = useRef(unheard);
  latestUnheard.current = unheard;
  useEffect(() => {
    const before = seen.current?.channel === channel ? seen.current.total : null;
    seen.current = readable ? { channel, total } : null;
    if (!store || !readable || before === null || total <= before) return;
    const el = feed.current;
    const watching = !!el && el.getClientRects().length > 0 && document.visibilityState === "visible" && document.hasFocus();
    if (!watching) return;
    const arrived: number[] = [];
    for (let seq = before; seq < total; seq++) arrived.push(seq);
    store.markSeqs(channel, arrived, total, latestUnheard.current);
  }, [store, feed, channel, total, readable]);
}

/**
 * Where the "New messages" divider goes while the tab is open: before the oldest unread line. It stays there while
 * that line is unread, moves on to the next unread one once it is read (owner, 2026-11-28), and goes when none is
 * left. It also follows the server's read point, which can arrive just after the tab opens. Mark all read drops it.
 */
function useDivider(active: boolean, firstUnread: string | null): string | null {
  const [at, setAt] = useState<string | null>(null);
  const markAll = useContext(MarkAllContext);
  const seenMarkAll = useRef(markAll);
  useEffect(() => {
    if (seenMarkAll.current !== markAll) {
      seenMarkAll.current = markAll;
      setAt(null);
      return;
    }
    if (active) setAt(firstUnread);
  }, [active, firstUnread, markAll]);
  return at;
}

/** Marking one line (log or room chat) read (#513): see `useFeedReading`. */
function useHoverTapFocus(
  rows: readonly RoomFeedRow[],
  channel: ChannelId,
  total: number,
  unheard: readonly SeqRange[] | undefined,
  isChatUnread: (m: ChatLine) => boolean,
) {
  const logStore = useLogReadStore();
  const chatStore = useChatReadStore();
  const isRowUnread = (pos: string) => {
    const row = rows.find((r) => r.pos === pos);
    if (!row) return false;
    if (row.kind === "chat") return isChatUnread(row.message);
    const state = logStore?.state();
    return !!state && isLineUnread(state, row.entry);
  };
  return useFeedReading(
    "pos",
    (pos) => {
      if (!isRowUnread(pos)) return;
      if (pos.startsWith(CHAT_POS_PREFIX)) {
        const seq = Number(pos.slice(CHAT_POS_PREFIX.length));
        if (Number.isSafeInteger(seq)) chatStore?.markSeqs(channel, [seq], total, unheard);
      } else {
        logStore?.markRead(pos);
      }
    },
    isRowUnread,
  );
}
