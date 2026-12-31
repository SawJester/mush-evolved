// Private notes (#503): a button in the room view's lower-right corner (beside the sack on desktop, beside the ship
// button on phones) that opens your notepad in the inventory popover's band, between your ID card and the minimap.
// Up to 16 numbered tabs of free text, styled as the iTrackie's tabs and card. The card's header is the iTrackie's
// title row: the tab's title (pressed, it becomes a text box: Enter or leaving it saves, Escape cancels; blank goes back
// to "Note 3"), the Raw / Preview switch, and a ⋯ menu with Change tab icon and Delete (asking first unless the tab is
// empty). Under it, the note's controls: Raw / Preview, and the emote picker that types emotes into the text. Pressing
// the open tab again also picks its icon, an emote shown on the tab in place of its number. The
// preview is chat's markdown, its checkboxes clickable. Saved by the store (notes.ts) a second after typing stops, and
// on switching tabs, closing or hiding the page. Readable and editable while dead. The character count
// sits in the text box's lower-right corner (not in preview). Tabs reorder by dragging (#723, useTabReorder: a mouse
// drags, a finger holds a tab first since the row scrolls), or with the ⋯ menu's Move tab left / right; an untitled tab
// keeps its position's name ("Note 3"), so it is renamed by where it lands. Closes on the button, Escape, or a press elsewhere in the room
// view; GameView owns whether it is open (useRoomFocus).

import { memo, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Menu } from "@base-ui/react/menu";
import { Tabs } from "@base-ui/react/tabs";
import { MAX_NOTE_LENGTH, MAX_NOTE_TABS, MAX_NOTE_TITLE_LENGTH, toggleNoteTask } from "@mush2/shared";
import { TAB_ICONS } from "../art/assets.ts";
import { EmotePicker } from "../emotes/EmotePicker.tsx";
import { emoteFor, insertEmoteToken } from "../emotes/emotes.ts";
import { CloseButton } from "./CloseButton.tsx";
import { ConfirmPanel } from "./ConfirmPanel.tsx";
import { useNotes, useNotesStore } from "../notes.ts";
import { Hint } from "./IconButton.tsx";
import { Markdown } from "./Markdown.tsx";
import { RoomOverlay } from "./RoomOverlay.tsx";
import { TabOutline } from "./TabOutline.tsx";
import { useTitleFit } from "./useTitleFit.ts";
import { movedIndex, useTabReorder } from "./useTabReorder.ts";

/** A press on the open tab this soon after its icon picker closed is the press that closed it, not one to reopen it. */
const REOPEN_AFTER_MS = 300;

export const NotesOverlay = memo(function NotesOverlay({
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
  const [iconPicker, setIconPicker] = useState(false);
  const iconPickerClosedAt = useRef(0);
  /** Set by the ⋯ menu's Change tab icon, so the picker opens once the menu has closed and given focus back. */
  const iconAfterMenu = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const tabEls = useRef<(HTMLElement | null)[]>([]);
  const tabRow = useRef<HTMLDivElement>(null);
  const tab = Math.min(picked, notes.length - 1);
  const text = notes[tab]?.text ?? "";
  const icon = notes[tab]?.icon;
  const name = notes[tab]?.title ?? t(($) => $.notes.tab, { n: tab + 1 });
  const iconAnchor = useCallback(() => tabEls.current[tab] ?? null, [tab]);
  // The open tab stays open wherever it moves to.
  const moveTab = (from: number, to: number) => {
    if (!store) return;
    store.move(from, to);
    setPicked(movedIndex(tab, from, to));
  };
  const reorder = useTabReorder(tabRow, moveTab, !loaded || notes.length < 2);

  // However it closes (the button, Escape, another overlay opening, a tab switch), save what was typed. An emote picker
  // open inside it unmounts with it, so it no longer holds Escape.
  useEffect(() => {
    if (open) return;
    store?.flush();
    setIconPicker(false);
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

  const handleIconPickerOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) iconPickerClosedAt.current = performance.now();
      setIconPicker(isOpen);
      handlePickerOpenChange(isOpen);
    },
    [handlePickerOpenChange],
  );
  const openIconPicker = () => {
    if (!loaded) return;
    setIconPicker(true);
    handlePickerOpenChange(true);
  };

  // Stable while the tab and its icon are, so the picker isn't handed a new object on every keystroke.
  const clearIcon = useMemo(() => (icon === undefined ? undefined : { label: t(($) => $.notes.noIcon), onClear: () => store?.setIcon(tab, undefined) }), [icon, tab, store, t]);

  // No socket (a replay, the design kit): no notes.
  if (!store) return null;
  const label = t(($) => $.notes.button);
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
      panel={(closePanel) => (
        <>
          {/* The iTrackie's look (#503): its tabs over a terminal-coloured card, one gold outline around both (TabOutline). */}
          <Tabs.Root className="tabbed-view notes-tabs-root" value={tab} onValueChange={(v) => pick(v as number)}>
            <div className="notes-top-row">
              <div className="notes-tabs-row" ref={tabRow}>
                <Tabs.List className="notes-tabs" aria-label={t(($) => $.notes.tabs)}>
                  {notes.map((note, i) => {
                    const url = iconUrl(note.icon);
                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a tab is its position; deleting one renumbers the rest.
                      <Tabs.Tab
                        key={i}
                        {...reorder.tabProps(i)}
                        ref={(el: HTMLElement | null) => {
                          tabEls.current[i] = el;
                        }}
                        value={i}
                        className="icon-tab kit-minitab notes-tab"
                        aria-label={note.title ?? t(($) => $.notes.tab, { n: i + 1 })}
                        // Pressing the tab that is already open picks its icon (`tab` is still the old one when a press
                        // opens another tab). The press that closed the picker by landing outside it doesn't reopen it.
                        onClick={() => {
                          if (i === tab && performance.now() - iconPickerClosedAt.current > REOPEN_AFTER_MS) openIconPicker();
                        }}
                      >
                        {/* An element either way: the selected tab's cyan (a ::before) covers bare text. */}
                        {url ? <img className="emote" src={url} alt="" draggable={false} /> : <span>{i + 1}</span>}
                      </Tabs.Tab>
                    );
                  })}
                </Tabs.List>
                {notes.length < MAX_NOTE_TABS && (
                  <button
                    type="button"
                    className="icon-tab kit-minitab notes-tab notes-add"
                    aria-label={t(($) => $.notes.add)}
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
              <CloseButton onClose={closePanel} />
            </div>
            <Tabs.Panel className="cut-card outlined-card notes-card" value={tab}>
              {/* The iTrackie's header band: the title, the Raw / Preview switch and the ⋯ menu. */}
              <div className="tabbed-head">
                <div className="tabbed-title-row notes-title-row">
                  <NoteTitle key={tab} name={name} saved={notes[tab]?.title} disabled={!loaded} onRename={(next) => store.setTitle(tab, next)} />
                  <Menu.Root
                    onOpenChangeComplete={(isOpen) => {
                      if (isOpen || !iconAfterMenu.current) return;
                      iconAfterMenu.current = false;
                      openIconPicker();
                    }}
                  >
                    <Menu.Trigger className="tab-menu-button icon-regular" aria-label={t(($) => $.notes.menu)} disabled={!loaded}>
                      ⋯
                    </Menu.Trigger>
                    <Menu.Portal>
                      <Menu.Positioner sideOffset={4} align="end" className="message-menu-positioner">
                        <Menu.Popup className="menu-popup">
                          <Menu.Item
                            nativeButton
                            render={<button type="button" />}
                            onClick={() => {
                              iconAfterMenu.current = true;
                            }}
                          >
                            {t(($) => $.notes.icon)}
                          </Menu.Item>
                          {notes.length > 1 && (
                            <>
                              <Menu.Item nativeButton render={<button type="button" />} disabled={tab === 0} onClick={() => moveTab(tab, tab - 1)}>
                                {t(($) => $.notes.moveLeft)}
                              </Menu.Item>
                              <Menu.Item nativeButton render={<button type="button" />} disabled={tab === notes.length - 1} onClick={() => moveTab(tab, tab + 1)}>
                                {t(($) => $.notes.moveRight)}
                              </Menu.Item>
                            </>
                          )}
                          <Menu.Item nativeButton render={<button type="button" />} onClick={() => (text.trim() ? setConfirmDelete(true) : remove())}>
                            {t(($) => $.notes.delete)}
                          </Menu.Item>
                        </Menu.Popup>
                      </Menu.Positioner>
                    </Menu.Portal>
                  </Menu.Root>
                </div>
                {/* The note's controls: Raw / Preview on the left, the emote picker that types into the text on the right. */}
                <div className="notes-tools">
                  <div className="button-strip notes-mode" role="group" aria-label={t(($) => $.notes.mode)}>
                    <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
                      <BoldSized text={t(($) => $.notes.raw)} />
                    </button>
                    <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
                      <BoldSized text={t(($) => $.notes.preview)} />
                    </button>
                  </div>
                  <EmotePicker disabled={!loaded || preview} onPick={pickEmote} onOpenChange={handlePickerOpenChange} returnFocus={textareaRef} triggerClassName="icon-small" pin="below" />
                </div>
              </div>
              <div className="notes-body">
                {preview ? (
                  <div className="notes-preview">{text.trim() ? <Markdown text={text} onToggle={(line) => edit(toggleNoteTask(text, line))} /> : <p className="sub">{t(($) => $.notes.empty)}</p>}</div>
                ) : (
                  // The count sits in the box's lower-right corner, over the end of its padding.
                  <div className="notes-field">
                    <textarea
                      ref={textareaRef}
                      className="notes-text"
                      value={text}
                      maxLength={MAX_NOTE_LENGTH}
                      disabled={!loaded}
                      placeholder={loaded ? t(($) => $.notes.placeholder) : t(($) => $.common.connecting)}
                      aria-label={name}
                      onChange={(e) => edit(e.target.value)}
                      onBlur={() => store.flush()}
                    />
                    <span className="sub notes-count">
                      {t(($) => $.notes.count, { length: text.length, max: MAX_NOTE_LENGTH })}
                    </span>
                  </div>
                )}
              </div>
              {/* The tab's icon: opened by pressing the open tab, or from the ⋯ menu; it sits under the tab. */}
              <EmotePicker
                disabled={!loaded}
                onPick={pickIcon}
                onOpenChange={handleIconPickerOpenChange}
                controlled={{ open: iconPicker, anchor: iconAnchor }}
                closeOnPick
                clear={clearIcon}
              />
            </Tabs.Panel>
            <TabOutline />
          </Tabs.Root>
          <ConfirmPanel
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            heading={t(($) => $.notes.deleteHeading)}
            message={t(($) => $.notes.deleteMessage, { name })}
            backLabel={t(($) => $.notes.deleteBack)}
            yesLabel={t(($) => $.notes.deleteYes)}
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
});

/** A label that keeps its bold width when not bold, so the Raw / Preview switch doesn't shift as the bold moves. */
function BoldSized({ text }: { text: string }) {
  return (
    <span className="bold-sized">
      <span>{text}</span>
      <span aria-hidden="true">{text}</span>
    </span>
  );
}

/**
 * The open tab's title, edited in place: pressed, it turns into a text box holding the title. Enter or leaving the box
 * saves it, Escape puts it back; a blank title goes back to the tab's number ("Note 3"). Keyed by tab, so switching tabs
 * mid-edit saves to the tab it started on (the box loses focus first) and starts the next one closed.
 */
function NoteTitle({ name, saved, disabled, onRename }: { name: string; saved: string | undefined; disabled: boolean; onRename: (title: string) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const titleRef = useTitleFit<HTMLSpanElement>(name);
  const done = useRef(false);
  if (draft !== null) {
    const finish = (save: boolean) => {
      if (done.current) return;
      done.current = true;
      if (save) onRename(draft);
      setDraft(null);
    };
    return (
      <input
        className="notes-title-input"
        // biome-ignore lint/a11y/noAutofocus: the box replaces the title the player just pressed, so focus goes into it.
        autoFocus
        value={draft}
        maxLength={MAX_NOTE_TITLE_LENGTH}
        placeholder={name}
        aria-label={t(($) => $.notes.titleField)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish(true);
          } else if (e.key === "Escape") {
            // Marked handled, so the room view's Escape (useRoomFocus) leaves the notes open.
            e.preventDefault();
            finish(false);
          }
        }}
      />
    );
  }
  return (
    <h2 className="notes-title">
      <button
        type="button"
        className="notes-title-button"
        disabled={disabled}
        aria-label={t(($) => $.notes.rename, { name })}
        onClick={() => {
          done.current = false;
          setDraft(saved ?? "");
        }}
      >
        {/* The iTrackie title's look and fitting (large, smaller on two lines when long). */}
        <span className="tabbed-title" ref={titleRef}>
          {name}
        </span>
      </button>
    </h2>
  );
}
