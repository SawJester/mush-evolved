// The width of the desktop's iTrackie column (#710), in rem so it follows the UI scale. Until the player picks one it is
// `defaultWidth`, which is never stored, so the iTrackie stays 3:2 (height to width) as the window changes. The room view keeps at least
// ROOM_MIN_REM, whatever the player asked for. Inspect has a fixed width (INSPECT_REM).

export const ITRACKIE_MIN_REM = 20;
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

/** The iTrackie's default shape, width over height. */
export const ITRACKIE_ASPECT = 2 / 3;

/** The width that makes the iTrackie 3:2 (height to width), or as near as the minimums allow, given the grid's `space` and `height` in rem. */
export function defaultWidth(space: number, height: number): number {
  return clampWidth(height * ITRACKIE_ASPECT, space);
}

/** The width the player picked, or null when there is none, it's malformed, or storage is blocked. */
export function loadWidth(key: string): number | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof raw === "number" && Number.isFinite(raw) ? Math.max(raw, ITRACKIE_MIN_REM) : null;
  } catch {
    return null;
  }
}

export function saveWidth(key: string, width: number): void {
  try {
    localStorage.setItem(key, JSON.stringify(width));
  } catch {
    // Full or blocked: the width lasts until reload.
  }
}

/** Forgets the picked width, so the iTrackie is 3:2 again. */
export function clearWidth(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Blocked: nothing was saved.
  }
}
