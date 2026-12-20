// `@` mention autocomplete for chat composers (#638): hook + portaled Base UI Popover listbox.
// Nothing is mounted until `@` opens a non-empty list; state is local (never stored in chatDrafts.ts)
// and resets on channel switch or blur.

import { Popover } from "@base-ui/react/popover";
import { useEffect, useId, useMemo, useState, type KeyboardEvent, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { MAX_CHAT_LENGTH } from "@mush2/shared";
import { CREW_ICONS, DEAD_ICON, bustIcon } from "../art/assets.ts";
import { filterMentionOptions, findMentionTrigger, insertMention, type MentionOption } from "./mentionAutocomplete.ts";
import { useMentions } from "./mentionsContext.tsx";

export interface UseMentionAutocompleteParams {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  text: string;
  setText: (next: string) => void;
  enabled: boolean;
  /** Whether `@everyone` should be offered (living sender in an `everyoneChannel`, #639). */
  allowEveryone: boolean;
  /** Resets autocomplete state whenever this key changes (e.g. switching channel). */
  resetKey?: string;
}

export interface MentionAutocompleteState {
  open: boolean;
  options: readonly MentionOption[];
  activeIndex: number;
  listboxId: string;
  optionId: (index: number) => string;
  setActiveIndex: (index: number) => void;
  pick: (option: MentionOption) => void;
  /** Synchronizes the tracked caret from a textarea event (change, select, click, keyUp). */
  syncCaret: (el: HTMLTextAreaElement) => void;
  /** Closes the list when the composer loses focus. */
  onBlur: () => void;
  /** Handles ArrowUp/ArrowDown/Enter/Tab/Escape when the list is open. Returns true if handled. */
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** ARIA combobox attributes to spread onto the textarea. */
  ariaProps: {
    role: "combobox";
    "aria-autocomplete": "list";
    "aria-expanded": boolean;
    "aria-controls": string | undefined;
    "aria-activedescendant": string | undefined;
  };
}

export function useMentionAutocomplete({
  textareaRef,
  text,
  setText,
  enabled,
  allowEveryone,
  resetKey,
}: UseMentionAutocompleteParams): MentionAutocompleteState {
  const { crew, alive } = useMentions();
  const listboxId = useId();
  const [caret, setCaret] = useState<{ start: number; end: number } | null>(null);
  const [dismissedStart, setDismissedStart] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);

  // Switching channel closes the list immediately without a stale render frame.
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setCaret(null);
    setDismissedStart(null);
    setActiveIndex(0);
  }

  const trigger = useMemo(() => {
    if (!enabled || !caret) return null;
    return findMentionTrigger(text, caret.start, caret.end);
  }, [enabled, caret, text]);

  // Clear dismissal once the caret leaves that `@` trigger.
  if (dismissedStart !== null && (!trigger || trigger.start !== dismissedStart)) {
    setDismissedStart(null);
  }

  const activeTrigger = trigger && trigger.start !== dismissedStart ? trigger : null;
  const offerEveryone = alive && allowEveryone;

  const options = useMemo(() => {
    if (!activeTrigger) return [];
    return filterMentionOptions(crew, activeTrigger.query, offerEveryone);
  }, [activeTrigger, crew, offerEveryone]);

  const open = options.length > 0;
  const queryKey = activeTrigger ? `${activeTrigger.start}:${activeTrigger.query}` : "";
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey);
    setActiveIndex(0);
  }

  const safeIndex = open ? Math.min(activeIndex, options.length - 1) : 0;
  const optionId = (index: number) => `${listboxId}-opt-${index}`;

  const pick = (option: MentionOption) => {
    if (!activeTrigger) return;
    const { next, caret: nextCaret } = insertMention(text, activeTrigger, option.username, MAX_CHAT_LENGTH);
    setText(next);
    setCaret({ start: nextCaret, end: nextCaret });
    setDismissedStart(null);
    setActiveIndex(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const syncCaret = (el: HTMLTextAreaElement) => {
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    setCaret((prev) => (prev && prev.start === start && prev.end === end ? prev : { start, end }));
  };

  const onBlur = () => {
    setCaret(null);
    setDismissedStart(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open || e.nativeEvent.isComposing) return false;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % options.length);
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + options.length) % options.length);
      return true;
    }
    if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      e.preventDefault();
      const chosen = options[safeIndex];
      if (chosen) pick(chosen);
      return true;
    }
    if (e.key === "Escape") {
      // Marks the native event defaultPrevented so useRoomFocus's window listener does not back out of room layers.
      e.preventDefault();
      if (activeTrigger) setDismissedStart(activeTrigger.start);
      return true;
    }
    return false;
  };

  return {
    open,
    options,
    activeIndex: safeIndex,
    listboxId,
    optionId,
    setActiveIndex,
    pick,
    syncCaret,
    onBlur,
    onKeyDown,
    ariaProps: {
      role: "combobox",
      "aria-autocomplete": "list",
      "aria-expanded": open,
      "aria-controls": open ? listboxId : undefined,
      "aria-activedescendant": open ? optionId(safeIndex) : undefined,
    },
  };
}

/**
 * Portaled mention suggestion listbox anchored to a composer's textarea.
 * Renders nothing while closed so mounted channels pay zero DOM cost until `@` is typed.
 */
export function MentionPopup({
  mention,
  anchorRef,
  side = "top",
}: {
  mention: MentionAutocompleteState;
  anchorRef: RefObject<HTMLTextAreaElement | null>;
  side?: "top" | "bottom";
}) {
  if (!mention.open) return null;
  return <MentionPopupOpen mention={mention} anchorRef={anchorRef} side={side} />;
}

function MentionPopupOpen({
  mention,
  anchorRef,
  side,
}: {
  mention: MentionAutocompleteState;
  anchorRef: RefObject<HTMLTextAreaElement | null>;
  side: "top" | "bottom";
}) {
  const { t } = useTranslation();
  const activeOptionId = mention.optionId(mention.activeIndex);

  useEffect(() => {
    document.getElementById(activeOptionId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeOptionId]);

  return (
    <Popover.Root open modal={false}>
      <Popover.Portal>
        <Popover.Positioner
          className="mention-popup-positioner"
          anchor={anchorRef}
          side={side}
          align="start"
          sideOffset={4}
          collisionPadding={8}
          collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
        >
          <Popover.Popup className="hud-card mention-popup" initialFocus={false} finalFocus={false}>
            <div
              id={mention.listboxId}
              role="listbox"
              className="mention-listbox"
              aria-label={t(($) => $.itrackie.composer.mentionList)}
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
            >
              {mention.options.map((opt, i) => {
                const active = i === mention.activeIndex;
                const handle = `@${opt.username}`;
                if (opt.kind === "everyone") {
                  return (
                    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard navigation is handled on the combobox textarea via aria-activedescendant.
                    <div
                      key="everyone"
                      id={mention.optionId(i)}
                      role="option"
                      aria-selected={active}
                      aria-label={t(($) => $.itrackie.composer.mentionEntryEveryone, { username: handle })}
                      className={active ? "mention-option active" : "mention-option"}
                      onMouseEnter={() => mention.setActiveIndex(i)}
                      onClick={() => mention.pick(opt)}
                    >
                      <img className="mention-option-bust" src={CREW_ICONS.alive} alt="" draggable={false} />
                      <span className="mention-option-main">
                        <span className="mention-option-name">{t(($) => $.itrackie.composer.mentionEveryone)}</span>
                        <span className="mention-option-handle">{handle}</span>
                      </span>
                    </div>
                  );
                }
                const label = opt.alive
                  ? t(($) => $.itrackie.composer.mentionEntry, { name: opt.name, username: handle })
                  : t(($) => $.itrackie.composer.mentionEntryDead, { name: opt.name, username: handle });
                const classes = ["mention-option"];
                if (active) classes.push("active");
                if (!opt.alive) classes.push("dead");
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard navigation is handled on the combobox textarea via aria-activedescendant.
                  <div
                    key={opt.character}
                    id={mention.optionId(i)}
                    role="option"
                    aria-selected={active}
                    aria-label={label}
                    className={classes.join(" ")}
                    onMouseEnter={() => mention.setActiveIndex(i)}
                    onClick={() => mention.pick(opt)}
                  >
                    <img className="mention-option-bust" src={bustIcon(opt.character)} alt="" draggable={false} />
                    <span className="mention-option-main">
                      <span className="mention-option-name">{opt.name}</span>
                      <span className="mention-option-handle">{handle}</span>
                    </span>
                    {!opt.alive && (
                      <span className="mention-option-dead" aria-hidden="true">
                        <img className="mention-option-dead-icon" src={DEAD_ICON} alt="" draggable={false} />
                        {t(($) => $.itrackie.composer.mentionDead)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
