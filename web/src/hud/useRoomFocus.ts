// The room view's focus (#582): at most one of its overlays (the inventory, your notes, the trackers, the phone's ship
// card, the expanded minimap) is open, and Escape backs out one layer at a time. UI-only state, owned by GameView.
//
// - Opening one overlay closes the others. Switching phone tabs closes it (GameView's showPanel); changing rooms
//   doesn't.
// - The selection is separate: closing an overlay or switching tabs never clears it.
// - Escape backs out through `layers`, first match wins: close the open overlay, otherwise deselect, otherwise recenter
//   a panned camera, otherwise nothing. The phone's back button has its own steps (backButton.ts).

import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export type RoomFocus = "none" | "inventory" | "notes" | "trackers" | "ship" | "map";

/** The toggle each overlay returns keyboard focus to when Escape closes it (the minimap has none). */
const TOGGLES: Partial<Record<RoomFocus, string>> = {
  inventory: ".inventory-overlay .inventory-toggle",
  notes: ".notes-overlay .inventory-toggle",
  trackers: ".trackers-overlay .inventory-toggle",
  ship: ".ship-overlay .inventory-toggle",
};

/** One step of backing out: `active` when there is something for it to close. */
export interface BackOutLayer {
  active: boolean;
  back: () => void;
}

export interface RoomFocusState {
  focus: RoomFocus;
  setFocus: (focus: RoomFocus) => void;
  /** Closes the open overlay, returning keyboard focus to its toggle. */
  closeFocused: () => void;
  /** Stable `onOpenChange` callbacks for each overlay. */
  openChange: Record<Exclude<RoomFocus, "none">, (open: boolean) => void>;
  /** Set while something inside an overlay owns Escape (the notes' emote picker), so Escape doesn't back out too. */
  holdEscape: RefObject<boolean>;
}

/**
 * Owns which overlay is open and the Escape handler. `selection` is the layer under the overlays: whether something is
 * selected, and how to deselect it. `under` are the layers below that, in order (the panned camera).
 */
export function useRoomFocus(selection: BackOutLayer, ...under: BackOutLayer[]): RoomFocusState {
  const [focus, setFocus] = useState<RoomFocus>("none");
  const holdEscape = useRef(false);
  const openChange = useMemo(() => {
    const change = (which: Exclude<RoomFocus, "none">) => (open: boolean) => setFocus((f) => (open ? which : f === which ? "none" : f));
    return { inventory: change("inventory"), notes: change("notes"), trackers: change("trackers"), ship: change("ship"), map: change("map") };
  }, []);

  const closeFocused = useCallback(() => {
    const toggle = TOGGLES[focus];
    setFocus("none");
    if (toggle) document.querySelector<HTMLElement>(toggle)?.focus({ preventScroll: true });
  }, [focus]);
  const layers: BackOutLayer[] = [{ active: focus !== "none", back: closeFocused }, selection, ...under];
  // Read through a ref, so the listener is added once.
  const layersRef = useRef(layers);
  useLayoutEffect(() => {
    layersRef.current = layers;
  });

  useEffect(() => {
    // On the window, so it runs after the document's listeners: one that handled Escape (a popover, a picker) marks it
    // with preventDefault.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || holdEscape.current) return;
      // A dialog outside the room view (a terminal, a settings window) handles its own Escape.
      if (e.target instanceof Element && e.target.closest('[role="dialog"], [role="alertdialog"]') && !e.target.closest(".room-view")) return;
      const layer = layersRef.current.find((l) => l.active);
      if (!layer) return;
      e.preventDefault();
      layer.back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return { focus, setFocus, closeFocused, openChange, holdEscape };
}
