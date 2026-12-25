// The "UI scale" option (#485): how big the HUD, panels, dialogs and text are, by scaling the root font size
// (almost every size in the stylesheets is in rem). Pixel art drawn in px, and the room itself, keep their size.
// A per-device preference kept in localStorage, like `fogDepth.ts`; it sets `data-ui-scale` on <html>, which
// base.css turns into a font size (the CSP allows no inline styles). "auto" on the desktop layout picks a step from the
// window's size (`autoStep`) and picks again on resize; on the phone layout it leaves the attribute off, so base.css's
// media queries decide: 125% when at least 480x800 (past any phone in portrait), 112.5% on larger phones (at least
// 405x700), 100% elsewhere.

import { useSyncExternalStore } from "react";

export type UiScale = "auto" | "100" | "125" | "150";

export const UI_SCALES: readonly UiScale[] = ["auto", "100", "125", "150"];

const KEY = "mush2.uiScale";
const listeners = new Set<() => void>();
let current: UiScale = "auto";

export function parseUiScale(v: string | null): UiScale {
  return UI_SCALES.find((s) => s === v) ?? "auto";
}

function load(): UiScale {
  try {
    return parseUiScale(localStorage.getItem(KEY));
  } catch {
    return "auto"; // storage blocked: the default
  }
}

/** Auto's steps, largest first: the smallest window, in CSS pixels, that gets each one. 150% and 112.5% leave the layout
 * at least 1360x675, what the owner's 2560x1440 screen showed at 125% Windows scaling and 150% browser zoom
 * (2026-12-05). 125% leaves less, about 1224x636: the owner prefers it on a 1920x1200 laptop at 125% Windows scaling,
 * a 1536x800 window (2026-12-24). 112.5% is for windows as wide as that but shorter. */
const AUTO_STEPS = [
  { width: 2040, height: 1012, step: "150" },
  { width: 1530, height: 795, step: "125" },
  { width: 1530, height: 760, step: "112.5" },
] as const;

/** The step Auto picks for a window of this many CSS pixels: the largest whose minimum size fits in it, or null below
 * the desktop layout (1024px), where base.css's phone rules apply. */
export function autoStep(width: number, height: number): string | null {
  if (width < 1024) return null;
  return AUTO_STEPS.find((s) => width >= s.width && height >= s.height)?.step ?? "100";
}

function apply(scale: UiScale): void {
  if (typeof document === "undefined") return;
  const value = scale === "auto" ? autoStep(window.innerWidth, window.innerHeight) : scale;
  const root = document.documentElement;
  if (value === null) root.removeAttribute("data-ui-scale");
  else if (root.getAttribute("data-ui-scale") !== value) root.setAttribute("data-ui-scale", value);
}

// Applied on import (main.tsx), before React renders, so the first frame is already at the right size. Below every
// declaration apply() reads, or it throws on load. The root font size never changes the viewport, so the resize
// listener can't feed back on itself; browser zoom shrinks the viewport, so Auto steps down instead of stacking with it.
current = load();
apply(current);
if (typeof window !== "undefined") window.addEventListener("resize", () => current === "auto" && apply(current));

export function setUiScale(scale: UiScale): void {
  current = scale;
  apply(scale);
  try {
    localStorage.setItem(KEY, scale);
  } catch {
    // storage blocked: the choice lasts until the page reloads
  }
  for (const l of listeners) l();
}

export function subscribeUiScale(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useUiScale(): UiScale {
  return useSyncExternalStore(subscribeUiScale, () => current);
}
