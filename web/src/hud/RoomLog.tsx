// The iTrackie's Room tab: the log of the room you stand in interleaved with verbal room chat, with per-room unread
// state (#513). Lines from others stay unread until hovered, tapped, focused, or cleared by Mark all read; your own
// actions and messages are auto-read. Its Room, Personal and Both chips pick what it shows (#578, `roomLogMode.ts`).
// An observer (a replay's room camera, #652) has no chips: it shows every line in the room at any visibility and the
// room's chat, with no history-window dividers (#727).

import { ToggleGroup } from "@base-ui/react/toggle-group";
import { Toggle } from "@base-ui/react/toggle";
import { Fragment, memo, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { chatPageOf, jsonEqual, roomChannel, type ChannelId, type CharacterId, type ChatLine, type LogLine, type PlayerView, type ReportedText, type RoomId, type SeqRange } from "@mush2/shared";
import { useChatPages } from "../chatPages.tsx";
import { useChatReadStore, useLocalReads, useReadCount } from "../chatRead.ts";
import { LogText } from "../emotes/LogText.tsx";
import { useNames } from "../i18n/names.ts";
import { isLineUnread, shownInMode, unreadByChip, useLogRead, useLogReadStore, type LogMode } from "../logRead.ts";
import { LOG_MODES, setRoomLogMode, useRoomLogMode } from "../roomLogMode.ts";
import { ChatInput } from "./ChatInput.tsx";
import { CycleDivider } from "./CycleDivider.tsx";
import { dividerRow, windowDividers, type WindowDivider } from "./logWindowDivider.ts";
import { FeedEntry, InfoMarker, NeronAvatar, NeronName, WarningMarker, isNeronMessage } from "./FeedEntry.tsx";
import { continuesEntry } from "./continuesEntry.ts";
import { OutboxRows, useOutboxCount } from "./OutboxRows.tsx";
import { Scroller } from "./Scroller.tsx";
import { MessageEntry, PagesError, senderOf } from "./Thread.tsx";
import { useFeedReading } from "./useFeedReading.ts";
import { revealJumped, useJumpTarget, type JumpTarget } from "./chatJump.ts";
import { DefacedBadge, VisibilityBadge } from "./VisibilityBadge.tsx";
import { MessageMenu } from "./MessageMenu.tsx";
import { useReportActions } from "./ReportDialog.tsx";
import { HeadTools } from "./itrackieHead.tsx";
import { entryId, logRowPos, useLogSeenBy, useReplayHud } from "./replayHud.tsx";
import { sameRoster } from "./viewCompare.ts";

const CHAT_POS_PREFIX = "chat:";
const chatRowPos = (seq: number): string => `${CHAT_POS_PREFIX}${seq}`;

/**
 * Going to a room chat message from outside (#618, chatJump.ts). Personal alone hides room chat, so it switches to
 * both; an older page is loaded with every page after it (the feed shows them in one run, as Load older builds it).
 * Once the message's page is held, it scrolls there and highlights it; a message not found is given up on.
 */
function useRoomChatJump(
  channel: ChannelId,
  readable: boolean,
  alive: boolean,
  liveStartPage: number,
  oldestShown: number,
  viewLivePages: ReadonlySet<number>,
  setLoadedFrom: (page: number) => void,
  personalOnly: boolean,
  feed: React.RefObject<HTMLOListElement | null>,
) {
  const pages = useChatPages();
  const { target, done } = useJumpTarget(channel);
  const started = useRef<number | null>(null);
  const waiting = useRef<JumpTarget | null>(null);
  useEffect(() => {
    if (!target || started.current === target.id) return;
    started.current = target.id;
    if (!readable) {
      done(target.id);
      return;
    }
    if (personalOnly) setRoomLogMode("both");
    const page = chatPageOf(target.seq);
    if (pages && page < oldestShown) {
      for (let p = page; p < oldestShown; p++) pages.request(channel, p);
      setLoadedFrom(page);
    }
    waiting.current = target;
  });
  useEffect(() => {
    const w = waiting.current;
    const page = w && chatPageOf(w.seq);
    if (!w || page === null || personalOnly || (!viewLivePages.has(page) && (page < liveStartPage || !alive) && !pages?.get(channel, page))) return;
    waiting.current = null;
    done(w.id);
    const row = feed.current?.querySelector<HTMLElement>(`li[data-pos="${chatRowPos(w.seq)}"]`);
    if (row) revealJumped(row, w.focus);
  });
}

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

/** The joke a line of your log told you, as a report names it (#978). A private line is visible to its reader alone. */
function toldJoke(e: LogLine): { target: ReportedText; text: string } | null {
  const text = e.params?.text;
  if (e.key !== "heardJoke" || e.visibleTo === "all" || typeof text !== "string") return null;
  const body = e.visibleTo[0];
  return body === undefined ? null : { target: { targetKind: "joke", body, seq: e.seq }, text };
}

/**
 * One room log line, memoized by content: the log tab stays mounted, so every new view would otherwise redraw each
 * line and its time popover (web/CLAUDE.md "Render cost"). `onRead` must be stable (a state setter).
 */
const LogRow = memo(
  function LogRow({
    entry: e,
    pos,
    unread,
    canRead,
    onRead,
    roomName,
  }: {
    entry: LogLine;
    pos: string;
    unread: boolean;
    canRead: boolean;
    onRead: (report: string) => void;
    /** The room the line was written in, shown in Personal mode (#578). */
    roomName?: string | undefined;
  }) {
    const { t } = useTranslation();
    // A replay (#371): every line's ⋯ menu jumps to its step; in all-seeing, every line that wasn't public says who saw it,
    // badged as private when it has no kind of its own (a defaced line, or one recorded before kinds).
    const id = entryId(e);
    const reportText = useReportActions()?.reportText;
    const joke = toldJoke(e);
    const onReport = reportText && joke ? () => reportText(joke.target, joke.text) : undefined;
    const seenBy = useLogSeenBy(id);
    const allSeeing = !!useReplayHud()?.reveal;
    const kind = e.kind ?? (allSeeing && e.visibleTo !== "all" ? "private" : undefined);
    const neron = !kind && e.level !== "warning" && e.level !== "danger" && isNeronMessage(e.key);
    const marker = neron ? (
      <NeronAvatar />
    ) : kind ? (
      <VisibilityBadge kind={kind} leaked={e.leaked === true} seenBy={seenBy} />
    ) : e.level === "warning" || e.level === "danger" ? (
      <WarningMarker />
    ) : (
      <InfoMarker />
    );
    const rowClass = [logRowClass(e), neron && "entry-neron-announcement"].filter(Boolean).join(" ") || undefined;
    return (
      <FeedEntry layout={neron ? "speech" : undefined} marker={marker} name={neron ? <NeronName /> : undefined} at={e.at} className={rowClass} pos={pos} unread={unread}>
        {roomName !== undefined && <span className="log-room">{roomName}</span>}
        {e.defaced && <DefacedBadge />}
        <LogText entry={e} />
        {(id !== undefined || onReport) && (
          <span className="log-tools">
            <MessageMenu onReport={onReport} jump={id === undefined ? undefined : { kind: "log", id, at: e.at }} />
          </span>
        )}
        {canRead && (
          <button type="button" className="expedition-read" onClick={() => onRead(String(e.params?.report))}>
            {t(($) => $.expedition.read)}
          </button>
        )}
      </FeedEntry>
    );
  },
  (a, b) =>
    a.pos === b.pos && a.unread === b.unread && a.canRead === b.canRead && a.onRead === b.onRead && a.roomName === b.roomName && jsonEqual(a.entry, b.entry),
);

/** One room chat message, memoized by content like `LogRow` and `ChatRow`. */
const RoomChatRow = memo(
  function RoomChatRow({
    message,
    character,
    mine,
    pos,
    unread,
    continued,
    canToggle,
    onToggle,
  }: {
    message: ChatLine;
    character: CharacterId | undefined;
    mine: boolean;
    pos: string;
    unread: boolean;
    continued: boolean;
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
        continued={continued}
        onToggle={canToggle && onToggle ? (line) => onToggle(message.channel, message.seq, line) : undefined}
      />
    );
  },
  (a, b) =>
    a.pos === b.pos &&
    a.character === b.character &&
    a.mine === b.mine &&
    a.unread === b.unread &&
    a.continued === b.continued &&
    a.canToggle === b.canToggle &&
    a.onToggle === b.onToggle &&
    jsonEqual(a.message, b.message),
);

/** A window divider (#578): a thin line where the game's, the room's or your private history starts. */
function WindowDividerRow({ divider }: { divider: WindowDivider }) {
  const { t } = useTranslation();
  return <li className="window-divider">{t(($) => $.itrackie.logWindow[divider.kind])}</li>;
}

/**
 * The Room, Personal and Both chips (#578): one of the three is picked, drawn with the static hover sprite (not the
 * pressed one, which is animated and flashes, nor a dimmed one, which reads as disabled). The picked chip can't be turned
 * off. Room and Personal carry their unread counts, and Both counts what it shows: Room's plus your personal lines from
 * this room only. Drawn like the iTrackie tab badges: amber, or red while an unread danger line or room chat mention is
 * among them.
 */
function ModeChips({
  counts,
}: {
  counts: { room: number; mine: number; mineHere: number; roomAlert: boolean; mineAlert: boolean; mineHereAlert: boolean };
}) {
  const { t } = useTranslation();
  const mode = useRoomLogMode();
  const chip = (value: LogMode) => {
    const name = t(($) => $.itrackie.logMode[value]);
    // A line is private or not, so the counts never overlap. Both shows personal lines from this room only, so it counts only those.
    const count = value === "both" ? counts.room + counts.mineHere : counts[value];
    const alert = value === "both" ? counts.roomAlert || counts.mineHereAlert : value === "room" ? counts.roomAlert : counts.mineAlert;
    return (
      <Toggle value={value} className="log-chip" aria-label={count > 0 ? t(($) => $.itrackie.unreadTab, { name, count }) : name}>
        <span className="log-chip-label">{name}</span>
        {count > 0 && (
          <span className={alert ? "log-chip-count alert" : "log-chip-count"} aria-hidden="true">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Toggle>
    );
  };
  return (
    <ToggleGroup
      className="log-chips"
      aria-label={t(($) => $.itrackie.logMode.label)}
      value={[mode]}
      onValueChange={(chips) => {
        const next = LOG_MODES.find((m) => m === chips[0]);
        if (next) setRoomLogMode(next);
      }}
    >
      {chip("room")}
      {chip("mine")}
      {chip("both")}
    </ToggleGroup>
  );
}

/**
 * Which room the Room tab shows while you watch another through its camera (Watchman, #713): that one or your own, each
 * with its unread count. Drawn like the mode chips, above them.
 */
export function RoomSwitch({ rooms, shown, onShow }: { rooms: readonly { room: RoomId; label: string; unread: number }[]; shown: RoomId; onShow: (room: RoomId) => void }) {
  const { t } = useTranslation();
  return (
    <ToggleGroup
      className="log-chips log-rooms"
      aria-label={t(($) => $.cameraWatch.rooms)}
      value={[shown]}
      onValueChange={(chips) => {
        const next = rooms.find((r) => r.room === chips[0]);
        if (next) onShow(next.room);
      }}
    >
      {rooms.map(({ room, label, unread }) => (
        <Toggle key={room} value={room} className="log-chip" aria-label={unread > 0 ? t(($) => $.itrackie.unreadTab, { name: label, count: unread }) : label}>
          <span className="log-chip-label">{label}</span>
          {unread > 0 && (
            <span className="log-chip-count" aria-hidden="true">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Toggle>
      ))}
    </ToggleGroup>
  );
}

export const RoomLog = memo(function RoomLog({
  view,
  onRead,
  onSend,
  onToggle,
  roomChatUnread = 0,
  roomChatMention = false,
  active = true,
  observer = false,
}: {
  /** Watching a room, not a seat (a replay's room camera, #652): no chips, every line in the room at any visibility plus
   * room chat whatever mode is saved, and no history-window dividers. */
  observer?: boolean | undefined;
  /** The Room tab is on screen: its chips show in the iTrackie's header. */
  active?: boolean;
  view: Pick<
    PlayerView,
    "log" | "logWindows" | "startCycle" | "cycle" | "chat" | "chatCounts" | "chatUnheard" | "chatChannels" | "readChannels" | "players" | "you" | "expeditions" | "config"
  >;
  /** Unread verbal room chat, counted on the Room chip. */
  roomChatUnread?: number | undefined;
  /** An unread mention (#637) in room chat: turns the Room and Both chips' counts red. */
  roomChatMention?: boolean | undefined;
  /** Opens an expedition report. Must be stable (a state setter). */
  onRead: (report: string) => void;
  /** Sends verbal room chat in the current room. Absent in read-only views (a replay). */
  onSend?: ((text: string) => void) | undefined;
  /** Tick or untick a checkbox in one of your own room chat messages. */
  onToggle?: ((channel: ChannelId, seq: number, line: number) => void) | undefined;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const savedMode = useRoomLogMode();
  // Both is the room's lines at every visibility (shownIn) with its chat.
  const mode: LogMode = observer ? "both" : savedMode;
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
  // Room chat is the room's: Personal alone leaves it out.
  const viewLiveChat = readable && mode !== "mine" ? view.chat.filter((m) => m.channel === channel) : [];
  // For a dead player whose frozen death-room page was later sealed and evicted from `state.chat` (#605), fetch the
  // missing live-window pages from storage on demand.
  const viewLivePages = new Set(viewLiveChat.map((m) => chatPageOf(m.seq)));
  const missingLivePages: number[] = [];
  if (!view.you.alive && readable && mode !== "mine" && total > 0) {
    for (let p = liveStartPage; p <= lastPage; p++) {
      if (!viewLivePages.has(p)) missingLivePages.push(p);
    }
  }
  const missingLiveKey = missingLivePages.join(",");
  useEffect(() => {
    if (!pages || !missingLiveKey) return;
    for (const p of missingLiveKey.split(",").map(Number)) if (!pages.failed?.(channel, p)) pages.request(channel, p);
  }, [pages, channel, missingLiveKey]);
  const liveChat: ChatLine[] = [];
  if (readable && mode !== "mine") {
    for (let p = liveStartPage; p <= lastPage; p++) {
      if (viewLivePages.has(p)) {
        for (const m of viewLiveChat) if (chatPageOf(m.seq) === p) liveChat.push(m);
      } else if (!view.you.alive && pages) {
        const fetched = pages.get(channel, p);
        if (fetched) liveChat.push(...fetched);
      }
    }
  }
  const roomChat = mode !== "mine" && olderChat.length > 0 ? [...olderChat, ...liveChat] : liveChat;
  // A replay whose chat file is missing or didn't load (#606): said once older pages are wanted, in place of the button.
  const pagesError = readable && mode !== "mine" && (oldestShown < liveStartPage || missingLivePages.length > 0) ? pages?.error : undefined;

  const logState = useLogRead();
  const chatStore = useChatReadStore();
  const chatRead = useReadCount(channel, total);
  const chatLocal = useLocalReads(channel);

  // Interleave the mode's log lines and verbal room chat chronologically by cycle, then timestamp.
  const logEntries = view.log.filter((entry) => shownInMode(entry, here, mode));
  const rows: RoomFeedRow[] = [
    ...logEntries.map((entry, i): RoomFeedRow => ({ kind: "log", entry, pos: logRowPos(entry), cycle: entry.cycle, at: entry.at ?? 0, order: i })),
    ...roomChat.map((message, i): RoomFeedRow => ({ kind: "chat", message, pos: chatRowPos(message.seq), cycle: message.cycle, at: message.at ?? 0, order: logEntries.length + i })),
  ].sort((a, b) => a.cycle - b.cycle || a.at - b.at || a.order - b.order);

  const isLogRowUnread = (entry: LogLine) => logState.body === view.you.id && isLineUnread(logState, entry);
  const isChatRowUnread = (m: ChatLine) => !!chatStore && m.seq >= chatRead && !chatLocal.includes(m.seq) && (m.system !== undefined || m.from !== view.you.id);

  const unsent = useOutboxCount(channel);
  const feedRef = useRef<HTMLOListElement>(null);
  useLiveChatRead(feedRef, channel, total, readable, unheard);
  useRoomChatJump(channel, readable, view.you.alive, liveStartPage, oldestShown, viewLivePages, setLoadedFrom, mode === "mine", feedRef);
  const marking = useHoverTapFocus(rows, channel, total, unheard, isChatRowUnread);
  const chipCounts = unreadByChip(view, logState);
  const dividers = (observer ? [] : windowDividers(view.cycle, view.startCycle, view.logWindows, mode)).map((d) => ({ divider: d, at: dividerRow(rows, d.start) }));
  // Each cycle's divider is drawn once, before its first row or above a window divider starting in it (even when that
  // cycle has no rows), so the start of each history reads "Day X · Cycle Y" then "Start of … history".
  let drawnCycle: number | undefined;
  const cycleDivider = (cycle: number) => {
    if (drawnCycle === cycle) return null;
    drawnCycle = cycle;
    return <CycleDivider key={`cycle-${cycle}`} cycle={cycle} cyclesPerDay={view.config.cyclesPerDay} />;
  };
  const dividersAt = (i: number) =>
    dividers
      .filter((d) => d.at === i)
      .flatMap((d) => [cycleDivider(d.divider.start), <WindowDividerRow key={`window-${d.divider.kind}`} divider={d.divider} />]);
  /** The chat message drawn right above row `i`, or undefined when a log line or a window divider is. */
  const chatAbove = (i: number) => {
    const above = rows[i - 1];
    return above?.kind === "chat" && !dividers.some((d) => d.at === i) ? above.message : undefined;
  };

  return (
    <div className="thread">
      {/* In the iTrackie's header while the Room tab is on screen (itrackieHead.tsx); an observer has none. */}
      {!observer && (
        <HeadTools active={active}>
          <ModeChips
            counts={{
              room: chipCounts.room + roomChatUnread,
              mine: chipCounts.mine,
              mineHere: chipCounts.mineHere,
              roomAlert: chipCounts.roomDanger || roomChatMention,
              mineAlert: chipCounts.mineDanger,
              mineHereAlert: chipCounts.mineHereDanger,
            }}
          />
        </HeadTools>
      )}
      <Scroller items={rows.length + unsent} scrollKey={`${here}:${mode}`}>
        {/* aria-live is off here: new entries are spoken by the announcer (announce.ts), so a hidden tab still announces and bursts are batched. */}
        <div role="log" aria-live="off" aria-label={t(($) => $.itrackie.tabs.room)}>
          {pagesError && <p className="sub chat-pages-error"><PagesError error={pagesError} /></p>}
          {readable && mode !== "mine" && pages && oldestShown > 0 && !pagesError && (
            <button
              type="button"
              className="room-load-older"
              onClick={() => {
                const target = oldestShown - 1;
                pages.request(channel, target);
                setLoadedFrom(target);
              }}
            >
              {t(($) => $.itrackie.roomLoadOlder)}
            </button>
          )}
          {rows.length === 0 && unsent === 0 ? (
            <>
              {dividers.length > 0 && <ol className="feed">{dividersAt(0)}</ol>}
              <p className="sub">{t(($) => $.itrackie.roomEmpty)}</p>
            </>
          ) : (
            // The feed is one tab stop; arrow keys move between lines (feedKeys.ts), as in chat.
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard-navigable feed, as chat's (Thread.tsx).
            <ol ref={feedRef} className="feed" tabIndex={0} {...marking}>
              {rows.map((row, i) => (
                <Fragment key={row.pos}>
                  {dividersAt(i)}
                  {cycleDivider(row.cycle)}
                  {row.kind === "log" ? (
                    <LogRow
                      entry={row.entry}
                      pos={row.pos}
                      unread={isLogRowUnread(row.entry)}
                      canRead={row.entry.key === "expeditionReturned" && view.expeditions.some((r) => r.id === row.entry.params?.report)}
                      onRead={onRead}
                      roomName={mode === "mine" && row.entry.room !== undefined ? names.room(row.entry.room) : undefined}
                    />
                  ) : (
                    <RoomChatRow
                      message={row.message}
                      character={senderOf(view as PlayerView, row.message)}
                      mine={row.message.from === view.you.id}
                      pos={row.pos}
                      unread={isChatRowUnread(row.message)}
                      continued={continuesEntry(chatAbove(i), row.message)}
                      canToggle={row.message.from === view.you.id && canPost}
                      onToggle={onToggle}
                    />
                  )}
                </Fragment>
              ))}
              {dividersAt(rows.length)}
              {/* Your unsent room chat (#588): shown in Personal too, since you wrote it, and in an empty room. */}
              <OutboxRows channel={channel} after={chatAbove(rows.length)} me={view.you.id} cycle={view.cycle} characterOf={() => view.you.character} />
            </ol>
          )}
        </div>
      </Scroller>
      {/* Keyed by the room's channel, so walking into another room swaps in its draft without remounting the box (#588). */}
      {onSend && <ChatInput draftKey={channel} enabled={canPost} placeholder={t(($) => $.itrackie.roomPlaceholder)} disabledPlaceholder={t(($) => $.itrackie.roomReadOnly)} onSend={onSend} />}
    </div>
  );
}, (a, b) =>
  a.active === b.active &&
  a.observer === b.observer &&
  a.roomChatUnread === b.roomChatUnread &&
  a.roomChatMention === b.roomChatMention &&
  a.onRead === b.onRead &&
  !a.onSend === !b.onSend &&
  a.onToggle === b.onToggle &&
  a.view.log === b.view.log &&
  a.view.logWindows === b.view.logWindows &&
  a.view.startCycle === b.view.startCycle &&
  a.view.cycle === b.view.cycle &&
  a.view.chat === b.view.chat &&
  a.view.chatCounts === b.view.chatCounts &&
  a.view.chatUnheard === b.view.chatUnheard &&
  a.view.chatChannels === b.view.chatChannels &&
  a.view.readChannels === b.view.readChannels &&
  a.view.expeditions === b.view.expeditions &&
  a.view.config.cyclesPerDay === b.view.config.cyclesPerDay &&
  a.view.you.id === b.view.you.id &&
  a.view.you.character === b.view.you.character &&
  a.view.you.room === b.view.you.room &&
  a.view.you.alive === b.view.you.alive &&
  sameRoster(a.view.players, b.view.players));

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
