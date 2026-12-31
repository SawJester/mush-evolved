// One of the room view's focusable overlays (#582): the inventory, your notes and the phone's ship card. A layer over the
// room view holding a button row in the lower-right corner and, while open, a panel in the band between your ID card and
// that row (useBand). GameView owns which one is open (useRoomFocus); the open one draws over the others' buttons (the
// zoom buttons included). Closes on its button, the panel's × (CloseButton), Escape (useRoomFocus),
// or a press elsewhere in the room view.

import { type CSSProperties, type ReactNode, type RefObject, useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { useOverlayDismiss } from "./useOverlayDismiss.ts";

/** Your ID card: the desktop's (SelfHud) or the phone's (PlayerSummary in .room-top-left). */
const ID_CARD = ".self-hud-top, .room-top-left > .nameplate";
/** What the panel stays above: the bottom row of buttons (the sack, the phone's ship button, the notes and trackers buttons). It covers
 * the minimap's card and the zoom buttons, and an expanded minimap draws over it (iso.css). */
const BELOW = ".inventory-toggle, .notes-controls";
/** The panel's distance from the room view's edges and from the cards it sits between, in px (0.5rem). */
const MARGIN = 8;

/**
 * The panel's top and bottom offsets inside `room` (the room view): under your ID card and over the bottom row of
 * buttons, or the room view's own edges where one isn't shown (the Icarus, a lost place). Undefined while the room view
 * is hidden (another phone tab). The terminal's inventory uses it too, to open where the room view's does.
 */
export function measureBand(room: Element): { top: number; bottom: number } | undefined {
  if (room.getClientRects().length === 0) return undefined;
  const box = room.getBoundingClientRect();
  // Only what is drawn: the patrol cockpit hides some of the room view's cards with CSS.
  const shown = (selector: string) => [...room.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0).map((el) => el.getBoundingClientRect());
  const card = shown(ID_CARD)[0];
  const top = (card ? card.bottom - box.top : 0) + MARGIN;
  const above = Math.min(box.bottom, ...shown(BELOW).map((r) => r.top)) - MARGIN;
  return { top, bottom: box.bottom - above };
}

/**
 * While open, the panel's top and bottom offsets inside the room view (measureBand). Measured on layout and whenever
 * the room view, the cards or the phone's peek bar resize.
 */
export function useBand(open: boolean, rootRef: RefObject<HTMLElement | null>): CSSProperties | undefined {
  const [band, setBand] = useState<{ top: number; bottom: number }>();
  const measure = useCallback(() => {
    const room = rootRef.current?.closest(".room-view");
    const next = room && measureBand(room);
    if (!next) return; // a hidden phone tab: measure when it shows
    setBand((old) => (old?.top === next.top && old.bottom === next.bottom ? old : next));
  }, [rootRef]);
  // After every render too: the cards move without resizing (the peek bar appearing lifts the minimap's card).
  useLayoutEffect(() => {
    if (open) measure();
  });
  useLayoutEffect(() => {
    const room = rootRef.current?.closest(".room-view");
    if (!open || !room) return;
    const ro = new ResizeObserver(measure);
    ro.observe(room);
    for (const el of room.querySelectorAll(`${ID_CARD}, ${BELOW}, .peek-bar`)) ro.observe(el);
    return () => ro.disconnect();
  }, [open, measure, rootRef]);
  return open && band ? { top: band.top, bottom: band.bottom } : undefined;
}

export function RoomOverlay({
  name,
  label,
  open,
  onOpenChange,
  keepOpen,
  panel,
  controls,
}: {
  /** The overlay's class stem: `<name>-overlay` on the layer, `<name>-popup` on the panel, `<name>-controls` on the buttons. */
  name: string;
  /** The panel's accessible name. */
  label: string;
  /** Controlled by the room view's focus (useRoomFocus): at most one overlay is open. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Presses on what this selector matches leave the panel open (useOverlayDismiss). */
  keepOpen?: string;
  /** The panel's body, rendered only while open. `closePanel` is for its ×: it returns keyboard focus to the overlay's button. */
  panel: (closePanel: () => void) => ReactNode;
  /** The buttons, given the open panel's id for their `aria-controls`. */
  controls: (panelId: string | undefined) => ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => onOpenChange(false), [onOpenChange]);
  useOverlayDismiss(open, close, rootRef, keepOpen === undefined ? {} : { keepOpen });
  const closePanel = () => {
    close();
    rootRef.current?.querySelector<HTMLElement>(`.${name}-controls button`)?.focus({ preventScroll: true });
  };
  const band = useBand(open, rootRef);
  return (
    <div className={`room-overlay ${name}-overlay`} data-open={open || undefined} ref={rootRef}>
      {open && (
        <section id={panelId} role="dialog" tabIndex={-1} className={`panel room-overlay-panel ${name}-popup`} style={band} aria-label={label}>
          {panel(closePanel)}
        </section>
      )}
      <div className={`${name}-controls`}>{controls(open ? panelId : undefined)}</div>
    </div>
  );
}
