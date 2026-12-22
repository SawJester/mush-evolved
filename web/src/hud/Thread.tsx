import { Fragment, memo, useLayoutEffect, useRef, useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNames } from "../i18n/names.ts";
import { chatPageOf, everyoneChannel, jsonEqual, mentionsEveryone, mentionsUsername, type CharacterId, type ChannelId, type ChatLine, type PlayerId, type PlayerView, type SeqRange, type ThreadId } from "@mush2/shared";
import { useChatDraft, useChatDrafts } from "../chatDrafts.ts";
import { pageItems, useChatPages, type ChatPagesError } from "../chatPages.tsx";
import { messageKey, useChatReadStore, useLocalReads, useReadCount } from "../chatRead.ts";
import { LogText } from "../emotes/LogText.tsx";
import { InlineMarkdown, Markdown } from "./Markdown.tsx";
import { useMentions } from "./mentionsContext.tsx";
import { shareOf, ShareEntry } from "./chatShares.tsx";
import { useFeedReading } from "./useFeedReading.ts";
import { dividerAt, dividerPlacement } from "./unreadDivider.ts";
import { CycleDivider } from "./CycleDivider.tsx";
import { FeedEntry, CrewAvatar, InfoMarker, NeronAvatar, NeronName, isNeronMessage } from "./FeedEntry.tsx";
import { ChatInput } from "./ChatInput.tsx";
import { Scroller } from "./Scroller.tsx";
import { MessageMenu, type MessageMenuProps } from "./MessageMenu.tsx";
import { useReportActions } from "./ReportDialog.tsx";
import { OutboxRows, useOutboxCount } from "./OutboxRows.tsx";
import { RECENT_ICON, TAB_ICONS } from "../art/assets.ts";
import { revealJumped, useJumpTarget } from "./chatJump.ts";
import { HeadTools } from "./itrackieHead.tsx";
import type { ReactNode } from "react";
import { entryId, MessageReplayBadge, useReplayHud } from "./replayHud.tsx";
import { sameRoster } from "./viewCompare.ts";

/** What global chat's messages link to: the thread started from one, or the form to start one. */
export interface ThreadLinks {
  open: (id: ThreadId) => void;
  start: (message: ChatLine) => void;
}

interface ThreadProps {
  view: PlayerView;
  channel: ChannelId;
  placeholder?: string;
  /** `as`: post as your Radio Piracy target (`view.radioHack`) instead of yourself. Absent for read-only channels. */
  onSend?: (text: string, as?: PlayerId) => void;
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
  /** Global chat only: each message links to its thread, or offers to start one. */
  threadLinks?: ThreadLinks;
  /** Shown above the messages (a thread's starter message). Re-rendered only when `headKey` changes. */
  head?: ReactNode;
  /** Everything `head` shows, as plain data: the memo compares this, never the `head` element itself. */
  headKey?: unknown;
  /**
   * The channel on screen: its tab, thread, feature or entry is the one picked. Opening it tracks the oldest unread
   * message for the unread bar (#400). Defaults to true for a thread shown on its own.
   */
  active?: boolean;
}

/**
 * Whether a `Thread` would render the same. Every chat tab stays mounted, so each new view would otherwise re-render
 * every channel and thread. This reads only the parts of the view a thread uses, which keep their identity across
 * updates that didn't touch them (`shareUnchanged`, shareView.ts). Callbacks are not compared: the thread calls the
 * latest ones through a ref (`useHandlers`).
 */
function sameThread(a: ThreadProps, b: ThreadProps): boolean {
  const [v, w] = [a.view, b.view];
  return (
    a.channel === b.channel &&
    a.placeholder === b.placeholder &&
    a.active === b.active &&
    !a.onSend === !b.onSend &&
    !a.threadLinks === !b.threadLinks &&
    !a.head === !b.head &&
    jsonEqual(a.headKey, b.headKey) &&
    v.chat === w.chat &&
    v.chatCounts === w.chatCounts &&
    v.chatUnheard === w.chatUnheard &&
    v.readChannels === w.readChannels &&
    v.chatChannels === w.chatChannels &&
    jsonEqual(v.radioHack, w.radioHack) &&
    v.threads === w.threads &&
    sameRoster(v.players, w.players) &&
    v.you.id === w.you.id &&
    v.you.character === w.you.character
  );
}

/** A chat channel: its messages, then an input. Read and post access come from the server. */
export const Thread = memo(function Thread({ view, channel, placeholder, onSend, onToggle, threadLinks, head, active = true }: ThreadProps) {
  const { t } = useTranslation();
  // The dead can read some channels but post in none.
  const readable = view.readChannels.includes(channel);
  const own = view.chatChannels.includes(channel);
  // Radio Piracy: where your target can post, you may post as them; in their private channels you aren't in, only as them.
  // The switch is the channel's draft's (#588), so Edit on a spoofed message that failed turns it back on.
  const drafts = useChatDrafts();
  const draft = useChatDraft(drafts, channel);
  const [ownAs, setOwnAs] = useState(false);
  const hackTarget = view.radioHack?.channels.includes(channel) ? view.radioHack.target : undefined;
  const asTarget = hackTarget !== undefined && (drafts ? draft?.as === hackTarget : ownAs);
  const setAsTarget = (next: boolean) => {
    if (drafts) drafts.set(channel, { as: next ? hackTarget : undefined });
    else setOwnAs(next);
  };
  // Post as outlives a switch only with text to post (#535): opening a channel whose draft is empty starts as yourself.
  useLayoutEffect(() => {
    if (drafts && !drafts.get(channel)?.text.trim()) drafts.set(channel, { as: undefined });
  }, [drafts, channel]);
  const outboxCount = useOutboxCount(channel);
  const postAs = hackTarget !== undefined && (asTarget || !own) ? hackTarget : undefined;
  const enabled = own || hackTarget !== undefined;
  const live = view.chat.filter((m) => m.channel === channel);
  const counts = threadLinks && messageCounts(view);
  const paging = usePaging(view, channel);
  const messages = paging.messages ?? live;
  const actions = useHandlers(onSend, onToggle, threadLinks);
  const total = view.chatCounts[channel] ?? 0;
  const unheard = view.chatUnheard?.[channel];
  const unread = useUnreadSeqs(channel, total, view.you.id);
  const marking = useReadMarking(channel, total, paging.latest, readable, live, unheard, unread);
  // After `useReadMarking`: its effect marks arrivals in view first, so this one sees them as read.
  const unreadBar = useUnreadBar(channel, total, active && readable, live, view.you.id, paging, unheard, marking.feed);
  useJump(channel, readable, paging, marking.feed);
  // Unsent messages sit at the tail of the latest page, where they'll land (#588).
  const unsent = readable && paging.latest && outboxCount > 0;
  const rows = readable && (messages.length > 0 || unsent);
  // A replay's viewer only watches, so "the dead can read, but not post" doesn't apply to them.
  const replay = useReplayHud() !== null;
  return (
    <div className="thread">
      {/* The page bar goes in the iTrackie's header while this channel is on screen (itrackieHead.tsx). */}
      {readable && paging.last > paging.first && (
        <HeadTools active={active}>
          <PageBar paging={paging} />
        </HeadTools>
      )}
      {/* The unread bar floats over the top of the feed, so the messages scroll on under it (owner, 2026-12-13). */}
      <div className="thread-body">
      {unreadBar.bar && <UnreadBar count={unreadBar.count} onJump={unreadBar.jump} />}
      <Scroller items={messages.length + (unsent ? outboxCount : 0)} scrollKey={paging.page} top={paging.fromTop}>
        {/* One tab stop per feed; arrow keys move between messages (owner, 2026-11-08). The rows' own controls stay tabbable. */}
        <ol
          ref={marking.feed}
          className="feed chat-feed"
          tabIndex={rows ? 0 : undefined}
          onPointerOver={marking.onPointerOver}
          onFocus={marking.onFocus}
          onClick={marking.onClick}
          onKeyDown={rows ? marking.onKeyDown : undefined}
        >
          {readable && head}
          {!readable && <li className="sub">{t(($) => $.itrackie.needITrackieRead)}</li>}
          {readable && paging.loading && <li className="sub">{t(($) => $.itrackie.pages.loading)}</li>}
          {readable && paging.error && <li className="sub chat-pages-error"><PagesError error={paging.error} /></li>}
          {readable && !paging.loading && !paging.error && messages.length === 0 && !unsent && <li className="sub">{t(($) => $.itrackie.noMessages)}</li>}
          {messages.map((m, i) => {
            const thread = threadLinks && !m.system ? view.threads.find((th) => th.from === m.seq) : undefined;
            const mine = m.from === view.you.id;
            return (
              <Fragment key={messageKey(m)}>
                {messages[i - 1]?.cycle !== m.cycle && <CycleDivider cycle={m.cycle} cyclesPerDay={view.config.cyclesPerDay} />}
                <ChatRow
                  message={m}
                  character={senderOf(view, m)}
                  mine={mine}
                  unread={unread(m)}
                  canToggle={mine && enabled}
                  canStartThread={!!threadLinks && !thread && enabled}
                  threadId={thread?.id}
                  threadName={thread?.name}
                  threadCount={thread ? (counts?.get(thread.id) ?? 0) : undefined}
                  actions={actions}
                />
              </Fragment>
            );
          })}
          {unsent && <OutboxRows channel={channel} characterOf={(as) => (as === undefined ? view.you.character : view.players.find((p) => p.id === as)?.character)} />}
        </ol>
      </Scroller>
      </div>
      {onSend && hackTarget !== undefined && <PostAs view={view} target={hackTarget} own={own} asTarget={postAs !== undefined} onChange={setAsTarget} />}
      {onSend && (
        readable && !enabled ? (
          !replay && <p className="sub chat-read-only">{t(($) => $.itrackie.readOnly)}</p>
        ) : (
          <ChatInput
            draftKey={channel}
            postAs={postAs}
            enabled={enabled}
            placeholder={placeholder ?? ""}
            onSend={(text) => {
              // Sending always takes you to the latest page, where your message lands.
              paging.go(null);
              actions.send(text, postAs);
            }}
          />
        )
      )}
    </div>
  );
}, sameThread);

/**
 * Which page of a channel the reader is on (#355). Page n holds `seq` n·50 to n·50+49. Null, the default, is the
 * latest: the newest page alone (nearly empty right after a seal, owner 2026-11-06), and it follows new messages. Any
 * other page is fixed: sealed pages never change, so new messages never move the reader. A page reached by going back
 * (a lower page) opens at its bottom, so you read on from where you were; one reached by going forward opens at its top.
 */
function usePaging(view: PlayerView, channel: ChannelId) {
  const pages = useChatPages();
  const total = view.chatCounts[channel] ?? 0;
  const last = total > 0 ? chatPageOf(total - 1) : 0;
  // The view carries the open page and the tail; without a page cache (no socket) nothing older can be shown.
  const first = pages ? 0 : Math.max(0, last - 1);
  const [picked, setPicked] = useState<number | null>(null);
  const [back, setBack] = useState(false);
  const page = picked !== null && picked < last ? picked : null;
  // The view carries the open page and the tail; anything older comes from the cache.
  const older = page !== null && page < last - 1;
  const fetched = older ? pages?.get(channel, page) : undefined;
  useEffect(() => {
    if (older && page !== null) pages?.request(channel, page);
  }, [older, page, channel, pages]);
  const shown = page ?? last;
  const messages = older ? (fetched ?? []) : view.chat.filter((m) => m.channel === channel && chatPageOf(m.seq) === shown);
  const go = (to: number | null) => {
    const next = to === null || to >= last ? null : Math.max(first, to);
    setBack((next ?? last) < shown);
    setPicked(next);
  };
  const latest = page === null;
  return { page: shown, latest, fromTop: !latest && !back, first, last, messages, loading: older && !fetched, error: older ? pages?.error : undefined, go };
}

type Paging = ReturnType<typeof usePaging>;

/**
 * What a feed says when an older chat page can't come (a replay's chat file missing or not loaded, #606), with a
 * Try again button after a failed load.
 */
export function PagesError({ error }: { error: ChatPagesError }) {
  const { t } = useTranslation();
  const retry = useChatPages()?.retry;
  if (error === "unavailable") return <>{t(($) => $.itrackie.pages.unavailable)}</>;
  return (
    <>
      {t(($) => $.itrackie.pages.failed)}{" "}
      {retry && (
        <button type="button" className="chat-pages-retry" onClick={retry}>
          {t(($) => $.itrackie.pages.retry)}
        </button>
      )}
    </>
  );
}

/**
 * Whether a message shows as unread (#513): past the channel's count and not read one at a time. Your own messages
 * never are. With no store nothing is.
 */
function useUnreadSeqs(channel: ChannelId, total: number, me: string): (m: Pick<ChatLine, "seq" | "from" | "system">) => boolean {
  const store = useChatReadStore();
  const read = useReadCount(channel, total);
  const local = useLocalReads(channel);
  return (m) => !!store && m.seq >= read && !local.includes(m.seq) && (m.system !== undefined || m.from !== me);
}

/**
 * Marking a channel's messages read (#513, replacing #400's "read everything up to it"). A message is read on its own by
 * a mouse rest, a tap or keyboard focus (`useFeedReading`). A message that arrives while the feed is on screen, on the
 * latest page, in a visible and focused window, is read (Discord's behaviour), so the open channel's badge doesn't grow
 * as people talk; only the arriving messages are, never older unread ones (owner, 2026-11-27). Your own messages are
 * read wherever you are (`useOwnMessagesRead` in ITrackie.tsx). "On screen" is read from the DOM: hidden tabs, threads, private channels
 * and phone panels are hidden with CSS (closed features unmount), so a feed with no layout boxes isn't being watched.
 */
function useReadMarking(
  channel: ChannelId,
  total: number,
  latest: boolean,
  readable: boolean,
  live: readonly ChatLine[],
  unheard: readonly SeqRange[] | undefined,
  unread: (m: Pick<ChatLine, "seq" | "from" | "system">) => boolean,
) {
  const store = useChatReadStore();
  const feed = useRef<HTMLOListElement>(null);
  // The count last rendered while readable: history that becomes readable (an iTrackie picked up) didn't arrive.
  const seen = useRef<{ channel: ChannelId; total: number } | null>(null);
  const latestUnheard = useRef(unheard);
  latestUnheard.current = unheard;
  useEffect(() => {
    const before = seen.current?.channel === channel ? seen.current.total : null;
    seen.current = readable ? { channel, total } : null;
    if (!store || !readable || before === null || total <= before) return;
    const el = feed.current;
    const watching = latest && !!el && el.getClientRects().length > 0 && document.visibilityState === "visible" && document.hasFocus();
    if (!watching) return;
    const arrived: number[] = [];
    for (let seq = before; seq < total; seq++) arrived.push(seq);
    store.markSeqs(channel, arrived, total, latestUnheard.current);
  }, [store, channel, total, latest, readable]);

  const reading = useFeedReading(
    "seq",
    (raw) => {
      const seq = Number(raw);
      if (Number.isSafeInteger(seq)) store?.markSeqs(channel, [seq], total, unheard);
    },
    (raw) => {
      const seq = Number(raw);
      if (!Number.isSafeInteger(seq)) return false;
      const m = live.find((x) => x.seq === seq);
      return unread(m ?? { seq, from: "", system: undefined });
    },
  );
  return { feed, ...reading };
}

/**
 * The unread bar (#400, #513; owner, 2026-11-09). Opening the channel (`active` turning true) finds the oldest unread
 * message; once it is read, tracking moves to the next oldest unread, or clears when none is left. With none tracked,
 * unread that arrives unmarked (the window wasn't focused) starts tracking it. The bar shows while that message is out
 * of sight: on an earlier page, or scrolled above the feed. With no read store nothing is tracked.
 */
function useUnreadBar(
  channel: ChannelId,
  total: number,
  active: boolean,
  live: readonly ChatLine[],
  me: string,
  paging: Paging,
  unheard: readonly SeqRange[] | undefined,
  feed: React.RefObject<HTMLOListElement | null>,
) {
  const store = useChatReadStore();
  const on = !!store && active;
  const [at, setAt] = useState<number | null>(null);
  const place = () => (store ? dividerAt(store.read(channel), total, live, me, unheard, store.local(channel)) : null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed when the channel opens.
  useEffect(() => {
    setAt(on ? place() : null);
  }, [on, channel]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new message can need one.
  useEffect(() => {
    if (on) setAt((prev) => prev ?? place());
  }, [on, total]);
  // Reading the oldest unread moves tracking on to the next oldest still unread; none left (or Mark all read) clears it.
  const read = useReadCount(channel, total);
  const local = useLocalReads(channel);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows reads only; arrivals are the effect above.
  useEffect(() => {
    if (on) setAt((prev) => (prev === null ? null : place()));
  }, [read, local]);

  const placement = dividerPlacement(at, total, paging.page, unheard);
  // Whether the oldest unread row is on screen. True until an observer says otherwise (jsdom has none).
  const [inView, setInView] = useState(true);
  const el = useRef<HTMLLIElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-query when the page or its loaded rows change.
  useEffect(() => {
    if (placement.targetSeq === null) {
      el.current = null;
      setInView(true);
      return;
    }
    const li = feed.current?.querySelector<HTMLLIElement>(`li[data-seq="${placement.targetSeq}"]`) ?? null;
    el.current = li;
    if (!li || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    // Root null still clips to the scroll area, and a CSS-hidden feed never intersects.
    const observer = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) setInView(last.isIntersecting);
    });
    observer.observe(li);
    return () => {
      observer.disconnect();
      el.current = null;
      setInView(true);
    };
  }, [feed, placement.targetSeq, paging.page, paging.loading, paging.messages.length]);

  // A jump to an earlier page scrolls once the page is shown (and fetched). This runs after `Scroller`'s own scroll to
  // the page's top: a child's effects run first.
  const pending = useRef<{ focus: boolean } | null>(null);
  useEffect(() => {
    if (!pending.current || paging.loading) return;
    const { focus } = pending.current;
    pending.current = null;
    if (el.current) reveal(el.current, focus);
  });

  return {
    count: placement.count,
    bar: placement.jumpPage !== null || (placement.targetSeq !== null && !inView),
    /** `focus`: from the keyboard, so focus follows to the oldest unread message (the bar is about to go). */
    jump: (focus: boolean) => {
      if (placement.jumpPage !== null) {
        pending.current = { focus };
        paging.go(placement.jumpPage);
      } else if (el.current) reveal(el.current, focus);
    },
  };
}

/**
 * Going to a message from outside (#618, chatJump.ts): turns to its page (the cache fetches a stored one), then, once
 * that page is shown, scrolls to the message and highlights it. Like the unread bar's jump, the scroll runs after
 * `Scroller`'s own (a child's effects run first). A message not found on its page (no longer readable) is given up on.
 */
function useJump(channel: ChannelId, readable: boolean, paging: Paging, feed: React.RefObject<HTMLOListElement | null>) {
  const { target, done } = useJumpTarget(channel);
  const started = useRef<number | null>(null);
  const waiting = useRef<{ id: number; seq: number; focus: boolean } | null>(null);
  useEffect(() => {
    if (!target || started.current === target.id) return;
    started.current = target.id;
    if (!readable) {
      done(target.id);
      return;
    }
    waiting.current = target;
    paging.go(chatPageOf(target.seq));
  });
  useEffect(() => {
    const w = waiting.current;
    if (!w || paging.loading || paging.page !== chatPageOf(w.seq)) return;
    waiting.current = null;
    done(w.id);
    const row = feed.current?.querySelector<HTMLElement>(`li[data-seq="${w.seq}"]`);
    if (row) revealJumped(row, w.focus);
  });
}

/**
 * Scrolls the feed so the oldest unread row is at its top, without scrolling anything outside the feed. With `focus`,
 * that row takes focus, which marks it read like any focus.
 */
function reveal(row: HTMLElement, focus: boolean) {
  const viewport = row.closest<HTMLElement>(".scroll-viewport");
  if (viewport) viewport.scrollTop += row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  if (focus) row.focus({ preventScroll: true });
}

/**
 * "12 new messages · Jump", above the feed while the oldest unread message is out of sight. Jump only (owner,
 * 2026-11-09). The whole bar is the button (owner, 2026-12-13); its name reads the count, then the jump label.
 */
function UnreadBar({ count, onJump }: { count: number; onJump: (focus: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="unread-bar" onClick={(e) => onJump(e.currentTarget.matches(":focus-visible"))}>
      <img className="unread-bar-icon" src={RECENT_ICON} width={16} height={16} alt="" aria-hidden="true" />
      <span className="unread-bar-text">{t(($) => $.itrackie.unread.bar, { count })}</span>{" "}
      <span className="unread-bar-jump" aria-hidden="true">
        {t(($) => $.itrackie.unread.jump)}
      </span>
      <span className="sr-only">{t(($) => $.itrackie.unread.jumpLabel)}</span>
    </button>
  );
}

/**
 * `« ‹ 1 … 6 7 8 … 12 › »` when the bar has room, `« ‹ 7 / 12 › »` when it doesn't: « the earliest page, » the latest.
 * Both forms render and a container query on the bar's own width (chat.css) shows one, so a narrow desktop iTrackie
 * gets the short form as a phone does. The arrows, pinned to the ends, and the numbers between them are text links,
 * the current page plain bold text (owner, 2026-11-29); the arrows are bold and larger, with a tap target wider than
 * the text (owner, 2026-12-03). Shown once a channel has more than one page. Page numbers start at 1 on screen.
 */
function PageBar({ paging }: { paging: Paging }) {
  const { t } = useTranslation();
  const { page, latest, first, last, go } = paging;
  if (last <= first) return null;
  return (
    <nav className="chat-pages" aria-label={t(($) => $.itrackie.pages.label)}>
      <button type="button" className="chat-page-step" disabled={page <= first} onClick={() => go(first)} aria-label={t(($) => $.itrackie.pages.earliest)}>
        «
      </button>
      <button type="button" className="chat-page-step" disabled={page <= first} onClick={() => go(page - 1)} aria-label={t(($) => $.itrackie.pages.previous)}>
        ‹
      </button>
      <span className="chat-page-numbers">
        {pageItems(first, last, page).map((p, i) =>
          p === "gap" ? (
            <span key={`gap${i}`} className="chat-page-gap" aria-hidden="true">
              …
            </span>
          ) : p === page ? (
            <span key={p} className="chat-page chat-page-current" aria-current="page">
              {p + 1}
            </span>
          ) : (
            <button
              type="button"
              key={p}
              className="chat-page"
              aria-label={t(($) => $.itrackie.pages.page, { page: p + 1 })}
              onClick={() => go(p === last ? null : p)}
            >
              {p + 1}
            </button>
          ),
        )}
      </span>
      <span className="chat-page-of">{t(($) => $.itrackie.pages.of, { page: page + 1, pages: last + 1 })}</span>
      <button type="button" className="chat-page-step" disabled={latest} onClick={() => go(page + 1)} aria-label={t(($) => $.itrackie.pages.next)}>
        ›
      </button>
      <button type="button" className="chat-page-step" disabled={latest} onClick={() => go(null)} aria-label={t(($) => $.itrackie.pages.latest)}>
        »
      </button>
    </nav>
  );
}

/** One message: a player's (crew sprite, name, markdown) or the game's (info icon, translated line). `children` go under the text. */
export function MessageEntry({
  character,
  mine,
  message: m,
  onToggle,
  menu,
  className,
  seq,
  pos,
  unread = false,
  children,
}: {
  /** The sender's character (`senderOf`); unused for the game's own messages. */
  character: CharacterId | undefined;
  /** Sent by the reader. */
  mine: boolean;
  message: ChatLine;
  onToggle?: ((line: number) => void) | undefined;
  /** Its ⋯ menu's items; in a replay the menu also jumps to the step that wrote it. */
  menu?: MessageMenuProps;
  className?: string;
  /** Set on a feed's rows: hovering, tapping or focusing the row marks it read (`useReadMarking`). */
  seq?: number | undefined;
  /** Alternative row key (`data-pos`) for interleaved feeds like RoomLog. */
  pos?: string | undefined;
  /** Shows the unread icon (#513). */
  unread?: boolean;
  children?: ReactNode;
}) {
  const reportActions = useReportActions();
  const { t } = useTranslation();
  const names = useNames();
  // A replay's badge and the menu's jump (#371); nothing live, where messages carry no id.
  const id = entryId(m);
  const { self, alive } = useMentions();
  const jump = id !== undefined ? { kind: "chat" as const, id, at: m.at } : undefined;
  const badge = id !== undefined && <MessageReplayBadge id={id} channel={m.channel} />;
  const replayTools = id !== undefined && (
    <span className="replay-tools">
      {badge}
      <MessageMenu jump={jump} />
    </span>
  );
  if (m.system) {
    if (isNeronMessage(m.system.key)) {
      return (
        <FeedEntry
          layout="speech"
          marker={<NeronAvatar />}
          name={<NeronName />}
          at={m.at}
          className={[className, "entry-neron-announcement"].filter(Boolean).join(" ")}
          seq={seq}
          pos={pos}
          unread={unread}
        >
          <LogText entry={m.system} />
          {replayTools}
        </FeedEntry>
      );
    }
    // A report shared into chat (a NERON project share, a merchant's deals): the full row, its title before the stamp.
    const share = shareOf(m);
    if (share) return <ShareEntry share={share} message={m} tools={replayTools} className={className} seq={seq} pos={pos} unread={unread} />;
    return (
      <FeedEntry marker={<InfoMarker />} at={m.at} className={className} seq={seq} pos={pos} unread={unread}>
        <LogText entry={m.system} />
        {replayTools}
      </FeedEntry>
    );
  }
  // A general announcement's entry (#393): only the rules set `announcement`, so no message can dress up as one.
  const announcement = m.announcement !== undefined;
  // `@everyone` (#639) highlights the row for the living, in the channels where it alerts (only the living post there).
  const mentioned = self !== "" && (mentionsUsername(m.text, self) || (!mine && alive && everyoneChannel(m.channel) && mentionsEveryone(m.text)));
  const entryClass = [className, announcement && "entry-announcement", mentioned && "entry-mention"].filter(Boolean).join(" ") || undefined;
  const onReport =
    !mine && !m.isBot && reportActions?.reportMessage
      ? () =>
          reportActions.reportMessage!({
            channel: m.channel,
            seq: m.seq,
            authorLabel: character ? names.character(character) : "",
            excerpt: m.text,
          })
      : undefined;
  return (
    <FeedEntry
      // A character speaking gets a speech bubble pointing at their sprite; an announcement's is in its own colours.
      layout="speech"
      marker={<CrewAvatar character={character} />}
      name={
        <>
          <strong className={mine ? "me" : undefined}>{names.character(character ?? "")}</strong>
          {m.isBot && <span className="tag">{t(($) => $.common.ai)}</span>}
        </>
      }
      at={m.at}
      tools={
        <>
          {badge}
          <MessageMenu {...menu} onReport={onReport} jump={jump} />
        </>
      }
      className={entryClass}
      seq={seq}
      pos={pos}
      unread={unread}
    >
      <Markdown text={m.text} onToggle={onToggle} />
      {children}
    </FeedEntry>
  );
}

/** A message's sender as a character: senders are named by their character; account names never reach the client. */
export function senderOf(view: PlayerView, m: ChatLine): CharacterId | undefined {
  return m.from === view.you.id ? view.you.character : view.players.find((p) => p.id === m.from)?.character;
}

/**
 * Radio Piracy's "post as" switch above the input (`view.radioHack`): yourself or your target where you can both post;
 * only the target in their private channels you read through the hack. A spoof never reaches the target.
 */
function PostAs({ view, target, own, asTarget, onChange }: { view: PlayerView; target: PlayerId; own: boolean; asTarget: boolean; onChange: (asTarget: boolean) => void }) {
  const { t } = useTranslation();
  const names = useNames();
  const character = view.players.find((p) => p.id === target)?.character;
  const name = character ? names.characterGiven(character) : "?";
  if (!own) return <p className="sub chat-post-as">{t(($) => $.itrackie.postAs.only, { name })}</p>;
  return (
    <div className="chat-post-as" role="group" aria-label={t(($) => $.itrackie.postAs.label)}>
      <span className="sub">{t(($) => $.itrackie.postAs.label)}</span>
      <button type="button" className="pick-tile" aria-pressed={!asTarget} onClick={() => onChange(false)}>
        {t(($) => $.itrackie.postAs.me)}
      </button>
      <button type="button" className="pick-tile" aria-pressed={asTarget} onClick={() => onChange(true)}>
        {name}
      </button>
    </div>
  );
}

/** What a thread and its rows do on input. Stable for the life of the `Thread`, so it and its rows can skip re-rendering. */
interface RowActions {
  send: (text: string, as?: PlayerId) => void;
  toggle: (m: ChatLine, line: number) => void;
  start: (m: ChatLine) => void;
  open: (id: ThreadId) => void;
}

/**
 * Callbacks that never change identity but always call the latest handlers (the parents pass new closures on every
 * render).
 */
function useHandlers(
  onSend: ((text: string, as?: PlayerId) => void) | undefined,
  onToggle: (channel: ChannelId, seq: number, line: number) => void,
  threadLinks: ThreadLinks | undefined,
): RowActions {
  const latest = useRef({ onSend, onToggle, threadLinks });
  useLayoutEffect(() => {
    latest.current = { onSend, onToggle, threadLinks };
  });
  const [actions] = useState<RowActions>(() => ({
    send: (text, as) => latest.current.onSend?.(text, as),
    toggle: (m, line) => latest.current.onToggle(m.channel, m.seq, line),
    start: (m) => latest.current.threadLinks?.start(m),
    open: (id) => latest.current.threadLinks?.open(id),
  }));
  return actions;
}

interface ChatRowProps {
  message: ChatLine;
  character: CharacterId | undefined;
  mine: boolean;
  unread: boolean;
  canToggle: boolean;
  canStartThread: boolean;
  threadId: ThreadId | undefined;
  threadName: string | undefined;
  threadCount: number | undefined;
  actions: RowActions;
}

/**
 * One message in a `Thread`, memoized. Every keepMounted chat tab renders its whole page on each new view, and the
 * view arrives as fresh JSON, so messages are compared by content: a move re-renders only rows that changed.
 */
const ChatRow = memo(
  function ChatRow({ message: m, character, mine, unread, canToggle, canStartThread, threadId, threadName, threadCount, actions }: ChatRowProps) {
    const { t } = useTranslation();
    return (
      <MessageEntry
        character={character}
        mine={mine}
        message={m}
        seq={m.seq}
        unread={unread}
        onToggle={canToggle ? (line) => actions.toggle(m, line) : undefined}
        menu={{ onStartThread: canStartThread ? () => actions.start(m) : undefined }}
      >
        {threadId !== undefined && (
          <button type="button" className="thread-link" onClick={() => actions.open(threadId)}>
            <img className="tab-icon" src={TAB_ICONS.threads} alt="" />
            <span className="thread-name">{threadName !== undefined && <InlineMarkdown text={threadName} />}</span>
            <span className="thread-count">{t(($) => $.itrackie.threads.messages, { count: threadCount ?? 0 })}</span>
          </button>
        )}
      </MessageEntry>
    );
  },
  (a, b) => (Object.keys(a) as (keyof ChatRowProps)[]).every((k) => (k === "message" ? jsonEqual(a.message, b.message) : a[k] === b[k])),
);

/** Messages per thread, for the "3 messages" counts: every message ever posted, older pages included. */
export function messageCounts(view: PlayerView): Map<ChannelId, number> {
  return new Map(Object.entries(view.chatCounts) as [ChannelId, number][]);
}
