// Touch swipe between iTrackie tabs in the phone layout (#715).
// Pointer events (`pointerType === "touch"` only) on `.itrackie-card`, translating an inner `.itrackie-slide`
// wrapper via CSSOM (CSP-safe, no React re-renders during drag) so `.itrackie-card` and its gold TabOutline stay put.

import { useEffect, useRef, type RefObject } from "react";

/** Pixels from either screen edge reserved for the OS back gesture. */
export const EDGE_MARGIN_PX = 20;
/** Movement before locking the gesture as horizontal (swipe) or vertical (scroll). */
export const LOCK_DISTANCE_PX = 10;
/** Fraction of the card's width required to commit a slow swipe. */
export const COMMIT_RATIO = 0.25;
/** Fallback commit distance (px) when card width is unavailable (e.g. unmeasured layout). */
export const FALLBACK_COMMIT_PX = 90;
/** Minimum horizontal velocity (px/ms) for a fast flick to commit. */
export const FLICK_VELOCITY = 0.45;
/** Minimum horizontal travel (px) so a quick jittery tap never counts as a flick. */
export const FLICK_MIN_PX = 24;
/** Rubber-band damping factor when dragging past the first or last tab. */
export const EDGE_DAMPING = 0.25;

const SLIDE_OUT_MS = 100;
const SLIDE_IN_MS = 140;
const SNAP_BACK_MS = 180;

const TEXT_FIELD_SELECTOR =
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
const OPEN_POPUP_SELECTOR =
  '[role="menu"]:not([hidden]), [role="dialog"]:not([hidden]), [role="alertdialog"]:not([hidden]), [role="listbox"]:not([hidden]), .menu-popup:not([hidden]), .mention-popup:not([hidden])';

export type SwipeLock = "horizontal" | "vertical" | null;
export type SwipeDirection = -1 | 0 | 1;

/** True when the touch starts within `margin` px of the left or right viewport edge. */
export function isNearEdge(clientX: number, viewportWidth: number, margin = EDGE_MARGIN_PX): boolean {
  if (viewportWidth <= 0) return false;
  return clientX < margin || clientX > viewportWidth - margin;
}

/** Decides whether a touch has moved enough to lock into a horizontal swipe or vertical scroll. */
export function decideLock(dx: number, dy: number, threshold = LOCK_DISTANCE_PX): SwipeLock {
  if (Math.hypot(dx, dy) < threshold) return null;
  return Math.abs(dx) > Math.abs(dy) ? "horizontal" : "vertical";
}

/** Returns the next (`1`) or previous (`-1`) tab in `tabs`, or null at the ends (no wrap-around). */
export function adjacentTab<T extends string>(tabs: readonly T[], current: T, direction: -1 | 1): T | null {
  const index = tabs.indexOf(current);
  if (index === -1) return null;
  const next = index + direction;
  if (next < 0 || next >= tabs.length) return null;
  return tabs[next] ?? null;
}

/** Visual horizontal offset while dragging, with rubber-band damping past the first or last tab. */
export function dragOffset(dx: number, hasPrev: boolean, hasNext: boolean): number {
  if ((dx < 0 && !hasNext) || (dx > 0 && !hasPrev)) return dx * EDGE_DAMPING;
  return dx;
}

/**
 * Decides on finger lift whether the swipe commits to the next tab (`1`), previous tab (`-1`), or snaps back (`0`).
 * Swiping left (`dx < 0`) advances to the next tab (`1`); swiping right (`dx > 0`) goes to the previous (`-1`).
 */
export function decideSwipe(params: {
  dx: number;
  elapsedMs: number;
  cardWidth: number;
  hasPrev: boolean;
  hasNext: boolean;
}): SwipeDirection {
  const { dx, elapsedMs, cardWidth, hasPrev, hasNext } = params;
  if (dx === 0) return 0;
  const dir: -1 | 1 = dx < 0 ? 1 : -1;
  if (dir === 1 && !hasNext) return 0;
  if (dir === -1 && !hasPrev) return 0;
  const absDx = Math.abs(dx);
  const threshold = cardWidth > 0 ? cardWidth * COMMIT_RATIO : FALLBACK_COMMIT_PX;
  const farEnough = absDx >= threshold;
  const fastFlick = absDx >= FLICK_MIN_PX && elapsedMs > 0 && absDx / elapsedMs >= FLICK_VELOCITY;
  return farEnough || fastFlick ? dir : 0;
}

/** True if any ancestor between `target` and `boundary` (exclusive) scrolls horizontally. */
export function hasHorizontalScroller(target: Element, boundary: Element | null): boolean {
  let el: Element | null = target;
  while (el && el !== boundary) {
    const style = getComputedStyle(el);
    if ((style.overflowX === "auto" || style.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

/** True if a swipe should not start from `target` (text field, horizontal scroller, or an open popup/menu other than one holding `boundary`). */
export function isIgnoredTarget(target: EventTarget | null, boundary: Element | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest(TEXT_FIELD_SELECTOR)) return true;
  // A popup that holds the swiped card (the tracker panel is a dialog) doesn't block it; any other open popup does.
  for (const popup of target.ownerDocument.querySelectorAll(OPEN_POPUP_SELECTOR)) {
    if (!boundary || !popup.contains(boundary)) return true;
  }
  if (hasHorizontalScroller(target, boundary)) return true;
  return false;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
    : false;
}

/**
 * Enables touch-only horizontal swiping between `tabs` on `cardRef`, sliding `slideRef` with the finger.
 * Inactive when `enabled` is false (desktop layout).
 */
export function useSwipeTabs<T extends string>({
  enabled,
  cardRef,
  slideRef,
  tabs,
  activeTab,
  onSelect,
}: {
  enabled: boolean;
  cardRef: RefObject<HTMLDivElement | null>;
  slideRef: RefObject<HTMLDivElement | null>;
  tabs: readonly T[];
  activeTab: T;
  onSelect: (tab: T) => void;
}): void {
  const latest = useRef({ tabs, activeTab, onSelect });
  latest.current = { tabs, activeTab, onSelect };

  useEffect(() => {
    const card = cardRef.current;
    const slide = slideRef.current;
    if (!enabled || !card || !slide) return;

    let pointerId: number | null = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lock: SwipeLock = null;
    let suppressClick = false;
    let suppressTimer: ReturnType<typeof setTimeout> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let rafId: number | null = null;

    const clearSuppressSoon = () => {
      if (suppressTimer !== null) clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => {
        suppressTimer = null;
        suppressClick = false;
      }, 0);
    };

    const clearAnim = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (suppressTimer !== null) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const resetTransform = () => {
      slide.style.transition = "";
      slide.style.transform = "";
    };

    const snapBack = () => {
      if (prefersReducedMotion()) {
        resetTransform();
        return;
      }
      slide.style.transition = `transform ${SNAP_BACK_MS}ms ease-out`;
      slide.style.transform = "translateX(0px)";
      timer = setTimeout(() => {
        timer = null;
        resetTransform();
      }, SNAP_BACK_MS);
    };

    const finishPointer = () => {
      pointerId = null;
      lock = null;
      if (suppressClick) clearSuppressSoon();
    };

    const onPointerDown = (e: PointerEvent) => {
      suppressClick = false;
      if (e.pointerType !== "touch") return;
      // Second finger: abort any in-progress swipe and snap back.
      if (pointerId !== null) {
        if (lock === "horizontal") snapBack();
        finishPointer();
        return;
      }
      if (isNearEdge(e.clientX, window.innerWidth)) return;
      if (isIgnoredTarget(e.target, card)) return;

      clearAnim();
      resetTransform();
      pointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startTime = e.timeStamp || performance.now();
      lock = null;
      suppressClick = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (lock === null) {
        lock = decideLock(dx, dy);
        if (lock === "vertical") {
          finishPointer();
          return;
        }
        if (lock === null) return;
        suppressClick = true;
      }

      if (prefersReducedMotion()) return;
      const { tabs: list, activeTab: current } = latest.current;
      const hasPrev = adjacentTab(list, current, -1) !== null;
      const hasNext = adjacentTab(list, current, 1) !== null;
      slide.style.transition = "none";
      slide.style.transform = `translateX(${dragOffset(dx, hasPrev, hasNext)}px)`;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const wasHorizontal = lock === "horizontal";
      const dx = e.clientX - startX;
      const elapsedMs = Math.max(1, (e.timeStamp || performance.now()) - startTime);
      finishPointer();

      if (!wasHorizontal) return;

      const { tabs: list, activeTab: current, onSelect: select } = latest.current;
      const hasPrev = adjacentTab(list, current, -1) !== null;
      const hasNext = adjacentTab(list, current, 1) !== null;
      const dir = decideSwipe({
        dx,
        elapsedMs,
        cardWidth: card.getBoundingClientRect().width,
        hasPrev,
        hasNext,
      });

      if (dir === 0) {
        snapBack();
        return;
      }

      const next = adjacentTab(list, current, dir);
      if (!next) {
        snapBack();
        return;
      }

      if (prefersReducedMotion()) {
        resetTransform();
        select(next);
        return;
      }

      const outX = dir === 1 ? "-100%" : "100%";
      const inX = dir === 1 ? "100%" : "-100%";
      slide.style.transition = `transform ${SLIDE_OUT_MS}ms ease-in`;
      slide.style.transform = `translateX(${outX})`;
      timer = setTimeout(() => {
        timer = null;
        select(next);
        slide.style.transition = "none";
        slide.style.transform = `translateX(${inX})`;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          // Force style flush so the browser transitions from `inX` to `0`.
          void slide.offsetWidth;
          slide.style.transition = `transform ${SLIDE_IN_MS}ms ease-out`;
          slide.style.transform = "translateX(0px)";
          timer = setTimeout(() => {
            timer = null;
            resetTransform();
          }, SLIDE_IN_MS);
        });
      }, SLIDE_OUT_MS);
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      if (lock === "horizontal") snapBack();
      finishPointer();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    card.addEventListener("pointerdown", onPointerDown);
    card.addEventListener("click", onClickCapture, true);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);

    return () => {
      clearAnim();
      resetTransform();
      card.removeEventListener("pointerdown", onPointerDown);
      card.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
    };
  }, [enabled, cardRef, slideRef]);
}
