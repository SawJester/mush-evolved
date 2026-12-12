// Pixel-exact DOM HUD art at fractional devicePixelRatio (125%, 150%, browser zoom, #697).
// Sets CSS custom properties on <html> via CSSOM (allowed under `style-src 'self'`), updated whenever
// devicePixelRatio or UI scale changes. At integer DPR (100%, 200%), every variable evaluates to the
// exact same size as before. At fractional DPR, each art pixel snaps to a whole number of device pixels.

import { subscribeDevicePixelRatio } from "./iso/devicePixels.ts";
import { subscribeUiScale } from "./uiScale.ts";

/** Whether `dpr` is effectively a whole number (100%, 200%, 300%, ...). */
export const isIntegerDpr = (dpr: number): boolean => Math.abs(dpr - Math.round(dpr)) < 1e-3;

/**
 * Nearest positive whole number of device pixels per art pixel, rounding exact halves down (1.5 -> 1, 2.5 -> 2)
 * so snapped icons never swell past fixed-size buttons or slots.
 */
export const snapDevicePixels = (target: number): number => Math.max(1, Math.floor(target + 0.5 - 1e-3));

/** Format a CSS number cleanly to 6 decimal places without trailing zeros. */
const fmt = (n: number): string => String(Number(n.toFixed(6)));

/**
 * CSS pixels per art pixel (unitless zoom multiplier) for art drawn at `multiple` CSS px per art px.
 * At integer DPR this returns `multiple` unchanged; at fractional DPR it snaps `multiple * dpr` to
 * a whole number of device pixels.
 */
export function snapArtScale(multiple: number, dpr: number): number {
  if (isIntegerDpr(dpr)) return multiple;
  return snapDevicePixels(multiple * dpr) / dpr;
}

/**
 * Compute all HUD pixel-snapping CSS custom properties for a given `dpr` and `uiZoom`.
 * Pure so unit tests can verify every ratio without a browser.
 */
export function hudPixelVars(dpr: number, uiZoom: number): Record<string, string> {
  const safeDpr = dpr > 0 ? dpr : 1;
  const safeZoom = uiZoom > 0 ? uiZoom : 1;
  const int = isIntegerDpr(safeDpr);

  // Item icons are 50x50 art. At integer DPR, keep the existing rem tile sizes unchanged; at fractional DPR,
  // snap the tile to an exact whole multiple of 50 device pixels near today's size without swelling past the
  // Inspect panel's 3-slot carried row.
  const itemTile = int ? "4.75rem" : `${fmt((50 * Math.max(1, Math.floor((76 / 50) * safeZoom * safeDpr + 0.4))) / safeDpr)}px`;
  const itemTileCompact = int ? "3.25rem" : `${fmt((50 * Math.max(1, Math.floor((52 / 50) * safeZoom * safeDpr + 1e-3))) / safeDpr)}px`;
  const itemTilePhone = int ? "3.5rem" : `${fmt((50 * snapDevicePixels((56 / 50) * safeZoom * safeDpr)) / safeDpr)}px`;
  // Inspect carried row (3 slots in ~245px column): fit without CSS grid shrinking past the snapped size.
  const itemTileCarried = int ? "4.75rem" : `${fmt((50 * Math.max(1, Math.floor((72 / 50) * safeDpr + 1e-3))) / safeDpr)}px`;

  // Phone nameplate bust (16x16 art in a 40px box): 40px at integer DPR, snapped down to a whole multiple of 16 dpx otherwise.
  const avatarPhone = int ? "40px" : `${fmt((16 * Math.max(1, Math.floor(2.5 * safeDpr + 1e-3))) / safeDpr)}px`;

  // Phone minimap cells: 1.5px collapsed, 4px expanded at integer DPR; snapped to whole device pixels at fractional DPR
  // (expanded snaps to a multiple of 5 dpx so 3.2-cell busts are exact multiples of 16 dpx).
  const minimapCellPhone = int ? "1.5px" : `${fmt(snapDevicePixels(1.5 * safeDpr) / safeDpr)}px`;
  const minimapCellPhoneExpanded = int ? "4px" : `${fmt((5 * snapDevicePixels((4 / 5) * safeDpr)) / safeDpr)}px`;

  return {
    "--dpx": `${fmt(1 / safeDpr)}px`,
    "--art-1": fmt(snapArtScale(1, safeDpr)),
    "--art-2": fmt(snapArtScale(2, safeDpr)),
    "--art-3": fmt(snapArtScale(3, safeDpr)),
    "--art-4": fmt(snapArtScale(4, safeDpr)),
    "--ui-art-1": int ? "var(--ui-zoom, 1)" : fmt(snapArtScale(safeZoom, safeDpr)),
    "--ui-art-2": int ? "calc(2 * var(--ui-zoom, 1))" : fmt(snapArtScale(2 * safeZoom, safeDpr)),
    "--item-tile": itemTile,
    "--item-tile-compact": itemTileCompact,
    "--item-tile-phone": itemTilePhone,
    "--item-tile-carried": itemTileCarried,
    "--avatar-phone": avatarPhone,
    "--minimap-cell-phone": minimapCellPhone,
    "--minimap-cell-phone-expanded": minimapCellPhoneExpanded,
    "--glory-icon": int ? "0.875rem" : `${fmt(16 * snapArtScale(safeZoom, safeDpr))}px`,
    "--tab-icon-h": int ? "1.125rem" : "auto",
    "--tab-icon-zoom": int ? "1" : fmt(snapArtScale(safeZoom, safeDpr)),
  };
}

function readUiZoom(root: HTMLElement): number {
  const raw = getComputedStyle(root).getPropertyValue("--ui-zoom").trim();
  const parsed = Number.parseFloat(raw);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  const attr = Number.parseFloat(root.getAttribute("data-ui-scale") ?? "");
  return Number.isFinite(attr) && attr > 0 ? attr / 100 : 1;
}

export function applyHudPixels(): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const root = document.documentElement;
  const dpr = window.devicePixelRatio || 1;
  const uiZoom = readUiZoom(root);
  const vars = hudPixelVars(dpr, uiZoom);
  for (const [key, value] of Object.entries(vars)) {
    if (root.style.getPropertyValue(key) !== value) {
      root.style.setProperty(key, value);
    }
  }
}

if (typeof window !== "undefined") {
  applyHudPixels();
  subscribeDevicePixelRatio(applyHudPixels);
  subscribeUiScale(applyHudPixels);
  window.addEventListener("resize", applyHudPixels);
}
