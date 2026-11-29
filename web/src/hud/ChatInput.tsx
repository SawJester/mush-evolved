import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CHAT_LENGTH, type ChannelId, type PlayerId } from "@mush2/shared";
import { useChatDrafts } from "../chatDrafts.ts";
import { EmotePicker } from "../emotes/EmotePicker.tsx";
import { insertEmoteToken } from "../emotes/emotes.ts";
import { Hint } from "./IconButton.tsx";
import { Markdown } from "./Markdown.tsx";

const CHAT_MIN_LINES = 3;
const CHAT_LINE_PX = 18;
const CHAT_MIN_HEIGHT = CHAT_MIN_LINES * CHAT_LINE_PX + 12;
/** The markdown preview toggle. TODO(preview): off for now. */
const CHAT_PREVIEW: boolean = false;

/** A three-line text area that grows upward (drag the grip above it to make it taller), the preview toggle above it (stubbed out, see CHAT_PREVIEW) and send beside it. */
export function ChatInput({
  enabled,
  placeholder,
  disabledPlaceholder,
  draftKey,
  postAs,
  onSend,
}: {
  enabled: boolean;
  placeholder: string;
  /** Shown while disabled; defaults to the iTrackie notice. */
  disabledPlaceholder?: string;
  /** Channel key in `ChatDraftsContext`: persists draft text and dragged height across remounts. */
  draftKey?: ChannelId;
  /** Radio Piracy target when posting as someone else: outlines the composer and is saved with non-empty drafts. */
  postAs?: PlayerId | undefined;
  onSend: (text: string) => void;
}) {
  const { t } = useTranslation();
  const drafts = useChatDrafts();
  const [text, setTextState] = useState(() => (draftKey ? drafts?.get(draftKey)?.text : undefined) ?? "");
  const [height, setHeightState] = useState(() => (draftKey ? drafts?.get(draftKey)?.height : undefined) ?? CHAT_MIN_HEIGHT);
  // Previewing: the thread area splits, rendered markdown above and the text box below (see .chat-previewing).
  const [previewing, setPreviewing] = useState(false);
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewLabel = previewing ? t("itrackie.composer.edit") : t("itrackie.composer.preview");
  const setText = (next: string) => {
    setTextState(next);
    if (draftKey) drafts?.set(draftKey, { text: next, as: postAs });
  };
  const setHeight = (next: number) => {
    setHeightState(next);
    if (draftKey) drafts?.set(draftKey, { height: next });
  };
  const submit = () => {
    if (!text.trim()) return;
    onSend(text);
    setTextState("");
    if (draftKey) drafts?.clear(draftKey);
  };
  const pickEmote = (token: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const { next, caret } = insertEmoteToken(text, start, end, token, MAX_CHAT_LENGTH);
    setText(next);
    requestAnimationFrame(() => {
      const box = textareaRef.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(caret, caret);
    });
  };
  const classes = ["chat-input", "chat-compose"];
  if (previewing) classes.push("chat-previewing");
  if (postAs !== undefined) classes.push("posting-as");
  return (
    <form
      className={classes.join(" ")}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div
        className="chat-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label={t("itrackie.composer.grip")}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { startY: e.clientY, startHeight: height };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const max = Math.max(CHAT_MIN_HEIGHT, window.innerHeight * 0.6);
          setHeight(Math.min(max, Math.max(CHAT_MIN_HEIGHT, drag.current.startHeight + drag.current.startY - e.clientY)));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      />
      {/* TODO(preview): stubbed out for now, to be revisited; flip CHAT_PREVIEW to bring the toggle back. */}
      {CHAT_PREVIEW && (
        <div className="chat-tools">
          <Hint label={previewLabel}>
            <button className="chat-max" type="button" onClick={() => setPreviewing(!previewing)} aria-pressed={previewing} aria-label={previewLabel} />
          </Hint>
        </div>
      )}
      {previewing && (
        <div className="chat-preview" aria-live="polite">
          {text.trim() ? <Markdown text={text} /> : <p className="sub">{t("itrackie.composer.previewEmpty")}</p>}
        </div>
      )}
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Enter sends; Shift+Enter adds a line. Ignore Enter while an IME is composing.
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        style={previewing ? undefined : { height }}
        maxLength={MAX_CHAT_LENGTH}
        placeholder={enabled ? placeholder : (disabledPlaceholder ?? t("itrackie.chatNeedsITrackie"))}
        disabled={!enabled}
        aria-label={t("itrackie.chatMessage")}
      />
      <div className="chat-side">
        <EmotePicker disabled={!enabled} onPick={pickEmote} triggerClassName="chat-emote-trigger" />
        <button className="chat-send" type="submit" disabled={!enabled || !text.trim()} aria-label={t("itrackie.send")} />
      </div>
    </form>
  );
}
