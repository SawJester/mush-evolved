// The room view's zoom step, remembered per device in localStorage, like `fogDepth.ts`. Until the player picks one it is
// `defaultRoomZoom`, which is never stored, so a later change of screen or of the default still applies.

import { useState } from "react";
import { defaultRoomZoom, ZOOM_STEPS } from "./hud/ZoomControls.tsx";

const KEY = "mush2.roomZoom";

/** The stored zoom step, or undefined when there is none or it isn't one of today's steps. */
export function parseRoomZoom(stored: string | null): number | undefined {
  return ZOOM_STEPS.find((step) => String(step) === stored);
}

export function loadRoomZoom(): number {
  try {
    return parseRoomZoom(localStorage.getItem(KEY)) ?? defaultRoomZoom();
  } catch {
    return defaultRoomZoom(); // storage blocked: the default
  }
}

export function saveRoomZoom(zoom: number): void {
  try {
    localStorage.setItem(KEY, String(zoom));
  } catch {
    // storage blocked: the choice lasts until the page reloads
  }
}

/** The room view's zoom, and a stable setter for the player's own choice, which also remembers it. */
export function useRoomZoom(): [number, (zoom: number) => void] {
  const [zoom, setZoom] = useState(loadRoomZoom);
  const [choose] = useState(() => (next: number) => {
    setZoom(next);
    saveRoomZoom(next);
  });
  return [zoom, choose];
}
