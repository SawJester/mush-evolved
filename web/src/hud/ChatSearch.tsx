// The iTrackie's Search tab (#618, epic #596): a query and an optional author (#619) sent on Enter, and the server's newest 50 hits across every
// channel the seat reads, each under the place and cycle it was posted. Picking one goes to the message (the iTrackie
// opens its channel; chatJump.ts). Mounted while hidden, like every tab, so the rows are memoized.

import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { ANNOUNCEMENTS_CHANNEL, CHAT_SEARCH_MAX, CHAT_SEARCH_MIN, characterName, chatSearchFilter, dayOf, GRAVEYARD_CHANNEL, isRoomChannel, jsonEqual, MUSH_CHANNEL, roomFromChannel, type CharacterId, type ChatLine, type PlayerView } from "@mush2/shared";
import { announce } from "../announce.ts";
import { useChatSearch } from "../chatSearchClient.tsx";
import { InlineMarkdown } from "./Markdown.tsx";
import { spokenText } from "../emotes/spoken.ts";
import { useNames } from "../i18n/names.ts";
import { featureOf } from "./chatTabs.ts";
import { channelLabel } from "./channelLabel.ts";
import { Scroller } from "./Scroller.tsx";
import { MessageEntry } from "./Thread.tsx";
import { sameRoster } from "./viewCompare.ts";

type SearchViewProps = Pick<PlayerView, "threads" | "privateChannels" | "players" | "readChannels"> & {
  /** Nothing when the view has no self (an observer): no placeholder author, and no hit is yours. */
  youId?: string | undefined;
  youCharacter?: CharacterId | undefined;
  cyclesPerDay: number;
  /** Nothing is read out (in replays, stepping through frames isn't news). */
  quiet: boolean;
  /** Go to a hit. Must be stable. `focus`: picked from the keyboard. */
  onOpen: (hit: ChatLine, focus: boolean) => void;
};

export const ChatSearchPanel = memo(function ChatSearchPanel({ threads, privateChannels, players, readChannels, youId, youCharacter, cyclesPerDay, quiet, onOpen }: SearchViewProps) {
  const { t } = useTranslation();
  const names = useNames();
  const search = useChatSearch();
  const [text, setText] = useState("");
  // The author's body id, or "" for anyone.
  const [author, setAuthor] = useState("");
  const [tooShort, setTooShort] = useState(false);
  const state = search?.state ?? null;
  const hits = state?.hits ?? null;
  const errorText = state?.error === "unavailable" ? t(($) => $.itrackie.search.unavailable) : state?.error === "failed" ? t(($) => $.itrackie.search.failed) : null;
  const count = !hits ? null : hits.length === 0 ? t(($) => $.itrackie.search.none) : state?.more ? t(($) => $.itrackie.search.countMore, { shown: hits.length }) : t(($) => $.itrackie.search.count, { count: hits.length });

  // The count is read out once per answer (the announcer's live region; nothing in quiet mode).
  const spoken = useRef(0);
  useEffect(() => {
    if (!state || state.answer === spoken.current || state.hits === null) return;
    spoken.current = state.answer;
    if (!quiet && count) announce(count);
  }, [state, count, quiet]);

  const place = (m: ChatLine): string => {
    const c = m.channel;
    if (isRoomChannel(c)) return names.room(roomFromChannel(c));
    if (c === ANNOUNCEMENTS_CHANNEL) return t(($) => $.itrackie.tabs.announcements);
    if (c === "global") return t(($) => $.itrackie.tabs.global);
    if (c === MUSH_CHANNEL) return t(($) => $.itrackie.tabs.mush);
    if (c === GRAVEYARD_CHANNEL) return t(($) => $.itrackie.tabs.graveyard);
    if (c.startsWith("pc-")) {
      const channel = privateChannels.find((p) => p.id === c);
      return channel ? channelLabel(t, channel, (id) => (id === youId ? youCharacter : players.find((p) => p.id === id)?.character)) : t(($) => $.channels.tab);
    }
    const thread = threads.find((th) => th.id === c);
    if (thread) return thread.name;
    const feature = featureOf(c);
    return feature ? t(($) => $.itrackie.features[feature]) : t(($) => $.itrackie.tabs.threads);
  };
  const characterOf = (from: string | null) => (from === youId ? youCharacter : players.find((p) => p.id === from)?.character);
  // Every character in the crew, dead ones and yours included, by name.
  const authors = useMemo(
    () => [...(youId !== undefined && youCharacter !== undefined ? [{ id: youId, character: youCharacter }] : []), ...players].map((p) => ({ id: p.id, name: characterName(p.character) })).sort((a, b) => a.name.localeCompare(b.name)),
    [youId, youCharacter, players],
  );

  return (
    <div className="thread chat-search">
      <form
        className="chat-search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const filter = chatSearchFilter(text, author === "" ? undefined : author);
          setTooShort(filter === null);
          if (filter !== null) search?.search(filter);
        }}
      >
        <label className="chat-search-author">
          <span className="sub">{t(($) => $.itrackie.search.author)}</span>
          <select
            value={author}
            onChange={(e) => {
              setAuthor(e.target.value);
              setTooShort(false);
            }}
          >
            <option value="">{t(($) => $.itrackie.search.anyone)}</option>
            {authors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          className="chat-search-input"
          aria-label={t(($) => $.itrackie.search.label)}
          placeholder={t(($) => $.itrackie.search.placeholder)}
          maxLength={CHAT_SEARCH_MAX}
          enterKeyHint="search"
          value={text}
          aria-invalid={tooShort || undefined}
          aria-describedby={tooShort ? "chat-search-short" : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setTooShort(false);
          }}
        />
        <button type="submit">{t(($) => $.itrackie.search.go)}</button>
      </form>
      {tooShort && (
        <p id="chat-search-short" className="sub chat-search-status">
          {t(($) => $.itrackie.search.tooShort, { min: CHAT_SEARCH_MIN })}
        </p>
      )}
      {state && !tooShort && (
        <p className={errorText ? "sub chat-search-status chat-pages-error" : "sub chat-search-status"}>
          {errorText ?? count ?? t(($) => $.itrackie.search.searching)}
        </p>
      )}
      <Scroller items={hits?.length ?? 0} scrollKey={state?.answer ?? 0} top>
        <ol className="feed chat-search-hits" aria-label={t(($) => $.itrackie.search.results)}>
          {hits?.map((m) => (
            <SearchHit
              key={`${m.channel}:${m.seq}`}
              message={m}
              place={place(m)}
              when={t(($) => $.itrackie.cycleDivider, dayOfCycle(m.cycle, cyclesPerDay))}
              character={characterOf(m.from)}
              mine={youId !== undefined && m.from === youId}
              onOpen={readChannels.includes(m.channel) ? onOpen : undefined}
            />
          ))}
        </ol>
      </Scroller>
    </div>
  );
}, (a, b) =>
  a.threads === b.threads &&
  a.privateChannels === b.privateChannels &&
  sameRoster(a.players, b.players) &&
  a.readChannels === b.readChannels &&
  a.youId === b.youId &&
  a.youCharacter === b.youCharacter &&
  a.cyclesPerDay === b.cyclesPerDay &&
  a.quiet === b.quiet &&
  a.onOpen === b.onOpen);

function dayOfCycle(cycle: number, cyclesPerDay: number): { day: number; cycle: number } {
  const { day, cycleOfDay } = dayOf({ cycle, config: { cyclesPerDay } });
  return { day, cycle: cycleOfDay };
}

interface SearchHitProps {
  message: ChatLine;
  place: string;
  when: string;
  character: CharacterId | undefined;
  mine: boolean;
  /**
   * Go to the hit; missing when this view can't show its channel (all-seeing: another room's chat, a private channel
   * deleted since; #606). Such a hit is drawn without a link. Opening those waits on the room view (#652).
   */
  onOpen: ((hit: ChatLine, focus: boolean) => void) | undefined;
}

/**
 * One hit: a row naming where and when it was posted, which goes to the message, then the message as chat draws it.
 * Clicking the message goes there too; the row is the keyboard's way.
 */
/** The click was on a link inside the message (a NERON announcement's wiki page), which opens by itself. */
const onLink = (e: MouseEvent) => e.target instanceof Element && e.target.closest("a") !== null;

const SearchHit = memo(
  function SearchHit({ message: m, place, when, character, mine, onOpen }: SearchHitProps) {
    const { t } = useTranslation();
    const where = (
      <>
        <span className="chat-search-where">
          <InlineMarkdown text={place} />
        </span>
        <span className="sub">{when}</span>
      </>
    );
    const body = (
      <ul className="feed chat-search-body">
        <MessageEntry character={character} mine={mine} message={m} />
      </ul>
    );
    if (!onOpen) {
      return (
        <li className="chat-search-hit" data-static="">
          <div className="list-row chat-search-place">{where}</div>
          {body}
        </li>
      );
    }
    return (
      // biome-ignore lint/a11y/useKeyWithClickEvents: a mouse shortcut; the row's button is the keyboard's way.
      <li className="chat-search-hit" onClick={(e) => !onLink(e) && onOpen(m, e.detail === 0)}>
        <button type="button" className="list-row chat-search-place" aria-label={t(($) => $.itrackie.search.goTo, { place: spokenText(place, t), when })}>
          {where}
        </button>
        {body}
      </li>
    );
  },
  (a, b) => a.place === b.place && a.when === b.when && a.character === b.character && a.mine === b.mine && a.onOpen === b.onOpen && jsonEqual(a.message, b.message),
);
