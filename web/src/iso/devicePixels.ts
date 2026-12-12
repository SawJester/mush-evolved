// Whole device pixels for the room's art at any devicePixelRatio (#696). On a fractional ratio (125% or 150% OS
// scaling, browser zoom) the room is drawn as if the ratio were the whole number below it: at 125%, one art pixel is
// one device pixel at the 1x step, so the room comes out 20% smaller than 1.25 CSS-scaled device pixels would make it,
// and every art pixel is the same size. A whole ratio (100%, 200%) is unchanged.

import { useSyncExternalStore } from "react";

/** Device pixels per art pixel at the 1x zoom step: the ratio rounded down, at least 1. */
export const pixelBase = (dpr: number): number => Math.max(1, Math.floor(dpr + 1e-3));

/** The CSS scale for a zoom step (`ZOOM_STEPS`), so each art pixel is `step * pixelBase` device pixels. */
export const cssZoom = (step: number, dpr: number): number => (step * pixelBase(dpr)) / dpr;

const ratio = (): number => (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);

/** Calls `onChange` whenever devicePixelRatio changes (a move to another monitor, browser zoom). */
export function subscribeDevicePixelRatio(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  let query: MediaQueryList | null = null;
  const changed = () => {
    query?.removeEventListener("change", changed);
    listen();
    onChange();
  };
  // A resolution query matches only the ratio it names, so it reports one change and is replaced.
  const listen = () => {
    query = window.matchMedia(`(resolution: ${ratio()}dppx)`);
    query.addEventListener("change", changed);
  };
  listen();
  return () => query?.removeEventListener("change", changed);
}

/** The current devicePixelRatio, re-rendering when it changes. */
export function useDevicePixelRatio(): number {
  return useSyncExternalStore(subscribeDevicePixelRatio, ratio, () => 1);
}
