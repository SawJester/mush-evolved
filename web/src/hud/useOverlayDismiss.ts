import { type RefObject, useEffect } from "react";

/**
 * Makes a room view overlay a non-modal dialog. Opening moves focus into its `[role="dialog"]` panel (give it
 * tabIndex -1); a press elsewhere in the room view closes it. Presses outside the room view (the Inspect panel,
 * iTrackie) leave it open so they stay usable beside it, which is why the background is not made inert. A press on
 * something matching `keepOpen` (a selector) leaves it open too. Escape is left to useRoomFocus's back-out order.
 */
export function useOverlayDismiss(open: boolean, close: () => void, rootRef: RefObject<HTMLElement | null>, { keepOpen }: { keepOpen?: string } = {}) {
  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLElement>('[role="dialog"]')?.focus({ preventScroll: true });
    const onPress = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (keepOpen && target?.closest(keepOpen)) return;
      if (target?.closest(".room-view") && !rootRef.current?.contains(target)) close();
    };
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("pointerdown", onPress);
    };
  }, [open, close, rootRef, keepOpen]);
}
