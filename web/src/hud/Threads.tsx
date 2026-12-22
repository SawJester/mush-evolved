import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CHAT_LENGTH, MAX_THREAD_NAME_LENGTH, chatPageOf, dayOf, clipName, nameRawCap, type ChannelId, type ChatLine, type FeatureChannel, type PlayerView, type SharedPlanetId, type ThreadId, planetPicture } from "@mush2/shared";
import { IconButton } from "./IconButton.tsx";
import { MessageEntry, Thread, messageCounts, PagesError, senderOf } from "./Thread.tsx";
import { Scroller } from "./Scroller.tsx";
import { PLANET_IMAGES, TAB_ICONS, bustIcon } from "../art/assets.ts";
import { useNames } from "../i18n/names.ts";
import { useChatPages } from "../chatPages.tsx";
import { UnreadChip } from "./UnreadChip.tsx";
import { ThreadRow } from "./ThreadRow.tsx";
import { featureActivity, lastActivity, threadsTabRows, type Activity } from "./chatTabs.ts";
import { FeatureRow } from "./FeatureRow.tsx";
import { ComposerGrip, insertEmote } from "./ChatInput.tsx";
import { MentionPopup, useMentionAutocomplete } from "./MentionAutocomplete.tsx";
import { EmotePicker } from "../emotes/EmotePicker.tsx";
import { InlineMarkdown } from "./Markdown.tsx";
import { useSubmitState, type SubmitFailure, type Submitted } from "../reliableSubmit.ts";
import { SubmitError } from "./SubmitError.tsx";

/** A thread name suggested from a message: its first line, without markdown marks, cut to the limit (an emote counts as one). */
export function threadNameFrom(text: string): string {
  return clipName((text.split("\n")[0] ?? "").replace(/[*_`#>~[\]]/g, "").replace(/\s+/g, " ").trim(), MAX_THREAD_NAME_LENGTH);
}

/**
 * The Threads tab, like Discord threads under a channel: the new-thread form when it is open (the + left of the
 * iTrackie's Threads title opens it, `NewThreadButton`), then one list of global chat's threads, the features (Botany, Research, ...)
 * and each planet still applicable (#675), which are threads like any other, interleaved most recently active first; or
 * one open thread with its starter message on top. Every thread stays mounted, hidden with CSS, so each keeps its own
 * draft; the open feature or planet is mounted beside this by the iTrackie (`FeatureView`, `PlanetThread`).
 * Without an iTrackie none of it is readable, features included, and the tab says so.
 */
export function Threads({
  view,
  active = true,
  open,
  featureOpen,
  onOpen,
  onOpenFeature,
  onOpenPlanet,
  featureUnread,
  featureMention,
  composing,
  name,
  onName,
  message,
  onMessage,
  starter,
  onCancel,
  onCreate,
  onChat,
  onToggle,
}: {
  view: PlayerView;
  /** The Threads tab is on screen: the open thread tracks the oldest unread for the unread bar (#400). */
  active?: boolean;
  open: ThreadId | null;
  /** A feature or planet is open: the list hides, like it does for an open thread. */
  featureOpen: boolean;
  onOpen: (id: ThreadId | null) => void;
  onOpenFeature: (feature: FeatureChannel) => void;
  onOpenPlanet: (id: SharedPlanetId) => void;
  /** Unread per feature, its shared entries included (#400). */
  featureUnread: Partial<Record<FeatureChannel, number>>;
  /** Whether each feature (or any of its shared entries) holds an unread mention (#637). */
  featureMention?: Partial<Record<FeatureChannel, boolean>>;
  /** The new-thread form is open. */
  composing: boolean;
  name: string;
  onName: (name: string) => void;
  /** The new thread's first message, posted with it in one request (#589). Optional. */
  message: string;
  onMessage: (text: string) => void;
  /** The global message the new thread will start from, if any. */
  starter: number | null;
  /** Closes the form and clears it: on Cancel, and once the server has made the thread. */
  onCancel: () => void;
  onCreate: (name: string, from: number | undefined, message: string) => Submitted;
  onChat: (channel: ChannelId, text: string, as?: string) => void;
  onToggle: (channel: ChannelId, seq: number, line: number) => void;
}) {
  const { t } = useTranslation();
  const names = useNames();
  // A thread's row shows its author's bust (#516); the thread icon only if the author isn't in the view.
  const authorOf = (id: string) => (id === view.you.id ? view.you.character : view.players.find((p) => p.id === id)?.character);
  const readable = view.readChannels.includes("global");
  const canStart = view.chatChannels.includes("global");
  const counts = messageCounts(view);
  // By `seq`: in the view, or on an older page fetched for it (#355). Global messages are never deleted, so a starter
  // not found here is one whose page hasn't arrived yet.
  const pages = useChatPages();
  const globalMessage = (seq: number | null | undefined) =>
    seq == null ? undefined : (view.chat.find((m) => m.channel === "global" && m.seq === seq) ?? pages?.get("global", chatPageOf(seq))?.find((m) => m.seq === seq));
  const starterMessage = globalMessage(starter);
  // The open thread's starter (and the one a new thread will start from) can sit two or more pages back: fetch its page.
  const openFrom = view.threads.find((th) => th.id === open)?.from;
  const missing = [openFrom, starter].filter((seq): seq is number => seq != null && !globalMessage(seq));
  const missingPages = [...new Set(missing.map(chatPageOf))].join(",");
  useEffect(() => {
    if (!readable || !missingPages) return;
    for (const page of missingPages.split(",").map(Number)) if (!pages?.failed?.("global", page)) pages?.request("global", page);
  }, [missingPages, readable, pages]);
  // When each thread and feature was last posted in: its newest message in the view (the view holds each channel's latest page).
  const last = lastActivity(view.chat);
  // Threads, features and planets together, most recently active first.
  const rows = threadsTabRows(view.threads, last, view.sharedPlanets);
  const byFeature = featureActivity(last);
  const when = (activity: Activity | undefined) => {
    if (activity === undefined) return undefined;
    const { day, cycleOfDay } = dayOf({ cycle: activity.cycle, config: view.config });
    return t(($) => $.itrackie.cycleDivider, { day, cycle: cycleOfDay });
  };

  // The form stays open with what was typed until the server acks the thread (#589), with its first message if the
  // form had one: both are one request. Then it closes, and the thread opens once the view has it: the first of ours
  // that wasn't there when we sent the request (the ack comes just before that view).
  const creating = useSubmitState();
  const [awaiting, setAwaiting] = useState<ReadonlySet<ThreadId> | null>(null);
  useEffect(() => {
    if (!awaiting) return;
    const made = view.threads.find((th) => th.createdBy === view.you.id && !awaiting.has(th.id));
    if (!made) return;
    setAwaiting(null);
    onOpen(made.id);
  }, [awaiting, view.threads, view.you.id, onOpen]);

  if (!readable) return <p className="sub">{t(($) => $.itrackie.threads.needITrackie)}</p>;
  return (
    <>
      <div className="threads-list" hidden={open !== null || featureOpen}>
        {canStart && composing && (
          <NewThreadForm
            view={view}
            starter={starterMessage}
            name={name}
            onName={onName}
            message={message}
            onMessage={onMessage}
            onCancel={() => {
              creating.clear();
              onCancel();
            }}
            pending={creating.pending}
            failure={creating.failure}
            onSubmit={() => {
              const before = new Set(view.threads.map((th) => th.id));
              creating.run(onCreate(name, starterMessage?.seq, message), () => {
                setAwaiting(before);
                onCancel();
              });
            }}
          />
        )}
        <Scroller items={rows.length} top>
          <ul className="thread-rows" aria-label={t(($) => $.itrackie.threads.list)}>
            {rows.map((row) => {
              if (row.kind === "feature") {
                const f = row.feature;
                return <FeatureRow key={f} feature={f} count={view.chatCounts[f] ?? 0} unread={featureUnread[f] ?? 0} mention={!!featureMention?.[f]} when={when(byFeature.get(f))} onOpen={onOpenFeature} />;
              }
              if (row.kind === "planet") {
                const p = row.planet;
                return (
                  <ThreadRow
                    key={p.id}
                    icon={PLANET_IMAGES[planetPicture(p)]!}
                    smooth
                    stacked
                    when={when(last.get(p.id))}
                    name={p.name}
                    detail={t(($) => $.itrackie.threads.messages, { count: counts.get(p.id) ?? 0 })}
                    unread={<UnreadChip channel={p.id} total={view.chatCounts[p.id] ?? 0} unheard={view.chatUnheard?.[p.id]} mentions={view.you.mentions[p.id]} />}
                    onOpen={() => onOpenPlanet(p.id)}
                  />
                );
              }
              const th = row.thread;
              const author = authorOf(th.createdBy);
              return (
                <ThreadRow
                  key={th.id}
                  icon={author ? bustIcon(author) : TAB_ICONS.threads}
                  iconAlt={author ? names.character(author) : ""}
                  bust={!!author}
                  stacked
                  when={when(last.get(th.id))}
                  name={<InlineMarkdown text={th.name} />}
                  detail={t(($) => $.itrackie.threads.messages, { count: counts.get(th.id) ?? 0 })}
                  unread={<UnreadChip channel={th.id} total={view.chatCounts[th.id] ?? 0} unheard={view.chatUnheard?.[th.id]} mentions={view.you.mentions[th.id]} />}
                  onOpen={() => onOpen(th.id)}
                />
              );
            })}
          </ul>
        </Scroller>
      </div>
      {view.threads.map((th) => {
        const from = globalMessage(th.from);
        return (
          <div key={th.id} className="feature" hidden={th.id !== open}>
            <Thread
              view={view}
              channel={th.id}
              placeholder={t(($) => $.itrackie.threads.messagePlaceholder, { name: th.name })}
              onSend={(text, as) => onChat(th.id, text, as)}
              onToggle={onToggle}
              active={active && th.id === open}
              headKey={from ?? pages?.error ?? "loading"}
              head={
                th.from === undefined || !(from || pages) ? undefined : from ? (
                  <MessageEntry character={senderOf(view, from)} mine={from.from === view.you.id} message={from} className="thread-head" />
                ) : pages?.error ? (
                  <li className="sub thread-head chat-pages-error"><PagesError error={pages.error} /></li>
                ) : (
                  // Global messages are never deleted: a starter not here is on a page still on its way.
                  <li className="sub thread-head">{t(($) => $.itrackie.pages.loading)}</li>
                )
              }
            />
          </div>
        );
      })}
    </>
  );
}

/** The + left of the Threads title, list only: opens the new-thread form, or closes it when open. */
export function NewThreadButton({ view, composing, onComposing, onCancel }: { view: PlayerView; composing: boolean; onComposing: (open: boolean) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  if (!view.readChannels.includes("global") || !view.chatChannels.includes("global")) return null;
  return <IconButton src={TAB_ICONS.newChannel} label={composing ? t(($) => $.itrackie.threads.cancel) : t(($) => $.itrackie.threads.start)} onClick={() => (composing ? onCancel() : onComposing(true))} className="icon-regular" />;
}

/**
 * The form the + left of the Threads title opens: the global message the thread starts from (if any), its name, and
 * an optional first message in a box like a chat composer's, whose grip is below it and drags down, since the form sits
 * at the top of the list. Enter creates the thread, as it sends a chat message; Shift+Enter adds a line.
 */
function NewThreadForm({
  view,
  starter,
  name,
  onName,
  message,
  onMessage,
  onCancel,
  onSubmit,
  pending,
  failure,
}: {
  view: PlayerView;
  starter: ChatLine | undefined;
  name: string;
  onName: (name: string) => void;
  message: string;
  onMessage: (text: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  /** Sent, waiting for the server: the fields stay, Create waits. */
  pending: boolean;
  failure: SubmitFailure | null;
}) {
  const { t } = useTranslation();
  const [height, setHeight] = useState<number>();
  const nameRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  // Opened from the +, or from "start a thread" under a global message: the name is next.
  useEffect(() => nameRef.current?.focus(), []);
  const submit = () => {
    if (name.trim() && !pending) onSubmit();
  };
  const mention = useMentionAutocomplete({
    textareaRef: messageRef,
    text: message,
    setText: onMessage,
    enabled: !pending,
    allowEveryone: true,
  });
  return (
    <form
      className="thread-create"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {starter && (
        <div className="thread-starter">
          <p className="sub">{t(($) => $.itrackie.threads.startingFrom)}</p>
          <ol className="feed">
            <MessageEntry character={senderOf(view, starter)} mine={starter.from === view.you.id} message={starter} />
          </ol>
        </div>
      )}
      <input
        ref={nameRef}
        value={name}
        onChange={(e) => onName(clipName(e.target.value, MAX_THREAD_NAME_LENGTH))}
        maxLength={nameRawCap(MAX_THREAD_NAME_LENGTH)}
        placeholder={t(($) => $.itrackie.threads.namePlaceholder)}
        aria-label={t(($) => $.itrackie.threads.nameLabel)}
      />
      <div className="thread-create-message">
        <textarea
          ref={messageRef}
          value={message}
          onChange={(e) => {
            onMessage(e.target.value);
            mention.syncCaret(e.currentTarget);
          }}
          onSelect={(e) => mention.syncCaret(e.currentTarget)}
          onClick={(e) => mention.syncCaret(e.currentTarget)}
          onBlur={mention.onBlur}
          onKeyDown={(e) => {
            if (mention.onKeyDown(e)) return;
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          style={height === undefined ? undefined : { height }}
          maxLength={MAX_CHAT_LENGTH}
          placeholder={t(($) => $.itrackie.threads.firstPlaceholder)}
          aria-label={t(($) => $.itrackie.threads.firstLabel)}
          {...mention.ariaProps}
        />
        <MentionPopup mention={mention} anchorRef={messageRef} side="bottom" />
        <ComposerGrip box={messageRef} height={height} onHeight={setHeight} grow="down" />
      </div>
      <SubmitError failure={failure} />
      <div className="thread-create-actions">
        <EmotePicker onPick={(token) => insertEmote(messageRef, message, token, onMessage)} returnFocus={messageRef} triggerClassName="chat-emote-trigger" />
        <button type="button" onClick={onCancel}>
          {t(($) => $.itrackie.threads.cancel)}
        </button>
        <button type="submit" disabled={!name.trim() || pending}>
          {t(($) => $.itrackie.threads.create)}
        </button>
      </div>
    </form>
  );
}
