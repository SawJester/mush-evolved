// Private notes (#503): a button in the room view's lower-right corner (beside the sack on desktop, beside the ship
// button on phones) that opens your notepad in the inventory popover's band, between your ID card and the minimap.
// Up to 16 numbered tabs of free text (styled as the iTrackie's tabs and card) with a Raw / Preview switch; the preview is chat's markdown, its checkboxes
// clickable. Saved by the store (notes.ts) a second after typing stops, and on switching tabs, closing or hiding the
// page. Readable and editable while dead. The bottom-left corner holds a bin that deletes the open tab (asking first
// unless it is empty) and a label button that picks an emote to show on the tab in place of its number. Closes on the button, Escape, or a press elsewhere in the room view; GameView
// owns whether it is open (useRoomFocus).

import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Tabs } from "@base-ui/react/tabs";
import { MAX_NOTE_LENGTH, MAX_NOTE_TABS, toggleNoteTask } from "@mush2/shared";
import { BIN_ICON, MUSH_ICON, TAB_ICONS } from "../art/assets.ts";
import { EmotePicker } from "../emotes/EmotePicker.tsx";
import { emoteFor, insertEmoteToken } from "../emotes/emotes.ts";
import { ConfirmPanel } from "./ConfirmPanel.tsx";
import { useNotes, useNotesStore } from "../notes.ts";
import { Hint } from "./IconButton.tsx";
import { Markdown } from "./Markdown.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";
import { TabOutline } from "./TabOutline.tsx";

export function NotesOverlay({
  open,
  onOpenChange,
  holdEscape,
}: {
  /** Controlled by the room view's focus (useRoomFocus): at most one overlay is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Set while the emote picker is open, so its Escape doesn't also close the notes. */
  holdEscape: RefObject<boolean>;
}) {
  const { t } = useTranslation();
  const store = useNotesStore();
  const { notes, loaded } = useNotes(store);
  const [picked, setPicked] = useState(0);
  const [preview, setPreview] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const tab = Math.min(picked, notes.length - 1);
  const text = notes[tab]?.text ?? "";
  const icon = notes[tab]?.icon;

  // However it closes (the button, Escape, another overlay opening, a tab switch), save what was typed. An emote picker
  // open inside it unmounts with it, so it no longer holds Escape.
  useEffect(() => {
    if (open) return;
    store?.flush();
    holdEscape.current = false;
  }, [open, store, holdEscape]);

  const handlePickerOpenChange = useCallback((isOpen: boolean) => {
    if (isOpen) {
      holdEscape.current = true;
    } else {
      // Clear after the current event finishes so Escape closing the picker doesn't also dismiss the notes overlay.
      queueMicrotask(() => {
        holdEscape.current = false;
      });
    }
  }, [holdEscape]);

  // Stable while the tab and its icon are, so the picker isn't handed a new object on every keystroke.
  const clearIcon = useMemo(() => (icon === undefined ? undefined : { label: t("notes.noIcon"), onClear: () => store?.setIcon(tab, undefined) }), [icon, tab, store, t]);

  // No socket (a replay, the design kit): no notes.
  if (!store) return null;
  const label = t("notes.button");
  const pick = (i: number) => {
    store.flush();
    setPicked(i);
  };
  const edit = (next: string) => store.edit(tab, next);
  const remove = () => {
    setConfirmDelete(false);
    store.remove(tab);
  };
  // The emote a token picked in the label picker names (a reader-language alias like `pa` maps back to its id).
  const pickIcon = (token: string) => {
    const emote = emoteFor(token);
    if (emote) store.setIcon(tab, emote.id);
  };
  const iconUrl = (id: string | undefined) => (id === undefined ? undefined : emoteFor(id)?.url);
  const pickEmote = (token: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const { next, caret } = insertEmoteToken(text, start, end, token, MAX_NOTE_LENGTH);
    edit(next);
    requestAnimationFrame(() => {
      // Not focused: the picker stays open for the next emote and returns focus here when it closes.
      textareaRef.current?.setSelectionRange(caret, caret);
    });
  };

  return (
    <RoomOverlay
      name="notes"
      label={label}
      open={open}
      onOpenChange={onOpenChange}
      panel={() => (
        <>
          {/* The iTrackie's look (#503): its tabs over a terminal-coloured card, one gold outline around both (TabOutline). */}
          <Tabs.Root className="notes-tabs-root" value={tab} onValueChange={(v) => pick(v as number)}>
            <div className="notes-tabs-row">
              <Tabs.List className="notes-tabs" aria-label={t("notes.tabs")}>
                {notes.map((note, i) => {
                  const url = iconUrl(note.icon);
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a tab is its position; deleting one renumbers the rest.
                    <Tabs.Tab key={i} value={i} className="itrackie-tab kit-minitab notes-tab" aria-label={t("notes.tab", { n: i + 1 })}>
                      {url ? <img className="emote" src={url} alt="" draggable={false} /> : i + 1}
                    </Tabs.Tab>
                  );
                })}
              </Tabs.List>
              {notes.length < MAX_NOTE_TABS && (
                <button
                  type="button"
                  className="itrackie-tab kit-minitab notes-tab notes-add"
                  aria-label={t("notes.add")}
                  disabled={!loaded}
                  onClick={() => {
                    store.edit(notes.length, "");
                    pick(notes.length);
                  }}
                >
                  +
                </button>
              )}
            </div>
            <Tabs.Panel className="cut-card notes-card" value={tab}>
              <div className="notes-tools">
                <EmotePicker disabled={!loaded || preview} onPick={pickEmote} onOpenChange={handlePickerOpenChange} returnFocus={textareaRef} />
                <div className="button-strip notes-mode" role="group" aria-label={t("notes.mode")}>
                  <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
                    {t("notes.raw")}
                  </button>
                  <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
                    {t("notes.preview")}
                  </button>
                </div>
              </div>
              {preview ? (
                <div className="notes-preview">{text.trim() ? <Markdown text={text} onToggle={(line) => edit(toggleNoteTask(text, line))} /> : <p className="sub">{t("notes.empty")}</p>}</div>
              ) : (
                <textarea
                  ref={textareaRef}
                  className="notes-text"
                  value={text}
                  maxLength={MAX_NOTE_LENGTH}
                  disabled={!loaded}
                  placeholder={loaded ? t("notes.placeholder") : t("common.connecting")}
                  aria-label={t("notes.tab", { n: tab + 1 })}
                  onChange={(e) => edit(e.target.value)}
                  onBlur={() => store.flush()}
                />
              )}
              <div className="notes-foot">
                <Hint label={t("notes.delete")}>
                  <button
                    type="button"
                    className="notes-icon-button"
                    aria-label={t("notes.delete")}
                    disabled={!loaded}
                    onClick={() => (text.trim() ? setConfirmDelete(true) : remove())}
                  >
                    <img src={BIN_ICON} alt="" draggable={false} />
                  </button>
                </Hint>
                <EmotePicker
                  disabled={!loaded}
                  onPick={pickIcon}
                  onOpenChange={handlePickerOpenChange}
                  triggerClassName="notes-icon-button"
                  trigger={{ icon: MUSH_ICON, label: t("notes.icon") }}
                  closeOnPick
                  clear={clearIcon}
                />
                <p className="sub notes-count" aria-live="off">
                  {t("notes.count", { length: text.length, max: MAX_NOTE_LENGTH })}
                </p>
              </div>
            </Tabs.Panel>
            <TabOutline />
          </Tabs.Root>
          <ConfirmPanel
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            heading={t("notes.deleteHeading")}
            message={t("notes.deleteMessage", { n: tab + 1 })}
            backLabel={t("notes.deleteBack")}
            yesLabel={t("notes.deleteYes")}
            yesStyle="warning"
            onYes={remove}
          />
        </>
      )}
      controls={(panelId) => (
        <Hint label={label}>
          <button type="button" className="inventory-toggle icon-regular" aria-label={label} aria-expanded={open} aria-controls={panelId} onClick={() => onOpenChange(!open)}>
            <img src={TAB_ICONS.notebook} alt="" />
          </button>
        </Hint>
      )}
    />
  );
}
