// Drag to reorder a row of tabs (#723, the Notes tabs). Pointer events for every input, not native drag and drop:
// - A mouse drags once it moves a few px sideways from the press.
// - A finger holds still for a moment first (`LONG_PRESS_MS`), since a sideways swipe scrolls the row; moving before
//   then is a scroll and drops the press. Once held, the row stops scrolling and the tab follows the finger. A finger is
//   followed with touch events, not pointer events: the row can pan, so the browser may end the pointer stream
//   (pointercancel, Firefox) as the finger moves even though the touchmove that would pan is blocked.
// - A pen drags as a mouse does.
// While dragging, the dragged tab and where it would land are marked (`data-dragging`, `data-drop`), the row scrolls
// when the pointer nears its edge, and Escape cancels. The click a drag's release fires is swallowed, so it doesn't open
// or act on a tab. The inventory's drag (InventoryPanel.tsx) moves items between two zones and starts on a sideways
// swipe, so it keeps its own code; this one only orders a list.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/** How far a pointer moves before a press counts as moving, in px. */
const DRAG_SLOP = 8;
/** How long a finger holds a tab before it drags it, in ms. */
export const LONG_PRESS_MS = 350;
/** Within this many px of the row's edge, a drag scrolls the row. */
const EDGE_PX = 28;
const EDGE_STEP = 10;

/** Where the tab at `i` ends up once the tab at `from` moves to `to`. */
export function movedIndex(i: number, from: number, to: number): number {
  if (i === from) return to;
  if (from < i && i <= to) return i - 1;
  if (to <= i && i < from) return i + 1;
  return i;
}

/** The final index for a tab dragged from `from` to the pointer at `x`: how many other tabs' centres lie left of it. */
export function dropIndex(centres: readonly number[], from: number, x: number): number {
  return centres.filter((c, i) => i !== from && c < x).length;
}

export interface TabDrag {
  from: number;
  to: number;
}

interface Press {
  pointer: number;
  x: number;
  y: number;
  from: number;
  /** Whether it is dragging (a mouse past the slop, a finger after its hold). */
  active: boolean;
  /** For a finger: the hold timer, until it fires or the finger moves. */
  timer?: ReturnType<typeof setTimeout>;
  stop: () => void;
}

/**
 * `row` holds the tabs; each tab spreads `tabProps(i)`. `onMove(from, to)` runs once, on a release that moved a tab.
 * Nothing starts while `disabled`.
 */
export function useTabReorder(row: RefObject<HTMLElement | null>, onMove: (from: number, to: number) => void, disabled = false) {
  const [drag, setDrag] = useState<TabDrag | null>(null);
  const press = useRef<Press | null>(null);
  const swallowClick = useRef(false);
  // The window listeners outlive the render that added them.
  const moveRef = useRef(onMove);
  useLayoutEffect(() => {
    moveRef.current = onMove;
  });

  const centres = useCallback((): number[] => {
    const el = row.current;
    if (!el) return [];
    return [...el.querySelectorAll<HTMLElement>("[data-reorder-index]")].map((t) => {
      const r = t.getBoundingClientRect();
      return r.left + r.width / 2;
    });
  }, [row]);

  // A drag in progress when the component goes (the overlay closing) leaves nothing behind.
  useEffect(() => () => press.current?.stop(), []);

  const start = (e: React.PointerEvent<HTMLElement>, from: number) => {
    if (disabled || press.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const touch = e.pointerType === "touch";
    const p: Press = { pointer: e.pointerId, x: e.clientX, y: e.clientY, from, active: false, stop: () => {} };
    const activate = () => {
      p.active = true;
      setDrag({ from, to: from });
    };
    const update = (x: number) => {
      const el = row.current;
      if (el) {
        const r = el.getBoundingClientRect();
        if (x < r.left + EDGE_PX) el.scrollLeft -= EDGE_STEP;
        else if (x > r.right - EDGE_PX) el.scrollLeft += EDGE_STEP;
      }
      const to = dropIndex(centres(), from, x);
      setDrag((d) => (d && d.to === to ? d : { from, to }));
    };
    const end = () => {
      p.stop();
      if (p.active) {
        setDrag(null);
        // Long enough to swallow the click the release may fire, but no later one.
        swallowClick.current = true;
        setTimeout(() => {
          swallowClick.current = false;
        }, 0);
      }
    };
    const release = (x: number) => {
      if (p.active) {
        const to = dropIndex(centres(), from, x);
        if (to !== from) moveRef.current(from, to);
      }
      end();
    };
    // A mouse or pen.
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== p.pointer) return;
      if (!p.active) {
        if (Math.abs(ev.clientX - p.x) < DRAG_SLOP) return;
        activate();
      }
      update(ev.clientX);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId === p.pointer) release(ev.clientX);
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId === p.pointer) end();
    };
    // A finger. Once held, it drags instead of scrolling (needs a non-passive listener); a second finger cancels.
    const touchMove = (ev: TouchEvent) => {
      const t = ev.touches[0];
      if (!t || ev.touches.length > 1) return end();
      if (!p.active) {
        // Moving before the hold is a scroll.
        if (Math.hypot(t.clientX - p.x, t.clientY - p.y) >= DRAG_SLOP) p.stop();
        return;
      }
      if (ev.cancelable) ev.preventDefault();
      update(t.clientX);
    };
    const touchEnd = (ev: TouchEvent) => {
      if (ev.touches.length > 0) return;
      const t = ev.changedTouches[0];
      if (t) release(t.clientX);
      else end();
    };
    // A long press would open the browser's menu.
    const blockMenu = (ev: Event) => ev.preventDefault();
    const escape = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !p.active) return;
      // Handled, so the room view's Escape (useRoomFocus) leaves the notes open.
      ev.preventDefault();
      ev.stopPropagation();
      end();
    };
    p.stop = () => {
      clearTimeout(p.timer);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("touchmove", touchMove);
      window.removeEventListener("touchend", touchEnd);
      window.removeEventListener("touchcancel", end);
      window.removeEventListener("contextmenu", blockMenu);
      window.removeEventListener("keydown", escape, true);
      if (press.current === p) press.current = null;
      if (p.active) setDrag(null);
    };
    press.current = p;
    if (touch) {
      p.timer = setTimeout(activate, LONG_PRESS_MS);
      window.addEventListener("touchmove", touchMove, { passive: false });
      window.addEventListener("touchend", touchEnd);
      window.addEventListener("touchcancel", end);
      window.addEventListener("contextmenu", blockMenu);
    } else {
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
    }
    window.addEventListener("keydown", escape, true);
  };

  const tabProps = (i: number) => ({
    "data-reorder-index": i,
    "data-dragging": drag?.from === i || undefined,
    // The landing spot: before the tab now at `to` when moving left, after it when moving right.
    "data-drop": drag && drag.to !== drag.from && drag.to === i ? (drag.to < drag.from ? "before" : "after") : undefined,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => start(e, i),
    onClickCapture: (e: React.MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  });

  return { drag, tabProps };
}
