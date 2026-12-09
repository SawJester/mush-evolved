// Right panel: the iTrackie. Tabs for the current room's log, global chat, the
// Threads tab (the feature threads, then the threads under global chat, Discord-style;
// one open at a time, picked from its list), plus a collapsible for private channels, and Search (#618). Chat input stays
// in the DOM regardless of renderer (CLAUDE.md).


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { Tabs } from "@base-ui/react/tabs";
import { ANNOUNCEMENTS_CHANNEL, blurredVision, ITRACKIE_ITEM, GRAVEYARD_CHANNEL, MUSH_CHANNEL, roomChannel, type ChannelId, type ChatLine, type ChatRead, type FeatureChannel, type PlayerView, type PrivateChannelId, type SharedPlanetId, type SharedReportId, type ThreadId, unreadCount } from "@mush2/shared";
import { ChatDraftsContext, createDraftStore } from "../chatDrafts.ts";
import { useChatReadStore, useReadSnapshot } from "../chatRead.ts";
import { featureOf, mentionsByFeature, mentionsByTab, readAllInFeature, readAllOn, tabOf, unreadByFeature, unreadByTab, type TabId } from "./chatTabs.ts";
import { useChatSearch } from "../chatSearchClient.tsx";
import { ChatJumpContext, type ChatJump, type JumpTarget } from "./chatJump.ts";
import { useReplayHud } from "./replayHud.tsx";
import { MentionsProvider } from "./mentionsContext.tsx";
import { ChatSearchPanel } from "./ChatSearch.tsx";
import { useAnnouncements } from "./useAnnouncements.ts";
import { loadThreadsTab, openThreadItem, resolveThread, saveThreadsTab, type OpenItem } from "../threadsTab.ts";
import { Hint, IconTab } from "./IconButton.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { RoomLog } from "./RoomLog.tsx";
import { hasUnreadDanger, unreadByChip, unreadKeys, useLogRead, useLogReadStore } from "../logRead.ts";
import { useRoomLogMode } from "../roomLogMode.ts";
import { ChannelMenu, PrivateChannels, channelLabel, planFor, type ChannelHandlers, type ChannelPane } from "./PrivateChannels.tsx";
import { Thread, type ThreadLinks } from "./Thread.tsx";
import { NewThreadButton, Threads, threadNameFrom } from "./Threads.tsx";
import { RichText } from "../emotes/Emote.tsx";
import { spokenText } from "../emotes/spoken.ts";
import { SharedPlanets } from "./SharedPlanets.tsx";
import { SharedPlantsCard } from "./SharedPlantsCard.tsx";
import { SharedPilgredCard } from "./SharedPilgredCard.tsx";
import { SharedReports } from "./SharedReports.tsx";
import { ResearchTracker } from "./ResearchTracker.tsx";
import { ProjectTracker } from "./ProjectTracker.tsx";
import { RebelTracker } from "./RebelTracker.tsx";
import { ExpeditionReportDialog } from "./ExpeditionReportDialog.tsx";
import { TAB_ICONS } from "../art/assets.ts";
import type { Submitted } from "../reliableSubmit.ts";

export type { ChannelHandlers };


const NO_UNREAD: Record<TabId, number> = { room: 0, announcements: 0, global: 0, threads: 0, private: 0, mush: 0, graveyard: 0 };
const NO_MENTIONS: Record<TabId, boolean> = { room: false, announcements: false, global: false, threads: false, private: false, mush: false, graveyard: false };

/** The chat tabs, plus Search (#618), which holds no channel of its own. */
type ITrackieTab = TabId | "search";

const TAB_TITLES = {
  search: "itrackie.tabs.search",
  room: "itrackie.tabs.room",
  announcements: "itrackie.tabs.announcements",
  global: "itrackie.tabs.global",
  threads: "itrackie.tabs.threads",
  private: "channels.tab",
  mush: "itrackie.tabs.mush",
  graveyard: "itrackie.tabs.graveyard",
} as const;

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

export function ITrackie({
  view,
  onChat,
  onCreateThread,
  onToggle,
  onShareReport,
  channels,
  roomLogRequest,
  quiet = false,
}: {
  /** Nothing new is read out (a replay: stepping through frames isn't news). */
  quiet?: boolean;
  view: PlayerView;
  /** Bumped each time the player acts; switches to the Room tab to show the result. */
  roomLogRequest: number;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  /** Starts a thread under global chat, from global message `from` or on its own, with its first message when `text` isn't blank (#589). */
  onCreateThread: (name: string, from: number | undefined, text: string) => Submitted;
  /** Tick or untick a checkbox in one of your own messages (`line` is 0-based). */
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
  /** Share one of your expedition reports in the Expeditions feature. Absent in a read-only view (a replay). */
  onShareReport?: ((report: string, text: string) => Submitted) | undefined;
  /** Absent in a read-only view (a replay): no leaving, inviting or creating private channels. */
  channels?: ChannelHandlers | undefined;
}) {
  const { t } = useTranslation();
  const names = useNames();
  const [tab, setTab] = useState<ITrackieTab>("room");
  // Search needs the socket: a replay has none, so no tab (replay search is #606).
  const searchable = useChatSearch() !== null;
  // Per-channel drafts live as long as the game's iTrackie stays mounted (not a module singleton, never localStorage).
  const [drafts] = useState(createDraftStore);
  useEffect(() => {
    if (roomLogRequest > 0) setTab("room");
  }, [roomLogRequest]);
  const here = view.you.room;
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
  // The dead lose private channels (#45) but keep the Room tab frozen at death (#605, owner 2026-12-05).
  const alive = view.you.alive;
  const activeTab: ITrackieTab =
    (!alive && tab === "private") || (tab === "mush" && !mush) || (tab === "graveyard" && !graveyard) || (tab === "search" && !searchable)
      ? "room"
      : tab;
  const { tabs: chatUnread, features: featureUnread, tabMentions, featureMentions } = useUnread(view);
  useOwnMessagesRead(view);
  // The Room tab counts the room log's unread lines (#513), your private lines from every room included (#578), plus
  // unread verbal room chat; the other tabs count their chat.
  const logRead = useLogRead();
  const logMode = useRoomLogMode();
  const unread: Record<TabId, number> = { ...chatUnread, room: unreadKeys(view, logRead).length + chatUnread.room };
  const roomAlert = hasUnreadDanger(view, logRead) || tabMentions.room;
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
  const readSnap = useReadSnapshot();
  const tabLabel = (tab: TabId, name: string) =>
    unread[tab] ? t(tabMentions[tab] ? "itrackie.unreadTabMention" : "itrackie.unreadTab", { name, count: unread[tab] }) : name;
  const carrying = view.inventory.some((i) => i.type === ITRACKIE_ITEM);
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
  // Astrophysics: the shared planet picked (null for the feature's general thread), and whether the list shows the
  // entries no longer applicable (client-only, off by default). A hidden entry falls back to the general thread.
  const [sharedPlanet, setSharedPlanet] = useState<SharedPlanetId | null>(null);
  const [showStale, setShowStale] = useState(false);
  // Expeditions: the shared report picked (null for the feature's general thread).
  const [sharedReport, setSharedReport] = useState<SharedReportId | null>(null);
  const shownSharedReport = view.sharedReports.find((e) => e.id === sharedReport)?.id ?? null;
  // The expedition report open from the room log or the Expeditions feature, by id (`view.expeditions`).
  const [report, setReport] = useState<string | null>(null);
  const shownSharedPlanet = view.sharedPlanets.find((e) => e.id === sharedPlanet && (showStale || !e.stale))?.id ?? null;
  // What Mark all read clears (#400): on the Room tab, what its mode covers (#578): Room the room's log lines and room
  // chat, Mine your private lines from every room, Both all of those. Inside an open thread
  // (#516), private channel or feature, only what is open: the thread or channel, the picked shared planet or report,
  // else the feature with its shared entries. On a list, every channel on the tab.
  const openRead: ChatRead | null =
    activeTab === "threads" && shownThread
      ? { [shownThread.id]: view.chatCounts[shownThread.id] ?? 0 }
      : activeTab === "private" && shownChannel
        ? { [shownChannel.id]: view.chatCounts[shownChannel.id] ?? 0 }
        : activeTab === "threads" && feature
          ? readAllInFeature(view, feature, (feature === "astrophysics" && shownSharedPlanet) || (feature === "expeditions" && shownSharedReport) || null)
          : null;
  const roomChips = unreadByChip(view, logRead);
  const markable = openRead
    ? readSnap
      ? Object.keys(openRead).reduce((n, c) => n + unreadCount(view.chatCounts, readSnap.read, c as ChannelId, view.chatUnheard, readSnap.local), 0)
      : 0
    : activeTab === "room"
      ? (logMode === "mine" ? 0 : roomChips.room + chatUnread.room) + (logMode === "room" ? 0 : roomChips.mine)
      : activeTab === "search"
        ? 0
        : unread[activeTab];
  const markAllRead = () => {
    if (activeTab === "search") return;
    if (activeTab === "room") logStore?.markAll(logMode);
    if (activeTab !== "room" || logMode !== "mine") readStore?.markAll(openRead ?? readAllOn(view, activeTab));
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
      else {
        setFeature(f);
        if (f === "astrophysics") {
          setSharedPlanet(c === f ? null : (c as SharedPlanetId));
          if (view.sharedPlanets.some((e) => e.id === c && e.stale)) setShowStale(true);
        }
        if (f === "expeditions") setSharedReport(c === f ? null : (c as SharedReportId));
      }
    }
    if (to === "private") setOpenChannel(c as PrivateChannelId);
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
          ? (shownThread?.id ?? ((feature === "astrophysics" && shownSharedPlanet) || (feature === "expeditions" && shownSharedReport) || feature))
          : null;
  useAnnouncements(view, reading, quiet);

  return (
    <MentionsProvider view={view}>
    <ChatDraftsContext.Provider value={drafts}>
    <ChatJumpContext.Provider value={jump}>
    <div className={blurredVision(view) ? "hud-card itrackie blurred-vision" : "hud-card itrackie"}>
      <ExpeditionReportDialog report={view.expeditions.find((r) => r.id === report)} onClose={() => setReport(null)} canShare={view.canShareReports} onShare={onShareReport} />
      <Tabs.Root className="itrackie-tabs-root" value={activeTab} onValueChange={(v) => setTab(v as ITrackieTab)}>
        <Tabs.List className="itrackie-tabs">
          <IconTab value="room" src={TAB_ICONS.roomLog} label={tabLabel("room", t("itrackie.tabs.room"))} badge={unread.room} badgeAlert={roomAlert} />
          <IconTab value="announcements" src={TAB_ICONS.announcements} label={tabLabel("announcements", t("itrackie.tabs.announcements"))} badge={unread.announcements} badgeAlert={tabMentions.announcements} />
          <IconTab value="global" src={TAB_ICONS.global} label={tabLabel("global", t("itrackie.tabs.global"))} badge={unread.global} badgeAlert={tabMentions.global} />
          <IconTab value="threads" src={TAB_ICONS.threads} label={tabLabel("threads", t("itrackie.tabs.threads"))} badge={unread.threads} badgeAlert={tabMentions.threads} />
          {alive && <IconTab value="private" src={TAB_ICONS.private} label={tabLabel("private", t("channels.tab"))} badge={unread.private} badgeAlert={tabMentions.private} />}
          {mush && (
            <IconTab
              value="mush"
              src={TAB_ICONS.mushChat}
              label={tabLabel("mush", t("itrackie.tabs.mush"))}
              badge={unread.mush}
              badgeAlert={tabMentions.mush}
              className={`mush-tab${unread.mush > 0 ? " unread" : ""}`}
            />
          )}
          {graveyard && <IconTab value="graveyard" src={TAB_ICONS.graveyard} label={tabLabel("graveyard", t("itrackie.tabs.graveyard"))} badge={unread.graveyard} badgeAlert={tabMentions.graveyard} />}
          {searchable && <IconTab value="search" src={TAB_ICONS.search} label={t("itrackie.tabs.search")} />}
        </Tabs.List>
        <div className="cut-card itrackie-card">
          {/* An open thread or private channel is titled by its own name (the tab already says which), with the way back to
              the list beside it; an open channel's Invite and Leave follow. The Threads list has its + before the title. */}
          <div className="itrackie-title-row">
            {/* The Threads list's +, left of its title, starts a thread. */}
            {activeTab === "threads" && !shownThread && !feature && <NewThreadButton view={view} composing={composing} onComposing={setComposing} onCancel={closeComposer} />}
            <h2 className="itrackie-title">
              {activeTab === "threads" && shownThread ? <RichText text={shownThread.name} /> : activeTab === "threads" && feature ? t(`itrackie.features.${feature}`) : activeTab === "private" && shownChannel ? <RichText text={channelPlanShown ? `${channelLabel(t, shownChannel)} – ${t("plans.planTab")}` : channelLabel(t, shownChannel)} /> : t(TAB_TITLES[activeTab])}
              {activeTab === "room" && ` – ${names.room(here)}`}
            </h2>
            {activeTab === "threads" && (shownThread || feature) && (
              <Hint label={t("itrackie.threads.back")}>
                <button type="button" className="thread-back" aria-label={t("itrackie.threads.back")} onClick={() => setOpen(null)}>
                  ←
                </button>
              </Hint>
            )}
            {activeTab === "private" && shownChannel && (
              <>
                {/* From the plan, back to the channel's messages; from the messages, back to the list. */}
                <Hint label={channelPlanShown ? t("channels.backToMessages") : t("channels.back")}>
                  <button
                    type="button"
                    className="thread-back"
                    aria-label={channelPlanShown ? t("channels.backToMessages") : t("channels.back")}
                    onClick={() => (channelPlanShown ? setChannelPane("messages") : setOpenChannel(null))}
                  >
                    ←
                  </button>
                </Hint>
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
                />
              </>
            )}
            {/* An open channel's Mark all read is in its ⋯ menu. */}
            {!(activeTab === "private" && shownChannel) && (activeTab === "room" ? (logStore || readStore) : readStore) && markable > 0 && (
              <button type="button" className="mark-read" aria-label={t("itrackie.markReadIn", { name: activeTab === "threads" && shownThread ? spokenText(shownThread.name, t) : activeTab === "threads" && feature ? t(`itrackie.features.${feature}`) : t(TAB_TITLES[activeTab]) })} onClick={markAllRead}>
                {t("itrackie.markRead")}
              </button>
            )}
          </div>

          {/* keepMounted: hidden with CSS, so chat drafts survive switching tabs. */}
          <Tabs.Panel className="itrackie-panel" value="room" aria-label={t(TAB_TITLES.room)} keepMounted>
            <RoomLog view={view} roomChatUnread={chatUnread.room} onRead={setReport} onSend={channels ? (text) => onChat(roomChannel(here), text) : undefined} onToggle={onToggle} />
          </Tabs.Panel>

          <Tabs.Panel className="itrackie-panel" value="announcements" aria-label={t(TAB_TITLES.announcements)} keepMounted>
            <Thread view={view} channel={ANNOUNCEMENTS_CHANNEL} onToggle={onToggle} active={activeTab === "announcements"} />
          </Tabs.Panel>

          <Tabs.Panel className="itrackie-panel" value="global" aria-label={t(TAB_TITLES.global)} keepMounted>
            <Thread view={view} channel="global" placeholder={t("itrackie.globalPlaceholder")} onSend={(text, as) => onChat("global", text, as)} onToggle={onToggle} threadLinks={threadLinks} active={activeTab === "global"} />
          </Tabs.Panel>

          <Tabs.Panel className="itrackie-panel" value="threads" aria-label={t(TAB_TITLES.threads)} keepMounted>
            <Threads
              view={view}
              active={activeTab === "threads"}
              open={shownThread?.id ?? null}
              featureOpen={feature !== null}
              onOpen={setOpenThread}
              onOpenFeature={setFeature}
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
            {/* Only the open feature is mounted; drafts, composer height and Post as live in ChatDraftsContext (#535). */}
            {feature !== null && (
              <FeatureView
                key={feature}
                feature={feature}
                view={view}
                active={activeTab === "threads"}
                alive={alive}
                carrying={carrying}
                sharedPlanet={shownSharedPlanet}
                onPickPlanet={setSharedPlanet}
                showStale={showStale}
                onShowStale={setShowStale}
                sharedReport={shownSharedReport}
                onPickReport={setSharedReport}
                onRead={setReport}
                onChat={onChat}
                onToggle={onToggle}
              />
            )}
          </Tabs.Panel>

          {mush && (
            <Tabs.Panel className="itrackie-panel" value="mush" aria-label={t(TAB_TITLES.mush)} keepMounted>
              <Thread view={view} channel={MUSH_CHANNEL} placeholder={t("itrackie.mushPlaceholder")} onSend={(text, as) => onChat(MUSH_CHANNEL, text, as)} onToggle={onToggle} active={activeTab === "mush"} />
            </Tabs.Panel>
          )}

          {graveyard && (
            <Tabs.Panel className="itrackie-panel" value="graveyard" aria-label={t(TAB_TITLES.graveyard)} keepMounted>
              <Thread view={view} channel={GRAVEYARD_CHANNEL} placeholder={t("itrackie.graveyardPlaceholder")} onSend={(text, as) => onChat(GRAVEYARD_CHANNEL, text, as)} onToggle={onToggle} active={activeTab === "graveyard"} />
            </Tabs.Panel>
          )}

          <Tabs.Panel className="itrackie-panel" value="private" aria-label={t(TAB_TITLES.private)} keepMounted>
            <PrivateChannels view={view} active={activeTab === "private"} open={shownChannel?.id ?? null} onOpen={setOpenChannel} pane={channelPane} onPane={setChannelPane} composing={composingPlan} onComposing={setComposingPlan} onChat={onChat} onToggle={onToggle} {...channels} />
          </Tabs.Panel>

          {searchable && (
            <Tabs.Panel className="itrackie-panel" value="search" aria-label={t(TAB_TITLES.search)} keepMounted>
              <ChatSearchPanel
                threads={view.threads}
                privateChannels={view.privateChannels}
                players={view.players}
                youId={view.you.id}
                youCharacter={view.you.character}
                cyclesPerDay={view.config.cyclesPerDay}
                quiet={quiet}
                onOpen={openHit}
              />
            </Tabs.Panel>
          )}
        </div>
        <TabOutline />
      </Tabs.Root>
    </div>
    </ChatJumpContext.Provider>
    </ChatDraftsContext.Provider>
    </MentionsProvider>
  );
}

/** The open feature inside the Threads tab. Mounted with `key={feature}` so switching is a clean remount (#535). */
function FeatureView({
  feature,
  view,
  active,
  alive,
  carrying,
  sharedPlanet,
  onPickPlanet,
  showStale,
  onShowStale,
  sharedReport,
  onPickReport,
  onRead,
  onChat,
  onToggle,
}: {
  feature: FeatureChannel;
  view: PlayerView;
  active: boolean;
  alive: boolean;
  carrying: boolean;
  sharedPlanet: SharedPlanetId | null;
  onPickPlanet: (id: SharedPlanetId | null) => void;
  showStale: boolean;
  onShowStale: (show: boolean) => void;
  sharedReport: SharedReportId | null;
  onPickReport: (id: SharedReportId | null) => void;
  onRead: (report: string) => void;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
}) {
  const { t } = useTranslation();
  const name = t(`itrackie.features.${feature}`);
  // Astrophysics lists the shared planets, each with its own thread, as its tracker (owner, 2026-10-31).
  if (feature === "astrophysics") {
    return (
      <div className="feature">
        <SharedPlanets view={view} active={active} picked={sharedPlanet} onPick={onPickPlanet} showStale={showStale} onShowStale={onShowStale} onChat={onChat} onToggle={onToggle} />
      </div>
    );
  }
  // Expeditions lists your reports and the shared ones, each with its own thread (owner, 2026-11-07, #356).
  if (feature === "expeditions") {
    return (
      <div className="feature">
        <SharedReports view={view} active={active} picked={sharedReport} onPick={onPickReport} onRead={onRead} onChat={onChat} onToggle={onToggle} />
      </div>
    );
  }
  return (
    <div className="feature">
      {feature === "botany" && view.sharedPlants ? (
        <SharedPlantsCard shared={view.sharedPlants} view={view} />
      ) : feature === "pilgred" && view.sharedPilgred ? (
        <SharedPilgredCard shared={view.sharedPilgred} view={view} />
      ) : !alive || (feature !== "research" && feature !== "neron" && feature !== "comms") ? null : !carrying ? (
        // Every feature will get its own tracker; the ones without one yet show none (owner, 2026-11-22).
        <p className="sub">{t("itrackie.needITrackieTrack")}</p>
      ) : feature === "research" ? (
        <ResearchTracker view={view} />
      ) : feature === "comms" ? (
        <RebelTracker view={view} />
      ) : (
        <ProjectTracker view={view} />
      )}
      <Thread
        view={view}
        channel={feature}
        placeholder={t("itrackie.featurePlaceholder", { name })}
        onSend={(text, as) => onChat(feature, text, as)}
        onToggle={onToggle}
        active={active}
      />
    </div>
  );
}

