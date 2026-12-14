// The chat export's transcript (#701): a plain, printable page over the game, opened from a channel's ⋯ menu. It
// shows a line while the server gathers the channel, the refusal if there is one, then every message the seat can
// read there, oldest first, and opens the browser's print dialog, which saves it as PDF. The print stylesheet
// (chatExport.css) hides the rest of the app; the browser paginates, never splitting a message.

import { Fragment, memo, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { dayOf, isNeronMessage, type CharacterId, type ChatLine, type PlayerView } from "@mush2/shared";
import { EXPORT_OFFLINE, useChatExport, type ChatExportState } from "../chatExportClient.tsx";
import { refusalText } from "../reliableSubmit.ts";
import { LogText } from "../emotes/LogText.tsx";
import { useNames } from "../i18n/names.ts";
import { InlineMarkdown, Markdown } from "./Markdown.tsx";
import { shareOf, ShareBody, ShareTitle } from "./chatShares.tsx";
import { NeronName } from "./FeedEntry.tsx";
import "./chatExport.css";

/** Mounted once (in the iTrackie); renders nothing until an export is asked for. */
export function ChatExportView({ view }: { view: Pick<PlayerView, "you" | "players" | "config"> }) {
  const chatExport = useChatExport();
  const state = chatExport?.state ?? null;
  if (!chatExport || !state) return null;
  return createPortal(<ExportPage state={state} view={view} onClose={chatExport.close} onRetry={() => chatExport.request(state.channel, state.name)} />, document.body);
}

function ExportPage({ state, view, onClose, onRetry }: { state: ChatExportState; view: Pick<PlayerView, "you" | "players" | "config">; onClose: () => void; onRetry: () => void }) {
  const { t, i18n } = useTranslation();
  const page = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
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

  const date = ready ? new Intl.DateTimeFormat(i18n.language, { dateStyle: "long", timeStyle: "short" }).format(ready.at) : "";
  return (
    <div ref={page} className="chat-export" role="dialog" aria-modal="true" aria-label={t("itrackie.export.label")}>
      <div className="chat-export-bar">
        {ready && (
          <button type="button" onClick={() => window.print()}>
            {t("itrackie.export.print")}
          </button>
        )}
        <button type="button" ref={closeButton} onClick={onClose}>
          {t("itrackie.export.close")}
        </button>
      </div>
      <header className="chat-export-header">
        <h1>
          <InlineMarkdown text={state.name} />
        </h1>
        {ready && <p>{t("itrackie.export.exported", { date })}</p>}
      </header>
      {state.status === "loading" && (
        <p className="chat-export-status" role="status">
          {t("itrackie.export.preparing")}
        </p>
      )}
      {state.status === "failed" && (
        <div className="chat-export-status" role="alert">
          <p>{state.error === EXPORT_OFFLINE ? t("itrackie.export.offline") : refusalText(state.error)}</p>
          <button type="button" onClick={onRetry}>
            {t("itrackie.export.retry")}
          </button>
        </div>
      )}
      {ready && <Transcript messages={ready.messages} characters={characters} cyclesPerDay={view.config.cyclesPerDay} />}
    </div>
  );
}

/** Every message, with a day and cycle line where the cycle changes. Memoized: a long channel is thousands of rows. */
const Transcript = memo(function Transcript({ messages, characters, cyclesPerDay }: { messages: readonly ChatLine[]; characters: ReadonlyMap<string, CharacterId>; cyclesPerDay: number }) {
  const { t, i18n } = useTranslation();
  const time = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: "short", timeStyle: "short" }), [i18n.language]);
  return (
    <ol className="chat-export-messages">
      {messages.map((m, i) => {
        const { day, cycleOfDay } = dayOf({ cycle: m.cycle, config: { cyclesPerDay } });
        return (
          <Fragment key={m.seq}>
            {messages[i - 1]?.cycle !== m.cycle && <li className="chat-export-cycle">{t("itrackie.cycleDivider", { day, cycle: cycleOfDay })}</li>}
            <ExportMessage message={m} character={m.from ? characters.get(m.from) : undefined} time={m.at ? time.format(m.at) : undefined} />
          </Fragment>
        );
      })}
    </ol>
  );
});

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
        {!m.system && <strong>{names.character(character ?? "")}</strong>}
        {!m.system && m.isBot && <span className="tag">{t("common.ai")}</span>}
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
