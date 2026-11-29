// The iTrackie's Room tab: the log of the room you stand in, with per-room unread state (#513). Lines from others
// stay unread until hovered, tapped, focused, or cleared by Mark all read; your own actions are auto-read. A "New
// messages" divider sits before the oldest unread line while the tab is open.

import { Fragment, memo, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { jsonEqual, logLineKey, type LogLine, type PlayerView } from "@mush2/shared";
import { LogText } from "../emotes/LogText.tsx";
import { isLineUnread, shownIn, unreadKeys, useLogRead, useLogReadStore } from "../logRead.ts";
import { CycleDivider } from "./CycleDivider.tsx";
import { FeedEntry, InfoMarker, NeronAvatar, NeronName, WarningMarker, isNeronMessage } from "./FeedEntry.tsx";
import { Scroller } from "./Scroller.tsx";
import { MarkAllContext } from "./unreadDivider.ts";
import { useFeedReading } from "./useFeedReading.ts";
import { DefacedBadge, VisibilityBadge } from "./VisibilityBadge.tsx";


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

export function RoomLog({
  view,
  active,
  onRead,
}: {
  view: Pick<PlayerView, "log" | "you" | "expeditions" | "config">;
  /** The Room tab is the one on screen: opening it places the divider. */
  active: boolean;
  /** Opens an expedition report. Must be stable (a state setter). */
  onRead: (report: string) => void;
}) {
  const { t } = useTranslation();
  const here = view.you.room;
  const state = useLogRead();
  // The server sends this room's public history plus our private entries from anywhere; the Room tab shows what
  // belongs to the room we're standing in.
  const rows = view.log.flatMap((entry) => (shownIn(entry, here) ? [{ entry, pos: logLineKey(entry) }] : []));
  const unread = (entry: LogLine) => state.body === view.you.id && isLineUnread(state, entry);
  const divider = useDivider(active, unreadKeys(view, state)[0] ?? null);
  const marking = useHoverTapFocus(rows);
  return (
    <Scroller items={rows.length}>
      {/* aria-live is off here: new entries are spoken by the announcer (announce.ts), so a hidden tab still announces and bursts are batched. */}
      <div role="log" aria-live="off" aria-label={t("itrackie.tabs.room")}>
        {rows.length === 0 ? (
          <p className="sub">{t("itrackie.roomEmpty")}</p>
        ) : (
          // The feed is one tab stop; arrow keys move between lines (feedKeys.ts), as in chat.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard-navigable feed, as chat's (Thread.tsx).
          <ol className="feed" tabIndex={0} {...marking}>
            {rows.map(({ entry: e, pos }, i) => (
              <Fragment key={pos}>
                {rows[i - 1]?.entry.cycle !== e.cycle && <CycleDivider cycle={e.cycle} cyclesPerDay={view.config.cyclesPerDay} />}
                {pos === divider && <li className="unread-divider">{t("itrackie.unread.divider")}</li>}
                <LogRow entry={e} pos={pos} unread={unread(e)} canRead={e.key === "expeditionReturned" && view.expeditions.some((r) => r.id === e.params?.report)} onRead={onRead} />
              </Fragment>
            ))}
          </ol>
        )}
      </div>
    </Scroller>
  );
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

/** Marking one line read (#513): see `useFeedReading`. */
function useHoverTapFocus(rows: readonly { entry: LogLine; pos: string }[]) {
  const store = useLogReadStore();
  const isRowUnread = (pos: string) => {
    const state = store?.state();
    const row = rows.find((r) => r.pos === pos);
    return !!state && !!row && isLineUnread(state, row.entry);
  };
  return useFeedReading(
    "pos",
    (pos) => {
      if (isRowUnread(pos)) store?.markRead(pos);
    },
    isRowUnread,
  );
}
