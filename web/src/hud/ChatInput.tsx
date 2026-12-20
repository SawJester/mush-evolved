import { useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CHAT_LENGTH, everyoneChannel, type ChannelId, type PlayerId } from "@mush2/shared";
import { createDraftStore, useChatDraft, useChatDrafts } from "../chatDrafts.ts";
import { useConnected } from "../gameTransportContext.tsx";
import { EmotePicker } from "../emotes/EmotePicker.tsx";
import { insertEmoteToken } from "../emotes/emotes.ts";
import { ArrowIcon, Hint } from "./IconButton.tsx";
import { Markdown } from "./Markdown.tsx";
import { MentionPopup, useMentionAutocomplete } from "./MentionAutocomplete.tsx";

/** The markdown preview toggle. TODO(preview): off for now. */
const CHAT_PREVIEW: boolean = false;
/** The key of a composer's own draft, when it has no channel in `ChatDraftsContext`. */
const OWN_DRAFT: ChannelId = "global";

/**
 * Puts an emote picked for `box` at its caret (over any selection) and moves the caret after it, without focusing the
 * box: the picker stays open for the next emote, and returns focus to the box when it closes.
 */
export function insertEmote(box: RefObject<HTMLTextAreaElement | null>, text: string, token: string, setText: (next: string) => void) {
  const el = box.current;
  const start = el?.selectionStart ?? text.length;
  const end = el?.selectionEnd ?? start;
  const { next, caret } = insertEmoteToken(text, start, end, token, MAX_CHAT_LENGTH);
  setText(next);
  requestAnimationFrame(() => {
    const now = box.current;
    now?.setSelectionRange(caret, caret);
  });
}

/**
 * The drag handle that resizes a composer's text box (`box`), between its CSS min-height (three lines, in rem so it
 * follows the UI scale) and 60% of the window. It sits above the box and drags up (a chat composer, which sits at the
 * bottom of its thread), or with `grow="down"` below the box and drags down (the new-thread form, which sits at the top
 * of the list). `height` is the dragged height in px, undefined until the first drag (the box then sits at its minimum).
 */
export function ComposerGrip({
  box,
  height,
  onHeight,
  grow = "up",
}: {
  box: RefObject<HTMLTextAreaElement | null>;
  height: number | undefined;
  onHeight: (height: number) => void;
  grow?: "up" | "down";
}) {
  const { t } = useTranslation();
  const drag = useRef<{ startY: number; startHeight: number; min: number } | null>(null);
  return (
    <div
      className={grow === "down" ? "chat-grip grow-down" : "chat-grip"}
      role="separator"
      aria-orientation="horizontal"
      aria-label={grow === "down" ? t(($) => $.itrackie.composer.gripDown) : t(($) => $.itrackie.composer.grip)}
      onPointerDown={(e) => {
        const el = box.current;
        if (!el) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const min = parseFloat(getComputedStyle(el).minHeight) || 0;
        // From what is drawn: a height dragged at a smaller UI scale can sit under today's minimum.
        drag.current = { startY: e.clientY, startHeight: Math.max(min, height ?? el.offsetHeight), min };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const { min } = drag.current;
        const max = Math.max(min, window.innerHeight * 0.6);
        const moved = grow === "down" ? e.clientY - drag.current.startY : drag.current.startY - e.clientY;
        onHeight(Math.min(max, Math.max(min, drag.current.startHeight + moved)));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
    />
  );
}

/** A three-line text area that grows upward (drag the grip above it to make it taller), the preview toggle above it (stubbed out, see CHAT_PREVIEW), and the emote and send buttons inside its frame. */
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
  /**
   * Channel key in `ChatDraftsContext`, the draft's single source of truth (#588): text and dragged height outlive
   * remounts, and a new key swaps in that channel's draft without remounting the box. Without one (or outside the
   * context) the draft is this composer's own.
   */
  draftKey?: ChannelId;
  /** Radio Piracy target when posting as someone else: outlines the composer. The choice itself is `Thread`'s. */
  postAs?: PlayerId | undefined;
  onSend: (text: string) => void;
}) {
  const { t } = useTranslation();
  const shared = useChatDrafts();
  const [own] = useState(createDraftStore);
  const drafts = draftKey && shared ? shared : own;
  const key = draftKey ?? OWN_DRAFT;
  const draft = useChatDraft(drafts, key);
  const text = draft?.text ?? "";
  const height = draft?.height;
  // Previewing: the thread area splits, rendered markdown above and the text box below (see .chat-previewing).
  const [previewing, setPreviewing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previewLabel = previewing ? t(($) => $.itrackie.composer.edit) : t(($) => $.itrackie.composer.preview);
  const setText = (next: string) => drafts.set(key, { text: next });
  const setHeight = (next: number) => drafts.set(key, { height: next });
  // While the socket is down the box stays enabled, so it keeps focus and the phone's keyboard stays open; only sending
  // waits for the connection (#609).
  const connected = useConnected();
  const canSend = enabled && connected;
  const submit = () => {
    if (!canSend || !text.trim()) return;
    // Cleared at once: the message itself is held by the outbox until acked, and shown failed if it isn't (#588).
    drafts.clear(key);
    onSend(text);
  };
  const pickEmote = (token: string) => insertEmote(textareaRef, text, token, setText);
  const mention = useMentionAutocomplete({
    textareaRef,
    text,
    setText,
    enabled,
    allowEveryone: draftKey !== undefined && everyoneChannel(draftKey),
    resetKey: key,
  });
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
      <ComposerGrip box={textareaRef} height={height} onHeight={setHeight} />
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
          {text.trim() ? <Markdown text={text} /> : <p className="sub">{t(($) => $.itrackie.composer.previewEmpty)}</p>}
        </div>
      )}
      {/* The field's frame holds the text and, at its top right, the emote and send buttons so the emote picker always opens above the box. */}
      <div className="chat-box">
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            mention.syncCaret(e.currentTarget);
          }}
          onSelect={(e) => mention.syncCaret(e.currentTarget)}
          onClick={(e) => mention.syncCaret(e.currentTarget)}
          onBlur={mention.onBlur}
          onKeyDown={(e) => {
            if (mention.onKeyDown(e)) return;
            // Enter sends; Shift+Enter adds a line. Ignore Enter while an IME is composing.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          style={previewing || height === undefined ? undefined : { height }}
          maxLength={MAX_CHAT_LENGTH}
          placeholder={enabled ? placeholder : (disabledPlaceholder ?? t(($) => $.itrackie.chatNeedsITrackie))}
          disabled={!enabled}
          aria-label={t(($) => $.itrackie.chatMessage)}
          {...mention.ariaProps}
        />
        <div className="chat-side">
          <EmotePicker disabled={!enabled} onPick={pickEmote} returnFocus={textareaRef} triggerClassName="icon-small" pin="above" />
          <button className="icon-small chat-send" type="submit" disabled={!canSend || !text.trim()} aria-label={t(($) => $.itrackie.send)}>
            <ArrowIcon direction="right" />
          </button>
        </div>
      </div>
      <MentionPopup mention={mention} anchorRef={textareaRef} />
    </form>
  );
}
