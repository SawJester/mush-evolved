// The chat export's transcript (#701): a plain, printable page over the game, opened from a channel's ⋯ menu. It
// shows a line while the server gathers the channel, the refusal if there is one, then every message the seat can
// read there, oldest first, and opens the browser's print dialog, which saves it as PDF. The print stylesheet
// (chatExport.css) hides the rest of the app; the browser paginates, never splitting a message.

import { Fragment, memo, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { dayOf, isNeronMessage, type CharacterId, type ChatLine, type LogLine, type PlayerView } from "@mush2/shared";
import { EXPORT_OFFLINE, useChatExport, type ChatExportState } from "../chatExportClient.tsx";
import { refusalText } from "../reliableSubmit.ts";
import { LogText } from "../emotes/LogText.tsx";
import { senderName } from "./chatSender.ts";
import { useNames } from "../i18n/names.ts";
import { DIALOG_LAYER, useDialogBack } from "./backButton.ts";
import { InlineMarkdown, Markdown } from "./Markdown.tsx";
import { shareOf, ShareBody, ShareTitle } from "./chatShares.tsx";
import { NeronName } from "./FeedEntry.tsx";
import { logRowPos } from "./replayHud.tsx";
import { plainTitle } from "./chatExportTitle.ts";
import "./chatExport.css";

/** Mounted once (in the iTrackie); renders nothing until an export is asked for. */
export function ChatExportView({ view }: { view: Pick<PlayerView, "you" | "players" | "config"> }) {
  const chatExport = useChatExport();
  const state = chatExport?.state ?? null;
  if (!chatExport || !state) return null;
  return createPortal(
    <ExportPage
      state={state}
      view={view}
      onClose={chatExport.close}
      onRetry={() => {
        if (state.status !== "ready" && state.logOptions) chatExport.request(state.channel, state.name, state.logOptions);
        else chatExport.request(state.channel, state.name);
      }}
    />,
    document.body,
  );
}

function ExportPage({ state, view, onClose, onRetry }: { state: ChatExportState; view: Pick<PlayerView, "you" | "players" | "config">; onClose: () => void; onRetry: () => void }) {
  const { t, i18n } = useTranslation();
  const page = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useDialogBack(onClose, DIALOG_LAYER.page);
  // Who wrote each message, by seat: senders are named by their character.
  const you = view.you;
  const players = view.players;
  const characters = useMemo(() => new Map<string, CharacterId>([[you.id, you.character], ...players.map((p) => [p.id, p.character] as const)]), [you.id, you.character, players]);

  // Escape closes it, as other overlays; focus starts on Close so the keyboard is inside it.
  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  // Once the transcript is drawn and its images (emotes, sprites) have loaded, open the print dialog once.
  const ready = state.status === "ready" ? state : null;
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const images = [...(page.current?.querySelectorAll("img") ?? [])];
    void Promise.all(images.map((img) => img.decode?.().catch(() => {}))).then(() => {
      if (!cancelled) window.print();
    });
    return () => {
      cancelled = true;
    };
  }, [ready]);

  // The browser names the saved PDF after the document title, so while the transcript is shown the title is the
  // channel's name and how many entries the export holds; the game's title comes back on close.
  const rowCount = ready ? ready.messages.length + (ready.log?.length ?? 0) : 0;
  const fileTitle = ready ? t(($) => $.itrackie.export.fileName, { name: plainTitle(state.name), count: rowCount }) : null;
  useEffect(() => {
    if (fileTitle === null) return;
    const previous = document.title;
    document.title = fileTitle;
    return () => {
      document.title = previous;
    };
  }, [fileTitle]);

  const date = ready ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "long", timeStyle: "short" }).format(ready.at) : "";
  return (
    <div ref={page} className="chat-export" role="dialog" aria-modal="true" aria-label={t(($) => $.itrackie.export.label)}>
      <div className="chat-export-bar">
        {ready && (
          <button type="button" onClick={() => window.print()}>
            {t(($) => $.itrackie.export.print)}
          </button>
        )}
        <button type="button" ref={closeButton} onClick={onClose}>
          {t(($) => $.itrackie.export.close)}
        </button>
      </div>
      <header className="chat-export-header">
        <h1>
          <InlineMarkdown text={state.name} />
        </h1>
        {ready && <p>{t(($) => $.itrackie.export.exported, { date })}</p>}
      </header>
      {state.status === "loading" && (
        <p className="chat-export-status" role="status">
          {t(($) => $.itrackie.export.preparing)}
        </p>
      )}
      {state.status === "failed" && (
        <div className="chat-export-status" role="alert">
          <p>{state.error === EXPORT_OFFLINE ? t(($) => $.itrackie.export.offline) : refusalText(state.error)}</p>
          <button type="button" onClick={onRetry}>
            {t(($) => $.itrackie.export.retry)}
          </button>
        </div>
      )}
      {ready && (
        <Transcript
          messages={ready.messages}
          log={ready.log}
          showRooms={ready.showRooms}
          characters={characters}
          cyclesPerDay={view.config.cyclesPerDay}
        />
      )}
    </div>
  );
}

export type ExportRow =
  | { kind: "log"; key: string; entry: LogLine; cycle: number; at: number; order: number }
  | { kind: "chat"; key: string; message: ChatLine; cycle: number; at: number; order: number };

/** Interleaves log entries and chat messages oldest-first by cycle, then timestamp (matching `RoomLog`). */
export function buildExportRows(messages: readonly ChatLine[], log?: readonly LogLine[]): ExportRow[] {
  if (!log || log.length === 0) {
    return messages.map((message, i) => ({
      kind: "chat",
      key: `chat:${message.seq}`,
      message,
      cycle: message.cycle,
      at: message.at ?? 0,
      order: i,
    }));
  }
  const rows: ExportRow[] = [
    ...log.map(
      (entry, i): ExportRow => ({
        kind: "log",
        key: `log:${logRowPos(entry)}`,
        entry,
        cycle: entry.cycle,
        at: entry.at ?? 0,
        order: i,
      }),
    ),
    ...messages.map(
      (message, i): ExportRow => ({
        kind: "chat",
        key: `chat:${message.seq}`,
        message,
        cycle: message.cycle,
        at: message.at ?? 0,
        order: log.length + i,
      }),
    ),
  ];
  return rows.sort((a, b) => a.cycle - b.cycle || a.at - b.at || a.order - b.order);
}

/** Every row, with a day and cycle line where the cycle changes. Memoized: a long channel is thousands of rows. */
const Transcript = memo(function Transcript({
  messages,
  log,
  showRooms,
  characters,
  cyclesPerDay,
}: {
  messages: readonly ChatLine[];
  log?: readonly LogLine[] | undefined;
  showRooms?: boolean | undefined;
  characters: ReadonlyMap<string, CharacterId>;
  cyclesPerDay: number;
}) {
  const { t, i18n } = useTranslation();
  const time = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }), [i18n.language]);
  const rows = useMemo(() => buildExportRows(messages, log), [messages, log]);
  return (
    <ol className="chat-export-messages">
      {rows.map((row, i) => {
        const { day, cycleOfDay } = dayOf({ cycle: row.cycle, config: { cyclesPerDay } });
        return (
          <Fragment key={row.key}>
            {rows[i - 1]?.cycle !== row.cycle && <li className="chat-export-cycle">{t(($) => $.itrackie.cycleDivider, { day, cycle: cycleOfDay })}</li>}
            {row.kind === "log" ? (
              <ExportLogEntry entry={row.entry} showRooms={showRooms} time={row.entry.at ? time.format(row.entry.at) : undefined} />
            ) : (
              <ExportMessage message={row.message} character={row.message.from ? characters.get(row.message.from) : undefined} time={row.message.at ? time.format(row.message.at) : undefined} />
            )}
          </Fragment>
        );
      })}
    </ol>
  );
});

function ExportLogEntry({ entry, showRooms, time }: { entry: LogLine; showRooms?: boolean | undefined; time: string | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const neron = !entry.kind && entry.level !== "warning" && entry.level !== "danger" && isNeronMessage(entry.key);
  const roomName = showRooms && entry.room !== undefined ? names.room(entry.room) : undefined;
  const { kind } = entry;
  const rowClass = [
    "chat-export-message",
    "chat-export-log",
    entry.level === "danger" ? "chat-export-log-danger" : entry.level === "warning" ? "chat-export-log-warning" : undefined,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li className={rowClass}>
      {(time || roomName !== undefined || neron || kind) && (
        <div className="chat-export-meta">
          {time && <span className="chat-export-time">{time}</span>}
          {roomName !== undefined && <span className="chat-export-room">{roomName}</span>}
          {neron && <NeronName />}
          {kind && <span className="tag">{t(($) => $.actions.visibility[kind])}</span>}
        </div>
      )}
      <div className="chat-export-body">
        <p>
          <LogText entry={entry} />
        </p>
      </div>
    </li>
  );
}

function ExportMessage({ message: m, character, time }: { message: ChatLine; character: CharacterId | undefined; time: string | undefined }) {
  const { t } = useTranslation();
  const names = useNames();
  const share = shareOf(m);
  return (
    <li className="chat-export-message">
      <div className="chat-export-meta">
        {time && <span className="chat-export-time">{time}</span>}
        {m.system && isNeronMessage(m.system.key) && <NeronName />}
        {share && (
          <strong>
            <ShareTitle share={share} />
          </strong>
        )}
        {!m.system && <strong>{senderName(m, character, names)}</strong>}
        {!m.system && m.isBot && <span className="tag">{t(($) => $.common.ai)}</span>}
      </div>
      <div className="chat-export-body">
        {m.system ? (
          <>
            {share && <ShareBody share={share} />}
            <p>
              <LogText entry={m.system} />
            </p>
          </>
        ) : (
          <Markdown text={m.text} />
        )}
      </div>
    </li>
  );
}
