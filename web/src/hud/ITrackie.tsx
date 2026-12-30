// Right panel: the iTrackie. Tabs for the current room's log, global chat, the
// Threads tab (the feature threads, each planet's thread and the threads under global chat, Discord-style;
// one open at a time, picked from its list), plus a collapsible for private channels, and Search (#618). Chat input stays
// in the DOM regardless of renderer (CLAUDE.md).


import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { Tabs } from "@base-ui/react/tabs";
import { ANNOUNCEMENTS_CHANNEL, blurredVision, GRAVEYARD_CHANNEL, hasUnreadMention, jsonEqual, MUSH_CHANNEL, roomChannel, type ChannelId, type ChatLine, type ChatRead, type FeatureChannel, type PlayerView, type PrivateChannelId, type RoomId, type SharedPlanetId, type ThreadId, unreadCount } from "@mush2/shared";
import { ChatDraftsContext, createDraftStore } from "../chatDrafts.ts";
import { useChatReadStore, useReadSnapshot } from "../chatRead.ts";
import { featureOf, mentionsByFeature, mentionsByTab, readAllInFeature, readAllOn, tabOf, unreadByFeature, unreadByTab, type TabId } from "./chatTabs.ts";
import { useChatSearch } from "../chatSearchClient.tsx";
import { useChatExport } from "../chatExportClient.tsx";
import { ChatExportView } from "./ChatExportView.tsx";
import { ChatJumpContext, type ChatJump, type JumpTarget } from "./chatJump.ts";
import { useReplayHud } from "./replayHud.tsx";
import { MentionsProvider } from "./mentionsContext.tsx";
import { ChatSearchPanel } from "./ChatSearch.tsx";
import { useAnnouncements } from "./useAnnouncements.ts";
import { loadThreadsTab, openThreadItem, resolvePlanet, resolveThread, saveThreadsTab, type OpenItem } from "../threadsTab.ts";
import { ArrowIcon, IconButton, IconTab } from "./IconButton.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { RoomLog, RoomSwitch } from "./RoomLog.tsx";
import { cameraView } from "../cameraView.ts";
import { hasUnreadDanger, shownInMode, unreadByChip, unreadKeys, useLogRead, useLogReadStore, type LogMode } from "../logRead.ts";
import { useRoomLogMode } from "../roomLogMode.ts";
import { TabMenu } from "./TabMenu.tsx";
import { HeadTools, ITrackieHeadSlot } from "./itrackieHead.tsx";
import { useTitleFit } from "./useTitleFit.ts";
import { useMobile } from "../useMobile.ts";
import { useSwipeTabs } from "./useSwipeTabs.ts";
import { ChannelMenu, PrivateChannels, planFor, type ChannelHandlers, type ChannelPane } from "./PrivateChannels.tsx";
import { channelLabel, characterLookup } from "./channelLabel.ts";
import { Thread, type ThreadLinks } from "./Thread.tsx";
import { NewThreadButton, Threads, threadNameFrom } from "./Threads.tsx";
import { InlineMarkdown } from "./Markdown.tsx";
import { spokenText } from "../emotes/spoken.ts";
import { PlanetThread } from "./SharedPlanets.tsx";
import { isTracked, useOpenTracker } from "./trackers.ts";
import { ExpeditionReportDialog } from "./ExpeditionReportDialog.tsx";
import { TAB_ICONS } from "../art/assets.ts";
import type { Submitted } from "../reliableSubmit.ts";
import type { ReportBackStep } from "./backButton.ts";
import { sameTrackiePlayers } from "./viewCompare.ts";

export type { ChannelHandlers };


const NO_UNREAD: Record<TabId, number> = { room: 0, announcements: 0, global: 0, threads: 0, private: 0, mush: 0, graveyard: 0 };
const NO_MENTIONS: Record<TabId, boolean> = { room: false, announcements: false, global: false, threads: false, private: false, mush: false, graveyard: false };

/** The chat tabs, plus Search (#618), which holds no channel of its own. */
type ITrackieTab = TabId | "search";

/**
 * Unread messages on each tab (#400): each readable channel's count less the count read, summed by tab. The active tab
 * counts too (owner, 2026-11-08). With no read store (a replay, the design kit), nothing is unread.
 */
function useUnread(
  view: Pick<PlayerView, "readChannels" | "chatCounts" | "chatUnheard"> & { you: Pick<PlayerView["you"], "mentions"> },
): {
  tabs: Record<TabId, number>;
  features: Partial<Record<FeatureChannel, number>>;
  tabMentions: Record<TabId, boolean>;
  featureMentions: Partial<Record<FeatureChannel, boolean>>;
} {
  const read = useReadSnapshot();
  return read
    ? { tabs: unreadByTab(view, read), features: unreadByFeature(view, read), tabMentions: mentionsByTab(view, read), featureMentions: mentionsByFeature(view, read) }
    : { tabs: NO_UNREAD, features: {}, tabMentions: NO_MENTIONS, featureMentions: {} };
}

/**
 * Your own messages are never unread (#513): each one in the view goes into the read store, wherever it was posted
 * from (another device's posts too), so it neither shows the unread icon nor counts in a badge. Posting reads nothing
 * else.
 */
function useOwnMessagesRead(view: Pick<PlayerView, "chat" | "chatCounts" | "chatUnheard" | "you">) {
  const store = useChatReadStore();
  const me = view.you.id;
  useEffect(() => {
    if (!store) return;
    const own = new Map<ChannelId, number[]>();
    for (const m of view.chat) {
      if (m.system || m.from !== me || m.seq < store.read(m.channel)) continue;
      own.set(m.channel, [...(own.get(m.channel) ?? []), m.seq]);
    }
    for (const [channel, seqs] of own) store.markSeqs(channel, seqs, view.chatCounts[channel] ?? 0, view.chatUnheard?.[channel]);
  }, [store, view.chat, view.chatCounts, view.chatUnheard, me]);
}

export const ITrackie = memo(function ITrackie({
  view,
  onChat,
  onCreateThread,
  onToggle,
  channels,
  roomLogRequest,
  planetRequest = null,
  onBackStep,
  quiet = false,
  observer = false,
}: {
  /** Watching a room, not a seat (a replay's room camera, #652): the Room tab ignores the saved mode (RoomLog). */
  observer?: boolean | undefined;
  /** Nothing new is read out (a replay: stepping through frames isn't news). */
  quiet?: boolean;
  view: PlayerView;
  /** Bumped each time the player acts; switches to the Room tab to show the result. */
  roomLogRequest: number;
  /** A planet's thread to open (a card in the tracker panel asked for it, #675); a new `key` opens it again. */
  planetRequest?: { id: SharedPlanetId; key: number } | null;
  /** Told what the phone's back button closes here (#847): the open thread, or the open channel's plan, then the channel. */
  onBackStep?: ReportBackStep | undefined;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  /** Starts a thread under global chat, from global message `from` or on its own, with its first message when `text` isn't blank (#589). */
  onCreateThread: (name: string, from: number | undefined, text: string) => Submitted;
  /** Tick or untick a checkbox in one of your own messages (`line` is 0-based). */
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
  /** Absent in a read-only view (a replay): no leaving, inviting or creating private channels. */
  channels?: ChannelHandlers | undefined;
}) {
  const { t } = useTranslation();
  const openTracker = useOpenTracker();
  const names = useNames();
  const [tab, setTab] = useState<ITrackieTab>("room");
  // Search is offered when a search provider is mounted (live game or replay, #606).
  const searchable = useChatSearch() !== null;
  // Per-channel drafts live as long as the game's iTrackie stays mounted (not a module singleton, never localStorage).
  const [drafts] = useState(createDraftStore);
  useEffect(() => {
    if (roomLogRequest > 0) setTab("room");
  }, [roomLogRequest]);
  // The room the Room tab shows: yours, or while you watch another through its camera (Watchman, #713), that one unless
  // you switch back to yours. Each new camera starts on its room.
  const camera = observer ? null : (view.watching ?? null);
  const [ownRoomFor, setOwnRoomFor] = useState<RoomId | null>(null);
  if (ownRoomFor !== null && ownRoomFor !== camera?.room) setOwnRoomFor(null);
  const onCamera = camera !== null && ownRoomFor !== camera.room;
  const here = onCamera ? camera.room : view.you.room;
  const roomView = useMemo(() => (onCamera ? cameraView(view, camera) : view), [view, onCamera, camera]);
  // Threads tab: the open feature or thread (null for the list), remembered per device. Without an iTrackie the tab
  // has nothing to read (features included), so nothing is open.
  const [open, setOpenState] = useState<OpenItem | null>(loadThreadsTab);
  const setOpen = useCallback((next: OpenItem | null) => {
    setOpenState(next);
    saveThreadsTab(next);
  }, []);
  const threadsReadable = view.readChannels.includes("global");
  const feature = threadsReadable && open?.kind === "feature" ? open.feature : null;
  const setFeature = (f: FeatureChannel | null) => setOpen(f && { kind: "feature", feature: f });
  const shownThread = resolveThread(open, view.threads);
  // A planet's thread (#675): Astrophysics has no thread of its own, each planet has one.
  const shownPlanet = threadsReadable ? resolvePlanet(open, view.sharedPlanets) : undefined;
  const planetList = view.sharedPlanets;
  const setOpenPlanet = useCallback(
    (id: SharedPlanetId) => {
      const p = planetList.find((x) => x.id === id);
      if (p) setOpen({ kind: "planet", id: p.id, name: p.name });
    },
    [planetList, setOpen],
  );
  const threadList = view.threads;
  const setOpenThread = useCallback(
    (id: ThreadId | null) => {
      const th = id === null ? undefined : threadList.find((x) => x.id === id);
      setOpen(th ? openThreadItem(th) : null);
    },
    [threadList, setOpen],
  );
  // The Mush tab exists only for Mush (the server sends the channel to no one else) and pulses while it has unread.
  const mush = view.readChannels.includes(MUSH_CHANNEL);
  // The Graveyard tab is for the dead alone; the server sends the channel to no one else.
  const graveyard = view.readChannels.includes(GRAVEYARD_CHANNEL);
  // Whether the Private tab shows. The dead lose private channels (#45) but keep the Room tab frozen at death (#605,
  // owner 2026-12-05). A room camera (#652) has them only in all-seeing mode (with `reveal`), never room-public.
  const replayReveal = useReplayHud()?.reveal ?? null;
  const showsPrivate = observer ? replayReveal !== null : view.you.alive;
  const activeTab: ITrackieTab =
    (!showsPrivate && tab === "private") || (tab === "mush" && !mush) || (tab === "graveyard" && !graveyard) || (tab === "search" && !searchable)
      ? "room"
      : tab;
  const { tabs: chatUnread, features: featureUnread, tabMentions, featureMentions } = useUnread(view);
  useOwnMessagesRead(view);
  // The Room tab counts the room log's unread lines (#513), your private lines from every room included (#578), plus
  // unread verbal room chat; the other tabs count their chat.
  const logRead = useLogRead();
  const savedLogMode = useRoomLogMode();
  const logMode: LogMode = observer ? "both" : savedLogMode;
  const unread: Record<TabId, number> = { ...chatUnread, room: unreadKeys(view, logRead).length + chatUnread.room };
  const roomAlert = hasUnreadDanger(view, logRead) || tabMentions.room;
  const readSnap = useReadSnapshot();
  /** Unread chat in one room: with a camera on, the tab holds two rooms' chats. */
  const unreadIn = (room: RoomId) => (camera === null ? chatUnread.room : readSnap ? unreadCount(view.chatCounts, readSnap.read, roomChannel(room), view.chatUnheard, readSnap.local) : 0);
  const roomMention = camera === null ? tabMentions.room : !!readSnap && hasUnreadMention(view.you.mentions, readSnap.read, roomChannel(here), view.chatUnheard, readSnap.local);
  const readStore = useChatReadStore();
  const logStore = useLogReadStore();
  // The new-thread form: whether it is open, the name, the first message and the global message it starts from. Kept
  // here so a message in global chat can fill them.
  const [composing, setComposing] = useState(false);
  const [threadName, setThreadName] = useState("");
  const [threadMessage, setThreadMessage] = useState("");
  const [starter, setStarter] = useState<number | null>(null);
  const closeComposer = () => {
    setComposing(false);
    setStarter(null);
    setThreadName("");
    setThreadMessage("");
  };
  const tabTitle = (tab: ITrackieTab) => (tab === "private" ? t(($) => $.channels.tab) : t(($) => $.itrackie.tabs[tab]));
  const tabLabel = (tab: TabId, name: string) =>
    unread[tab] ? t(($) => (tabMentions[tab] ? $.itrackie.unreadTabMention : $.itrackie.unreadTab), { name, count: unread[tab] }) : name;
  // Private tab: the open channel (null for the list). One left or deleted while open falls back to the list.
  // An open channel shows its messages or its plan; the composer for a new plan can be open over either.
  const [openChannel, setOpenChannelState] = useState<PrivateChannelId | null>(null);
  const [channelPane, setChannelPane] = useState<ChannelPane>("messages");
  const [composingPlan, setComposingPlan] = useState(false);
  const setOpenChannel = useCallback((id: PrivateChannelId | null) => {
    setOpenChannelState(id);
    setChannelPane("messages");
  }, []);
  const shownChannel = view.privateChannels.find((c) => c.id === openChannel);
  const channelPlanShown = !!shownChannel && channelPane === "plan" && !!planFor(view, shownChannel.id);
  // The title row's way back, which the phone's back button shares: from an open thread, feature or planet to the
  // Threads list; from a channel's plan to its messages, then to the channel list. Null on a list or any other tab.
  const backTo: "threads" | "messages" | "channels" | null =
    activeTab === "threads" && (shownThread || shownPlanet || feature)
      ? "threads"
      : activeTab === "private" && shownChannel
        ? (channelPlanShown ? "messages" : "channels")
        : null;
  const goBack = useCallback(() => {
    if (backTo === "threads") setOpen(null);
    else if (backTo === "messages") setChannelPane("messages");
    else if (backTo === "channels") setOpenChannel(null);
  }, [backTo, setOpen, setOpenChannel]);
  useEffect(() => {
    onBackStep?.("itrackie", backTo ? goBack : null);
  }, [onBackStep, backTo, goBack]);
  useEffect(() => () => onBackStep?.("itrackie", null), [onBackStep]);
  // The expedition report open from the room log, by id (`view.expeditions`).
  const [report, setReport] = useState<string | null>(null);
  // What Mark all read clears (#400): on the Room tab, what its mode covers (#578): Room the room's log lines and room
  // chat, Mine your private lines from every room, Both all of those. Inside an open thread
  // (#516), planet, private channel or feature, only what is open: the thread, planet or channel, else the feature. On a list, every channel on the tab.
  const openThreadId = activeTab === "threads" ? (shownThread?.id ?? shownPlanet?.id) : undefined;
  const openRead: ChatRead | null =
    openThreadId
      ? { [openThreadId]: view.chatCounts[openThreadId] ?? 0 }
      : activeTab === "private" && shownChannel
        ? { [shownChannel.id]: view.chatCounts[shownChannel.id] ?? 0 }
        : activeTab === "threads" && feature
          ? readAllInFeature(view, feature, null)
          : null;
  const roomChips = unreadByChip(roomView, logRead);
  const markable = openRead
    ? readSnap
      ? Object.keys(openRead).reduce((n, c) => n + unreadCount(view.chatCounts, readSnap.read, c as ChannelId, view.chatUnheard, readSnap.local), 0)
      : 0
    : activeTab === "room"
      ? (logMode === "mine" ? 0 : roomChips.room + unreadIn(here)) + (logMode === "room" ? 0 : roomChips.mine)
      : activeTab === "search"
        ? 0
        : unread[activeTab];
  const markAllRead = () => {
    if (activeTab === "search") return;
    if (activeTab === "room") logStore?.markAll(logMode, here);
    if (activeTab !== "room" || logMode !== "mine") readStore?.markAll(openRead ?? (activeTab === "room" && camera ? { [roomChannel(here)]: view.chatCounts[roomChannel(here)] ?? 0 } : readAllOn(view, activeTab)));
  };
  // A search hit goes to its message (#618): open the tab and the thread, feature entry or channel it is in, then the
  // feed showing that channel turns to its page and scrolls to it (chatJump.ts). Through a ref, so the callback the
  // memoized results get is stable.
  const [jumpTarget, setJumpTarget] = useState<JumpTarget | null>(null);
  const jumpIds = useRef(0);
  const openHitRef = useRef<(hit: Pick<ChatLine, "channel" | "seq">, focus: boolean) => void>(() => {});
  openHitRef.current = (hit, focus) => {
    const c = hit.channel;
    const to = tabOf(c);
    if (to === "threads") {
      const f = featureOf(c);
      if (f === null) setOpenThread(c as ThreadId);
      else if (f === "astrophysics") setOpenPlanet(c as SharedPlanetId);
      else setFeature(f);
    }
    if (to === "private") setOpenChannel(c as PrivateChannelId);
    if (to === "room" && camera) setOwnRoomFor(c === roomChannel(view.you.room) ? camera.room : null);
    setTab(to);
    setJumpTarget({ channel: c, seq: hit.seq, focus, id: ++jumpIds.current });
  };
  const [openHit] = useState(() => (hit: ChatLine, focus: boolean) => openHitRef.current(hit, focus));
  // The replay asks for a channel (#653): opened once per request, like a search hit without focus.
  const openRequest = useReplayHud()?.openChannel ?? null;
  const openedRequest = useRef<string | null>(null);
  useEffect(() => {
    if (!openRequest || openedRequest.current === openRequest.key) return;
    openedRequest.current = openRequest.key;
    openHitRef.current({ channel: openRequest.channel, seq: openRequest.seq }, false);
  }, [openRequest]);
  // A planet card in the tracker panel asks for its thread (#675): opened once per request.
  const openedPlanet = useRef<number | null>(null);
  useEffect(() => {
    if (!planetRequest || openedPlanet.current === planetRequest.key) return;
    openedPlanet.current = planetRequest.key;
    setOpenPlanet(planetRequest.id);
    setTab("threads");
  }, [planetRequest, setOpenPlanet]);
  const jump = useMemo<ChatJump>(() => ({ target: jumpTarget, done: (id) => setJumpTarget((cur) => (cur?.id === id ? null : cur)) }), [jumpTarget]);
  const threadLinks: ThreadLinks = {
    open: (id) => {
      setOpenThread(id);
      setTab("threads");
    },
    start: (m) => {
      setStarter(m.seq);
      setThreadName(threadNameFrom(m.text));
      setComposing(true);
      setOpen(null);
      setTab("threads");
    },
  };

  // The channel on screen, whose messages are announced in full.
  const reading: ChannelId | null =
    activeTab === "room"
      ? roomChannel(here)
      : activeTab === "announcements" || activeTab === "global" || activeTab === "mush" || activeTab === "graveyard"
        ? activeTab
        : activeTab === "threads"
          ? (shownThread?.id ?? shownPlanet?.id ?? feature)
          : null;
  useAnnouncements(view, reading, quiet);
  // Export as PDF (#701): the one channel open on the tab, while it is readable and has messages. On the Room tab it
  // follows the Room / Personal filter chips, exporting the visible action log entries and (unless Personal-only)
  // verbal room chat. A private channel counts here too. None on a list, on Search or in a replay (no socket).
  const chatExport = useChatExport();
  const exportChannel: ChannelId | null = activeTab === "private" ? (shownChannel?.id ?? null) : reading;
  const exportName =
    activeTab === "room"
      ? logMode === "mine"
        ? `${tabTitle("room")} – ${t(($) => $.itrackie.logMode.mine)}`
        : `${tabTitle("room")} – ${names.room(here)}`
      : activeTab === "threads" && shownThread
        ? shownThread.name
        : activeTab === "threads" && shownPlanet
          ? shownPlanet.name
          : activeTab === "threads" && feature
            ? t(($) => $.itrackie.features[feature])
            : activeTab === "private" && shownChannel
              ? channelLabel(t, shownChannel, characterLookup(view))
              : tabTitle(activeTab);
  const roomLogEntries = activeTab === "room" ? view.log.filter((e) => shownInMode(e, here, logMode)) : [];
  const hasExportableChat = !!exportChannel && view.readChannels.includes(exportChannel) && (view.chatCounts[exportChannel] ?? 0) > 0;
  const onExport = (() => {
    if (!chatExport || !exportChannel) return undefined;
    if (activeTab === "room") {
      const fetchChat = logMode !== "mine" && hasExportableChat;
      if (roomLogEntries.length === 0 && !fetchChat) return undefined;
      return () => chatExport.request(exportChannel, exportName, { log: roomLogEntries, showRooms: logMode === "mine", fetchChat });
    }
    return hasExportableChat ? () => chatExport.request(exportChannel, exportName) : undefined;
  })();

  // The title row's title: an open thread or private channel is titled by its own name (it may hold emotes), anything
  // else by its tab. Drawn as large as the row's icon buttons, smaller if that doesn't fit (useTitleFit).
  const titleRich = activeTab === "threads" ? !!shownThread : activeTab === "private" && !!shownChannel;
  const titleText =
    activeTab === "threads" && shownThread ? shownThread.name
    : activeTab === "threads" && shownPlanet ? shownPlanet.name
    : activeTab === "threads" && feature ? t(($) => $.itrackie.features[feature])
    : activeTab === "private" && shownChannel ? (channelPlanShown ? `${channelLabel(t, shownChannel, characterLookup(view))} – ${t(($) => $.plans.planTab)}` : channelLabel(t, shownChannel, characterLookup(view)))
    : activeTab === "room" ? `${tabTitle("room")} – ${names.room(here)}`
    : tabTitle(activeTab);
  const titleRef = useTitleFit<HTMLHeadingElement>(titleText);
  const [headSlot, setHeadSlot] = useState<HTMLDivElement | null>(null);
  const mobile = useMobile();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const slideRef = useRef<HTMLDivElement | null>(null);
  // Rendered tab order for phone swipe (#715); hidden tabs are omitted so swipes skip them.
  const visibleTabs = useMemo<ITrackieTab[]>(
    () => [
      "room",
      "announcements",
      "global",
      "threads",
      ...(showsPrivate ? (["private"] as const) : []),
      ...(mush ? (["mush"] as const) : []),
      ...(graveyard ? (["graveyard"] as const) : []),
      ...(searchable ? (["search"] as const) : []),
    ],
    [showsPrivate, mush, graveyard, searchable],
  );
  useSwipeTabs({ enabled: mobile, cardRef, slideRef, tabs: visibleTabs, activeTab, onSelect: setTab });

  return (
    <MentionsProvider view={view} observer={observer}>
    <ChatDraftsContext.Provider value={drafts}>
    <ChatJumpContext.Provider value={jump}>
    <div className={blurredVision(view) ? "hud-card itrackie blurred-vision" : "hud-card itrackie"}>
      <ChatExportView view={view} />
      <ExpeditionReportDialog report={view.expeditions.find((r) => r.id === report)} onClose={() => setReport(null)} />
      <Tabs.Root className="tabbed-view" value={activeTab} onValueChange={(v) => setTab(v as ITrackieTab)}>
        <Tabs.List className="itrackie-tabs">
          <IconTab value="room" src={TAB_ICONS.roomLog} label={tabLabel("room", t(($) => $.itrackie.tabs.room))} badge={unread.room} badgeAlert={roomAlert} />
          <IconTab value="announcements" src={TAB_ICONS.announcements} artFit="center" label={tabLabel("announcements", t(($) => $.itrackie.tabs.announcements))} badge={unread.announcements} badgeAlert={tabMentions.announcements} />
          <IconTab value="global" src={TAB_ICONS.global} label={tabLabel("global", t(($) => $.itrackie.tabs.global))} badge={unread.global} badgeAlert={tabMentions.global} />
          <IconTab value="threads" src={TAB_ICONS.threads} label={tabLabel("threads", t(($) => $.itrackie.tabs.threads))} badge={unread.threads} badgeAlert={tabMentions.threads} />
          {showsPrivate && <IconTab value="private" src={TAB_ICONS.private} label={tabLabel("private", t(($) => $.channels.tab))} badge={unread.private} badgeAlert={tabMentions.private} />}
          {mush && (
            <IconTab
              value="mush"
              src={TAB_ICONS.mushChat}
              label={tabLabel("mush", t(($) => $.itrackie.tabs.mush))}
              badge={unread.mush}
              badgeAlert={tabMentions.mush}
              className={`mush-tab${unread.mush > 0 ? " unread" : ""}`}
            />
          )}
          {graveyard && <IconTab value="graveyard" src={TAB_ICONS.graveyard} label={tabLabel("graveyard", t(($) => $.itrackie.tabs.graveyard))} badge={unread.graveyard} badgeAlert={tabMentions.graveyard} />}
          {searchable && <IconTab value="search" src={TAB_ICONS.search} label={t(($) => $.itrackie.tabs.search)} />}
        </Tabs.List>
        <div className="cut-card outlined-card itrackie-card" ref={cardRef}>
          <div className="itrackie-slide" ref={slideRef}>
          {/* An open thread or private channel is titled by its own name (the tab already says which), with the way back to
              the list beside it; an open channel's Invite and Leave follow. The Threads list has its + before the title. */}
          {/* The header: the title row, then the open feed's chips and page bar, portaled into the slot (itrackieHead.tsx). */}
          <div className="tabbed-head">
          <div className="tabbed-title-row">
            <h2 className="tabbed-title" ref={titleRef}>
              {titleRich ? <InlineMarkdown text={titleText} /> : titleText}
            </h2>
            {backTo === "threads" && (
              <IconButton className="icon-regular" icon={<ArrowIcon direction="left" />} label={t(($) => $.itrackie.threads.back)} onClick={goBack} />
            )}
            {activeTab === "private" && shownChannel && (
              <>
                {/* From the plan, back to the channel's messages; from the messages, back to the list. */}
                <IconButton
                  className="icon-regular"
                  icon={<ArrowIcon direction="left" />}
                  label={channelPlanShown ? t(($) => $.channels.backToMessages) : t(($) => $.channels.back)}
                  onClick={goBack}
                />
                <ChannelMenu
                  view={view}
                  channel={shownChannel}
                  pane={channelPane}
                  onPane={setChannelPane}
                  onCompose={() => setComposingPlan(true)}
                  canPlan={!!channels?.onPostPlan}
                  onInvite={channels?.onInvite}
                  onRename={channels?.onRename}
                  onLeave={channels?.onLeave}
                  onMarkRead={readStore && markable > 0 ? markAllRead : undefined}
                  onExport={onExport}
                />
              </>
            )}
            {/* The Threads list's + starts a thread. */}
            {activeTab === "threads" && !shownThread && !shownPlanet && !feature && <NewThreadButton view={view} composing={composing} onComposing={setComposing} onCancel={closeComposer} />}
            {/* An open feature or planet thread opens the room view's tracker panel on its tab (#673). */}
            {activeTab === "threads" && openTracker && (shownPlanet ? (
              <IconButton src={TAB_ICONS.trackers} label={t(($) => $.trackers.open)} className="icon-regular" onClick={() => openTracker("astrophysics", shownPlanet.id)} />
            ) : feature && isTracked(feature) ? (
              <IconButton src={TAB_ICONS.trackers} label={t(($) => $.trackers.open)} className="icon-regular" onClick={() => openTracker(feature)} />
            ) : null)}
            {/* The ⋯ menu is always rightmost. An open channel's Mark all read is in its own ⋯ menu (ChannelMenu). */}
            {!(activeTab === "private" && shownChannel) && (
              <TabMenu
                tabName={activeTab === "threads" && shownThread ? spokenText(shownThread.name, t) : activeTab === "threads" && shownPlanet ? shownPlanet.name : activeTab === "threads" && feature ? t(($) => $.itrackie.features[feature]) : tabTitle(activeTab)}
                onMarkRead={(activeTab === "room" ? (logStore || readStore) : readStore) && markable > 0 ? markAllRead : undefined}
                onExport={onExport}
              />
            )}
          </div>
          <div className="itrackie-head-tools" ref={setHeadSlot} />
          </div>

          <ITrackieHeadSlot.Provider value={headSlot}>
          {/* keepMounted: hidden with CSS, so chat drafts survive switching tabs. */}
          <Tabs.Panel className="itrackie-panel" value="room" aria-label={t(($) => $.itrackie.tabs.room)} keepMounted>
            {camera && (
              <HeadTools active={activeTab === "room"}>
                <RoomSwitch
                  rooms={[
                    { room: camera.room, label: names.room(camera.room), unread: unreadByChip(cameraView(view, camera), logRead).room + unreadIn(camera.room) },
                    { room: view.you.room, label: t(($) => $.cameraWatch.own), unread: unreadByChip(view, logRead).room + unreadIn(view.you.room) },
                  ]}
                  shown={here}
                  onShow={(room) => setOwnRoomFor(room === camera.room ? null : camera.room)}
                />
              </HeadTools>
            )}
            <RoomLog view={roomView} active={activeTab === "room"} observer={observer} roomChatUnread={unreadIn(here)} roomChatMention={roomMention} onRead={setReport} onSend={channels ? (text) => onChat(roomChannel(here), text) : undefined} onToggle={onToggle} />
          </Tabs.Panel>

          <Tabs.Panel className="itrackie-panel" value="announcements" aria-label={t(($) => $.itrackie.tabs.announcements)} keepMounted>
            <Thread view={view} channel={ANNOUNCEMENTS_CHANNEL} onToggle={onToggle} active={activeTab === "announcements"} />
          </Tabs.Panel>

          <Tabs.Panel className="itrackie-panel" value="global" aria-label={t(($) => $.itrackie.tabs.global)} keepMounted>
            <Thread view={view} channel="global" placeholder={t(($) => $.itrackie.globalPlaceholder)} onSend={(text, as) => onChat("global", text, as)} onToggle={onToggle} threadLinks={threadLinks} active={activeTab === "global"} />
          </Tabs.Panel>

          <Tabs.Panel className="itrackie-panel" value="threads" aria-label={t(($) => $.itrackie.tabs.threads)} keepMounted>
            <Threads
              view={view}
              active={activeTab === "threads"}
              open={shownThread?.id ?? null}
              featureOpen={feature !== null || shownPlanet !== undefined}
              onOpen={setOpenThread}
              onOpenFeature={setFeature}
              onOpenPlanet={setOpenPlanet}
              featureUnread={featureUnread}
              featureMention={featureMentions}
              composing={composing}
              name={threadName}
              onName={setThreadName}
              message={threadMessage}
              onMessage={setThreadMessage}
              starter={starter}
              onCancel={closeComposer}
              onCreate={onCreateThread}
              onChat={onChat}
              onToggle={onToggle}
            />
            {/* Only the open feature or planet is mounted; drafts, composer height and Post as live in ChatDraftsContext (#535). */}
            {shownPlanet && <PlanetThread key={shownPlanet.id} view={view} planet={shownPlanet} active={activeTab === "threads"} onChat={onChat} onToggle={onToggle} />}
            {feature !== null && (
              <FeatureView
                key={feature}
                feature={feature}
                view={view}
                active={activeTab === "threads"}
                onChat={onChat}
                onToggle={onToggle}
              />
            )}
          </Tabs.Panel>

          {mush && (
            <Tabs.Panel className="itrackie-panel" value="mush" aria-label={t(($) => $.itrackie.tabs.mush)} keepMounted>
              <Thread view={view} channel={MUSH_CHANNEL} placeholder={t(($) => $.itrackie.mushPlaceholder)} onSend={(text, as) => onChat(MUSH_CHANNEL, text, as)} onToggle={onToggle} active={activeTab === "mush"} />
            </Tabs.Panel>
          )}

          {graveyard && (
            <Tabs.Panel className="itrackie-panel" value="graveyard" aria-label={t(($) => $.itrackie.tabs.graveyard)} keepMounted>
              <Thread view={view} channel={GRAVEYARD_CHANNEL} placeholder={t(($) => $.itrackie.graveyardPlaceholder)} onSend={(text, as) => onChat(GRAVEYARD_CHANNEL, text, as)} onToggle={onToggle} active={activeTab === "graveyard"} />
            </Tabs.Panel>
          )}

          <Tabs.Panel className="itrackie-panel" value="private" aria-label={t(($) => $.channels.tab)} keepMounted>
            <PrivateChannels view={view} active={activeTab === "private"} open={shownChannel?.id ?? null} onOpen={setOpenChannel} pane={channelPane} onPane={setChannelPane} composing={composingPlan} onComposing={setComposingPlan} onChat={onChat} onToggle={onToggle} {...channels} />
          </Tabs.Panel>

          {searchable && (
            <Tabs.Panel className="itrackie-panel" value="search" aria-label={t(($) => $.itrackie.tabs.search)} keepMounted>
              <ChatSearchPanel
                threads={view.threads}
                privateChannels={view.privateChannels}
                players={view.players}
                readChannels={view.readChannels}
                youId={observer ? undefined : view.you.id}
                youCharacter={observer ? undefined : view.you.character}
                cyclesPerDay={view.config.cyclesPerDay}
                quiet={quiet}
                onOpen={openHit}
              />
            </Tabs.Panel>
          )}
          </ITrackieHeadSlot.Provider>
          </div>
        </div>
        <TabOutline />
      </Tabs.Root>
    </div>
    </ChatJumpContext.Provider>
    </ChatDraftsContext.Provider>
    </MentionsProvider>
  );
}, (a, b) => {
  const [v, w] = [a.view, b.view];
  return (
    a.observer === b.observer &&
    a.quiet === b.quiet &&
    a.roomLogRequest === b.roomLogRequest &&
    a.planetRequest === b.planetRequest &&
    a.onBackStep === b.onBackStep &&
    a.onChat === b.onChat &&
    a.onCreateThread === b.onCreateThread &&
    a.onToggle === b.onToggle &&
    a.channels === b.channels &&
    v.you.id === w.you.id &&
    v.you.character === w.you.character &&
    v.you.room === w.you.room &&
    v.you.alive === w.you.alive &&
    v.you.mentions === w.you.mentions &&
    v.statuses === w.statuses &&
    v.cycle === w.cycle &&
    v.day === w.day &&
    v.phase === w.phase &&
    v.preselection === w.preselection &&
    v.log === w.log &&
    v.watching === w.watching &&
    v.logSeen === w.logSeen &&
    v.logWindows === w.logWindows &&
    v.startCycle === w.startCycle &&
    v.chat === w.chat &&
    v.chatCounts === w.chatCounts &&
    v.chatUnheard === w.chatUnheard &&
    v.chatChannels === w.chatChannels &&
    v.readChannels === w.readChannels &&
    v.threads === w.threads &&
    v.privateChannels === w.privateChannels &&
    v.channelLimit === w.channelLimit &&
    v.plans === w.plans &&
    v.sharedPlanets === w.sharedPlanets &&
    v.finalTrackers === w.finalTrackers &&
    v.expeditions === w.expeditions &&
    v.config === w.config &&
    jsonEqual(v.radioHack, w.radioHack) &&
    ((v.plans.length === 0 && w.plans.length === 0) || v.actions === w.actions) &&
    sameTrackiePlayers(v.players, w.players)
  );
});

/** The open feature inside the Threads tab. Mounted with `key={feature}` so switching is a clean remount (#535). */
function FeatureView({
  feature,
  view,
  active,
  onChat,
  onToggle,
}: {
  feature: FeatureChannel;
  view: PlayerView;
  active: boolean;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
}) {
  const { t } = useTranslation();
  const name = t(($) => $.itrackie.features[feature]);
  return (
    <div className="feature">
      <Thread
        view={view}
        channel={feature}
        placeholder={t(($) => $.itrackie.featurePlaceholder, { name })}
        onSend={(text, as) => onChat(feature, text, as)}
        onToggle={onToggle}
        active={active}
      />
    </div>
  );
}

