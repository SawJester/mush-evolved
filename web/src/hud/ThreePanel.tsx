// The desktop's three columns, Inspect | room view | iTrackie (#710), shared by the game (GameView) and the design kit
// (GameFrame). On desktop the iTrackie is as wide as makes the room view square until the player drags the handle over
// the right gap (widths and limits in panelWidths.ts); Inspect has a fixed width and the room view takes what is left.
// On phones (responsive.css) one column shows at a time and there is no handle.

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMobile } from "../useMobile.ts";
import type { MobilePanel } from "./BottomNav.tsx";
import { clampWidth, clearWidth, ITRACKIE_MIN_REM, loadWidth, maxWidth, saveWidth, squareWidth } from "./panelWidths.ts";

/** The handle's class; GameView's outside-click reset skips it, so dragging keeps the Inspect selection. */
export const RESIZER_CLASS = "panel-resizer";

const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

/**
 * `left` fills `.left-column` and `children` fill `.world`; `right` is the iTrackie (`.itrackie`), a direct grid child.
 * With `storageKey` the width is saved in localStorage under it; without, it lasts only while mounted.
 */
export function ThreePanel({ panel, left, right, children, storageKey }: { panel: MobilePanel; left: ReactNode; right: ReactNode; children: ReactNode; storageKey?: string }) {
  const mobile = useMobile();
  const grid = useRef<HTMLDivElement>(null);
  // The width the player picked; null keeps the room view square.
  const [wanted, setWanted] = useState(() => (storageKey ? loadWidth(storageKey) : null));
  // The grid's width less its gaps, and its height, in rem; unknown until measured (before the first paint).
  const [space, setSpace] = useState(Infinity);
  const [height, setHeight] = useState(Infinity);

  useLayoutEffect(() => {
    const el = grid.current;
    if (!el || mobile) return;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      const rem = remPx();
      setSpace((el.clientWidth - 2 * gap) / rem);
      setHeight(el.clientHeight / rem);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mobile]);

  // The saved wish is kept as asked; only the drawn width is clamped, so a window made bigger again brings it back.
  const measured = Number.isFinite(space) && Number.isFinite(height);
  const square = measured ? squareWidth(space, height) : ITRACKIE_MIN_REM;
  const shown = wanted === null ? square : clampWidth(wanted, space);
  const set = (w: number, save: boolean) => {
    const next = clampWidth(w, space);
    setWanted(next);
    if (save && storageKey) saveWidth(storageKey, next);
  };
  const reset = () => {
    setWanted(null);
    if (storageKey) clearWidth(storageKey);
  };

  const style = { "--itrackie-w": `${shown}rem` } as CSSProperties;
  return (
    <div className="three-panel" data-panel={panel} ref={grid} style={mobile ? undefined : style}>
      <div className="left-column">{left}</div>
      <div className="world">{children}</div>
      {right}
      {!mobile && <Resizer shown={shown} space={space} onChange={set} onReset={reset} />}
    </div>
  );
}

const STEP_REM = 1;
const BIG_STEP_REM = 4;
/** How far the pointer must move, in px, before a press on the handle is a drag. */
const DRAG_THRESHOLD_PX = 3;
/** Two taps within this time go back to the square room view. */
const DOUBLE_TAP_MS = 500;

interface ResizerProps {
  shown: number;
  space: number;
  onChange: (w: number, save: boolean) => void;
  onReset: () => void;
}

function Resizer({ shown, space, onChange, onReset }: ResizerProps) {
  const { t } = useTranslation();
  const drag = useRef<{ x: number; start: number; moved: boolean } | null>(null);
  // When the last press without a drag ended. Taps are counted here since touch has no reliable `dblclick`.
  const lastTap = useRef(-Infinity);
  const [dragging, setDragging] = useState(false);
  // The iTrackie grows leftwards.
  const widthFor = (e: PointerEvent) => (drag.current ? drag.current.start - (e.clientX - drag.current.x) / remPx() : shown);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: shown, moved: false };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const distance = Math.abs(e.clientX - drag.current.x);
    if (distance >= DRAG_THRESHOLD_PX) drag.current.moved = true;
    if (drag.current.moved) onChange(widthFor(e), false);
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const { moved } = drag.current;
    // A click without a drag picks nothing, so the room view stays square.
    if (moved) onChange(widthFor(e), true);
    drag.current = null;
    setDragging(false);
    if (moved || e.type === "pointercancel") lastTap.current = -Infinity;
    else tapped(e.timeStamp);
  };
  const tapped = (at: number) => {
    const isSecond = at - lastTap.current <= DOUBLE_TAP_MS;
    lastTap.current = isSecond ? -Infinity : at;
    if (isSecond) onReset();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onReset();
      return;
    }
    const step = e.shiftKey ? BIG_STEP_REM : STEP_REM;
    const keys: Partial<Record<string, number>> = {
      ArrowRight: shown - step,
      ArrowLeft: shown + step,
      Home: ITRACKIE_MIN_REM,
      End: Infinity,
    };
    const w = keys[e.key];
    if (w === undefined) return;
    e.preventDefault();
    onChange(w, true);
  };

  const px = (rem: number) => Math.round(rem * remPx());
  const max = Number.isFinite(space) ? maxWidth(space) : shown;
  return (
    <div
      className={RESIZER_CLASS}
      data-dragging={dragging || undefined}
      role="separator"
      aria-orientation="vertical"
      aria-label={t(($) => $.nav.itrackieWidth)}
      aria-valuenow={px(shown)}
      aria-valuemin={px(ITRACKIE_MIN_REM)}
      aria-valuemax={px(max)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
    />
  );
}
