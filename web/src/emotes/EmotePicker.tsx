// Emote picker (#522): Base UI Popover on desktop, bottom sheet Dialog on phones (useMobile).
// Lists every emote across six category tabs (an icon each, #523), a search box matching translated name, id and every alias,
// and a per-device Recent row (localStorage). It stays open after a pick, so several emotes can go in at once. Closed pickers mount only their trigger button so every
// mounted channel's composer stays cheap.

import { Dialog } from "@base-ui/react/dialog";
import { Popover } from "@base-ui/react/popover";
import { Tabs } from "@base-ui/react/tabs";
import { useCallback, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AP_SLOT_ICON, CREW_ICONS, MUSH_ICON, STATUS_ICON_FILES, TAB_ICONS, TRIUMPH_ICONS } from "../art/assets.ts";
import { DIALOG_LAYER, useDialogBack } from "../hud/backButton.ts";
import { Hint } from "../hud/IconButton.tsx";
import { useMobile } from "../useMobile.ts";
import { EMOTES, EMOTES_BY_CATEGORY, type Emote, type EmoteCategory, PICKER_CATEGORIES, emoteToken } from "./emotes.ts";
import { recordRecentEmote, useRecentEmotes } from "./recentEmotes.ts";
import { emoteName } from "./spoken.ts";

export interface EmotePickerProps {
  disabled?: boolean;
  /** Called with the token (without colons) in the reader's language when the user picks an emote. */
  onPick: (token: string) => void;
  /** Notified whenever the picker opens or closes (e.g. so NotesOverlay ignores Escape while open). */
  onOpenChange?: (open: boolean) => void;
  /** Extra class on the trigger button for placement (size/margin only). */
  triggerClassName?: string;
  /** Where focus goes when the picker closes after a pick (the text box the emotes went into); the trigger otherwise. */
  returnFocus?: React.RefObject<HTMLElement | null>;
  /** The trigger's picture and name, in place of the Mush icon and "Emotes" (a note tab's icon picker). */
  trigger?: { icon: string; label: string };
  /** Close after one pick, for choosing one emote rather than typing several. */
  closeOnPick?: boolean;
  /** Offers a "none" button above the emotes, which calls this and closes (clearing a note tab's icon). */
  clear?: { label: string; onClear: () => void };
  /**
   * Pin the desktop popover to one side of the trigger, never flipping, with corners touching: "above" puts its bottom
   * right corner on the trigger's top right (the iTrackie chat composer), "below" its top right corner on the trigger's
   * bottom right (the notes panel).
   */
  pin?: "above" | "below";
  /**
   * Opened by the caller instead of by a trigger of its own (a note tab's icon, opened by pressing the open tab): no
   * trigger is drawn, `open` says whether it shows and `onOpenChange` reports its closing. On desktop the popover sits
   * below `anchor`.
   */
  controlled?: { open: boolean; anchor: () => Element | null };
}

/** Each category tab's icon (#523), from the original's art; the category name is its aria-label and tooltip. */
const CATEGORY_ICONS: Readonly<Record<EmoteCategory, string>> = {
  characters: CREW_ICONS.alive,
  symbols: AP_SLOT_ICON,
  statuses: STATUS_ICON_FILES["disease"]!,
  triumph: TRIUMPH_ICONS["triumph"]!,
  skills: TAB_ICONS.books,
  sectors: TAB_ICONS.astrophysics,
};

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function EmotePicker({ disabled = false, onPick, onOpenChange, triggerClassName, returnFocus, trigger, closeOnPick = false, clear, pin, controlled }: EmotePickerProps) {
  const { t } = useTranslation();
  const mobile = useMobile();
  const [ownOpen, setOpen] = useState(false);
  const open = controlled ? controlled.open && !disabled : ownOpen;
  const pickedRef = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) pickedRef.current = false;
      setOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  // On a phone the picker is a sheet over everything, notes and dialogs included.
  useDialogBack(mobile && open ? () => handleOpenChange(false) : null, DIALOG_LAYER.sheet);

  const handlePick = useCallback(
    (emote: Emote, token: string) => {
      // Unless `closeOnPick`, the picker stays open, so several emotes can go in one after another; Escape, the close
      // button or a click outside closes it.
      pickedRef.current = true;
      recordRecentEmote(emote.id);
      onPick(token);
      if (closeOnPick) handleOpenChange(false);
    },
    [onPick, closeOnPick, handleOpenChange],
  );
  const handleClear = useMemo(
    () =>
      clear && {
        label: clear.label,
        onClear: () => {
          clear.onClear();
          handleOpenChange(false);
        },
      },
    [clear, handleOpenChange],
  );

  // After a pick, back to the box the emotes went into, so typing carries on there.
  const finalFocus = useCallback(() => (pickedRef.current && returnFocus?.current) || true, [returnFocus]);

  const triggerClass = triggerClassName ? `emote-trigger ${triggerClassName}` : "emote-trigger";
  const triggerLabel = trigger?.label ?? t(($) => $.emotes.picker.open);
  const triggerIcon = <img className="emote-trigger-icon" src={trigger?.icon ?? MUSH_ICON} alt="" draggable={false} />;

  if (mobile) {
    return (
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        {!controlled && (
          <Dialog.Trigger className={triggerClass} disabled={disabled} aria-label={triggerLabel} render={<button type="button" />}>
            {triggerIcon}
          </Dialog.Trigger>
        )}
        {open && (
          <Dialog.Portal>
            <Dialog.Backdrop className="emote-sheet-backdrop" />
            <Dialog.Popup className="hud-card emote-picker-popup emote-sheet-popup" finalFocus={finalFocus}>
              <div className="emote-sheet-header">
                <Dialog.Title className="emote-sheet-title">{t(($) => $.emotes.picker.title)}</Dialog.Title>
                <Dialog.Close className="dialog-header-close" aria-label={t(($) => $.emotes.picker.close)} />
              </div>
              <EmotePickerBody searchRef={searchRef} onPick={handlePick} clear={handleClear} />
            </Dialog.Popup>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={handleOpenChange}>
      {!controlled && (
        <Popover.Trigger className={triggerClass} disabled={disabled} aria-label={triggerLabel} render={<button type="button" />}>
          {triggerIcon}
        </Popover.Trigger>
      )}
      {open && (
        <Popover.Portal>
          <Popover.Positioner
            className="emote-picker-positioner"
            side={pin ? (pin === "above" ? "top" : "bottom") : controlled ? "bottom" : "top"}
            align={controlled ? "start" : "end"}
            {...(controlled && { anchor: controlled.anchor })}
            sideOffset={pin ? 0 : 6}
            collisionPadding={8}
            {...(pin ? { collisionAvoidance: { side: "none" as const, align: "shift" as const, fallbackAxisSide: "none" as const } } : {})}
          >
            <Popover.Popup
              className="hud-card emote-picker-popup"
              aria-label={t(($) => $.emotes.picker.title)}
              initialFocus={searchRef}
              finalFocus={finalFocus}
            >
              <EmotePickerBody searchRef={searchRef} onPick={handlePick} clear={handleClear} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      )}
    </Popover.Root>
  );
}

function EmotePickerBody({
  searchRef,
  onPick,
  clear,
}: {
  searchRef: React.RefObject<HTMLInputElement | null>;
  onPick: (emote: Emote, token: string) => void;
  clear?: { label: string; onClear: () => void } | undefined;
}) {
  const { t, i18n } = useTranslation();
  const recent = useRecentEmotes();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<EmoteCategory>("characters");
  const [active, setActive] = useState<Emote | null>(null);
  const recentHeadingId = useId();
  const language = i18n.language;

  const nameOf = useCallback((emote: Emote) => emoteName(emote, t), [t]);

  const normalizedQuery = fold(query.trim().replace(/^:+|:+$/g, ""));

  const matches = useMemo(() => {
    if (!normalizedQuery) return null;
    return EMOTES.filter((emote) => {
      if (fold(nameOf(emote)).includes(normalizedQuery)) return true;
      if (fold(emote.id).includes(normalizedQuery)) return true;
      return emote.aliases.some((alias) => fold(alias).includes(normalizedQuery));
    });
  }, [normalizedQuery, nameOf]);

  const activeToken = active ? emoteToken(active, language) : null;

  return (
    <div className="emote-picker-body">
      <div className="emote-picker-search-wrap">
        <input
          ref={searchRef}
          type="search"
          className="emote-picker-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t(($) => $.emotes.picker.search)}
          aria-label={t(($) => $.emotes.picker.search)}
        />
        {clear && (
          <button type="button" className="emote-picker-clear" onClick={clear.onClear}>
            {clear.label}
          </button>
        )}
      </div>

      {matches !== null ? (
        <div className="emote-picker-scroll">
          {matches.length === 0 ? (
            <p className="sub emote-picker-empty">{t(($) => $.emotes.picker.noResults)}</p>
          ) : (
            <EmoteGrid
              emotes={matches}
              language={language}
              nameOf={nameOf}
              onPick={onPick}
              onActivate={setActive}
            />
          )}
        </div>
      ) : (
        <>
          {recent.length > 0 && (
            <section className="emote-picker-recent" aria-labelledby={recentHeadingId}>
              <h3 id={recentHeadingId} className="emote-picker-heading">
                {t(($) => $.emotes.picker.recent)}
              </h3>
              <EmoteGrid
                emotes={recent}
                language={language}
                nameOf={nameOf}
                onPick={onPick}
                onActivate={setActive}
              />
            </section>
          )}
          <Tabs.Root
            className="emote-picker-tabs"
            value={category}
            onValueChange={(value) => setCategory(value as EmoteCategory)}
          >
            <Tabs.List className="emote-picker-tablist" aria-label={t(($) => $.emotes.picker.categoriesLabel)}>
              {PICKER_CATEGORIES.map((cat) => {
                const label = t(($) => $.emotes.picker.categories[cat]);
                return (
                  <Hint key={cat} label={label}>
                    <Tabs.Tab value={cat} className="emote-picker-tab" aria-label={label}>
                      <img src={CATEGORY_ICONS[cat]} alt="" draggable={false} />
                    </Tabs.Tab>
                  </Hint>
                );
              })}
            </Tabs.List>
            <div className="emote-picker-scroll">
              {PICKER_CATEGORIES.map((cat) => (
                <Tabs.Panel key={cat} value={cat} className="emote-picker-panel">
                  <EmoteGrid
                    emotes={EMOTES_BY_CATEGORY[cat]}
                    language={language}
                    nameOf={nameOf}
                    onPick={onPick}
                    onActivate={setActive}
                  />
                </Tabs.Panel>
              ))}
            </div>
          </Tabs.Root>
        </>
      )}

      <div className="emote-picker-preview" aria-hidden="true">
        {active && activeToken ? (
          <>
            <img className="emote" src={active.url} alt="" draggable={false} />
            <span className="emote-picker-preview-name">{nameOf(active)}</span>
            <code className="emote-picker-preview-token">{`:${activeToken}:`}</code>
          </>
        ) : (
          <span className="sub">{t(($) => $.emotes.picker.hint)}</span>
        )}
      </div>
    </div>
  );
}

function EmoteGrid({
  emotes,
  language,
  nameOf,
  onPick,
  onActivate,
}: {
  emotes: readonly Emote[];
  language: string;
  nameOf: (emote: Emote) => string;
  onPick: (emote: Emote, token: string) => void;
  onActivate: (emote: Emote) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="emote-picker-grid">
      {emotes.map((emote) => {
        const name = nameOf(emote);
        const token = emoteToken(emote, language);
        return (
          <button
            key={emote.id}
            type="button"
            className="emote-cell"
            aria-label={t(($) => $.emotes.picker.pick, { name, token: `:${token}:` })}
            onClick={() => onPick(emote, token)}
            onMouseEnter={() => onActivate(emote)}
            onFocus={() => onActivate(emote)}
          >
            <img src={emote.url} alt="" draggable={false} />
          </button>
        );
      })}
    </div>
  );
}
