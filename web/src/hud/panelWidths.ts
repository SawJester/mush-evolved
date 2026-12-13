// The width of the desktop's iTrackie column (#710), in rem so it follows the UI scale. Today's width is both the
// default and the minimum; the room view keeps at least ROOM_MIN_REM, whatever the player asked for. Inspect has a fixed
// width (INSPECT_REM).

export const ITRACKIE_MIN_REM = 20;
export const DEFAULT_ITRACKIE_REM = ITRACKIE_MIN_REM;
/** Inspect's fixed width (layout.css's first grid column). */
export const INSPECT_REM = 15;
/** The narrowest the room view (the grid's middle column) may be squeezed by widening the iTrackie. */
export const ROOM_MIN_REM = 20;

/** The widest the iTrackie may be, given `space`: the grid's width less its gaps, in rem. */
export const maxWidth = (space: number): number => Math.max(ITRACKIE_MIN_REM, space - ROOM_MIN_REM - INSPECT_REM);

/**
 * The width to draw (or to keep when dragging): at least the minimum, and no wider than leaves the room view its
 * minimum. Drawing clamps the saved wish without changing it, so making the window bigger again brings the wish back.
 */
export const clampWidth = (w: number, space: number): number => Math.min(Math.max(w, ITRACKIE_MIN_REM), maxWidth(space));

/** The saved width, or the default when there is none, it's malformed, or storage is blocked. */
export function loadWidth(key: string): number {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof raw === "number" && Number.isFinite(raw) ? Math.max(raw, ITRACKIE_MIN_REM) : DEFAULT_ITRACKIE_REM;
  } catch {
    return DEFAULT_ITRACKIE_REM;
  }
}

export function saveWidth(key: string, width: number): void {
  try {
    localStorage.setItem(key, JSON.stringify(width));
  } catch {
    // Full or blocked: the width lasts until reload.
  }
}
