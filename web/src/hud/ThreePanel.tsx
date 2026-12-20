// The desktop's three columns, Inspect | room view | iTrackie (#710), shared by the game (GameView) and the design kit
// (GameFrame). On desktop a handle over the right gap widens the iTrackie (width and limits in panelWidths.ts); Inspect
// has a fixed width and the room view takes what is left. On phones (responsive.css) one column shows at a time and
// there is no handle.

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMobile } from "../useMobile.ts";
import type { MobilePanel } from "./BottomNav.tsx";
import { clampWidth, DEFAULT_ITRACKIE_REM, ITRACKIE_MIN_REM, loadWidth, maxWidth, saveWidth } from "./panelWidths.ts";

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
  const [wanted, setWanted] = useState(() => (storageKey ? loadWidth(storageKey) : DEFAULT_ITRACKIE_REM));
  // The grid's width less its gaps, in rem; unknown until measured.
  const [space, setSpace] = useState(Infinity);

  useLayoutEffect(() => {
    const el = grid.current;
    if (!el || mobile) return;
    const measure = () => {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      setSpace((el.clientWidth - 2 * gap) / remPx());
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [mobile]);

  // The saved wish is kept as asked; only the drawn width is clamped, so a window made bigger again brings it back.
  const shown = clampWidth(wanted, space);
  const set = (w: number, save: boolean) => {
    const next = clampWidth(w, space);
    setWanted(next);
    if (save && storageKey) saveWidth(storageKey, next);
  };

  const style = { "--itrackie-w": `${shown}rem` } as CSSProperties;
  return (
    <div className="three-panel" data-panel={panel} ref={grid} style={mobile ? undefined : style}>
      <div className="left-column">{left}</div>
      <div className="world">{children}</div>
      {right}
      {!mobile && <Resizer shown={shown} space={space} onChange={set} />}
    </div>
  );
}

const STEP_REM = 1;
const BIG_STEP_REM = 4;

function Resizer({ shown, space, onChange }: { shown: number; space: number; onChange: (w: number, save: boolean) => void }) {
  const { t } = useTranslation();
  const drag = useRef<{ x: number; start: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  // The iTrackie grows leftwards.
  const widthFor = (e: PointerEvent) => (drag.current ? drag.current.start - (e.clientX - drag.current.x) / remPx() : shown);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, start: shown };
    setDragging(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag.current) onChange(widthFor(e), false);
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onChange(widthFor(e), true);
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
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
      onDoubleClick={() => onChange(DEFAULT_ITRACKIE_REM, true)}
      onKeyDown={onKeyDown}
    />
  );
}
