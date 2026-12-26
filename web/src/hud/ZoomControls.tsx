// The room view's zoom buttons (+, −) and, while a middle-button drag has the camera pinned, the recenter button: one
// vertical strip in the lower-right corner, over the sack (or the notes button), or in the corner itself when neither is
// there (#727). Its own component, so a view without an inventory (a replay's room camera, #652) keeps it. An open room
// overlay's panel draws over it (inventory.css).

import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Hint, StrokeIcon } from "./IconButton.tsx";

/** The magnifications the room view steps through. */
export const ZOOM_STEPS = [1 / 2, 1, 2];

/** The magnification one step in (1) or out (-1) from `zoom`, or undefined at the end. */
export const stepZoom = (zoom: number, dir: 1 | -1): number | undefined => ZOOM_STEPS[ZOOM_STEPS.indexOf(zoom) + dir];

/** Wide desktop monitors (e.g. 2K/4K), where 1x art is small. */
export const WIDE_ROOM_QUERY = "(min-width: 2000px) and (min-height: 900px)";

/** Starts the room at 2x on wide desktop monitors, 1x elsewhere (including mobile). */
export const defaultRoomZoom = (): number =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(WIDE_ROOM_QUERY).matches ? 2 : 1;

/** The zoom buttons' plus and minus (StrokeIcon); the replay timeline's too. */
export const ZOOM_IN_PATH = "M2 8h12M8 2v12";
export const ZOOM_OUT_PATH = "M2 8h12";

export const ZoomControls = memo(function ZoomControls({
  zoom,
  onZoom,
  onRecenter,
}: {
  zoom: number;
  onZoom: (zoom: number) => void;
  /** Lets the camera follow you again; set only while a middle-button drag has it pinned, so the button shows only then. */
  onRecenter?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  return (
    <div className="zoom-controls icon-strip-vertical">
      {(["in", "out"] as const).map((way) => {
        const next = stepZoom(zoom, way === "in" ? 1 : -1);
        return (
          <Hint key={way} label={`${t(($) => $.zoom[way])} (${way === "in" ? "+" : "−"})`}>
            {/* Hidden from screen readers and out of the Tab order: the + and - keys on the room view do the same. */}
            <button type="button" className="icon-small" aria-hidden="true" tabIndex={-1} aria-label={t(($) => $.zoom[way])} disabled={next === undefined} onClick={() => next && onZoom(next)}>
              <StrokeIcon d={way === "in" ? ZOOM_IN_PATH : ZOOM_OUT_PATH} />
            </button>
          </Hint>
        );
      })}
      {onRecenter && (
        <Hint label={t(($) => $.zoom.recenter)}>
          {/* Free and undone by panning again, so one press, like the zoom buttons. */}
          <button type="button" className="icon-small" aria-label={t(($) => $.zoom.recenter)} onClick={onRecenter}>
            ⌖
          </button>
        </Hint>
      )}
    </div>
  );
});
