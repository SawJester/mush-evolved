// Per-device graphics preferences, kept in localStorage under one JSON object so future options
// (such as render resolution) can join without migrating the key. Never sent to the server.
//
// Star field frame rate (#791):
// - "auto" (default): starts at Balanced on the phone layout (<1024px) or a coarse pointer, Smooth otherwise.
//   While playing, persistent frame drops step it down one level at a time (Smooth -> Balanced -> Battery saver;
//   never to Still). The lowered level is remembered on this device and never raised automatically.
// - "smooth": display refresh rate (no cap).
// - "balanced": ~30 fps on sky-only frames.
// - "saver": ~10 fps on sky-only frames.
// - "still": the stars don't move (same sky behavior as prefers-reduced-motion).

import { useSyncExternalStore } from "react";

export type StarfieldSetting = "auto" | "smooth" | "balanced" | "saver" | "still";
export type StarfieldLevel = "smooth" | "balanced" | "saver" | "still";
export type AutoStarfieldLevel = "smooth" | "balanced" | "saver";

export const STARFIELD_SETTINGS: readonly StarfieldSetting[] = ["auto", "smooth", "balanced", "saver", "still"];

const AUTO_LEVELS: readonly AutoStarfieldLevel[] = ["smooth", "balanced", "saver"];
const KEY = "mush2.graphics";
/** Keep in sync with `MOBILE_QUERY` in useMobile.ts and `@media (max-width: 1023px)` in styles/responsive.css. */
const PHONE_QUERY = "(max-width: 1023px)";
const COARSE_QUERY = "(pointer: coarse)";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

interface StoredGraphics {
  starfield: StarfieldSetting;
  autoLevel?: AutoStarfieldLevel;
  [key: string]: unknown;
}

const listeners = new Set<() => void>();
function notify() {
  for (const l of listeners) l();
}

export function parseStarfieldSetting(v: string | null): StarfieldSetting {
  return STARFIELD_SETTINGS.find((s) => s === v) ?? "auto";
}

function parseAutoLevel(v: unknown): AutoStarfieldLevel | undefined {
  return typeof v === "string" ? AUTO_LEVELS.find((l) => l === v) : undefined;
}

/** Starting level for Auto on this device: Balanced in the phone layout or on a coarse pointer, Smooth otherwise. */
export function defaultAutoStarfield(
  matches: (query: string) => boolean = (q) => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(q).matches,
): AutoStarfieldLevel {
  return matches(PHONE_QUERY) || matches(COARSE_QUERY) ? "balanced" : "smooth";
}

/** The next lower level Auto can step down to, or null at Battery saver (Auto never steps down to Still). */
export function nextAutoStepDown(level: AutoStarfieldLevel): AutoStarfieldLevel | null {
  if (level === "smooth") return "balanced";
  if (level === "balanced") return "saver";
  return null;
}

/** Minimum interval in ms between sky-only draws for `level` (0 = display refresh rate, Infinity = still). */
export function starfieldFrameMs(level: StarfieldLevel): number {
  switch (level) {
    case "smooth":
      return 0;
    case "balanced":
      return 1000 / 30;
    case "saver":
      return 1000 / 10;
    case "still":
      return Infinity;
  }
}

/** The lower of two Auto levels (smooth > balanced > saver). */
function lowerAutoLevel(a: AutoStarfieldLevel, b: AutoStarfieldLevel): AutoStarfieldLevel {
  return AUTO_LEVELS.indexOf(a) >= AUTO_LEVELS.indexOf(b) ? a : b;
}

function load(): StoredGraphics {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { starfield: "auto" };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { starfield: "auto" };
    const obj = parsed as Record<string, unknown>;
    const autoLevel = parseAutoLevel(obj.autoLevel);
    return {
      ...obj,
      starfield: parseStarfieldSetting(typeof obj.starfield === "string" ? obj.starfield : null),
      ...(autoLevel ? { autoLevel } : {}),
    };
  } catch {
    return { starfield: "auto" }; // storage blocked or corrupt: the default
  }
}

function save(next: StoredGraphics): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked: the choice lasts until the page reloads
  }
}

let stored: StoredGraphics = load();

// Re-notify if the layout crosses 1024px or pointer capability changes while Auto is active.
if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
  for (const q of [PHONE_QUERY, COARSE_QUERY]) {
    window.matchMedia(q).addEventListener("change", () => {
      if (stored.starfield === "auto") notify();
    });
  }
}

/** The level Auto would use right now: the lower of the remembered level (if any) and the device's default. */
export function getAutoStarfieldLevel(
  matches?: (query: string) => boolean,
): AutoStarfieldLevel {
  const device = defaultAutoStarfield(matches);
  return stored.autoLevel ? lowerAutoLevel(stored.autoLevel, device) : device;
}

export function getStarfieldSetting(): StarfieldSetting {
  return stored.starfield;
}

/** The effective star field level (before prefers-reduced-motion, which always forces Still). */
export function getEffectiveStarfieldLevel(matches?: (query: string) => boolean): StarfieldLevel {
  return stored.starfield === "auto" ? getAutoStarfieldLevel(matches) : stored.starfield;
}

/**
 * Sets the star field choice. Choosing a manual level leaves any remembered Auto level intact so
 * returning to Auto later resumes from the remembered level rather than raising it.
 */
export function setStarfieldSetting(starfield: StarfieldSetting): void {
  if (stored.starfield === starfield) return;
  stored = { ...stored, starfield };
  save(stored);
  notify();
}

/**
 * Steps Auto down one level and persists it for this device. No-op unless the user is on Auto and
 * not already at Battery saver. Returns the new level, or null if unchanged.
 */
export function stepDownAutoStarfield(matches?: (query: string) => boolean): AutoStarfieldLevel | null {
  if (stored.starfield !== "auto") return null;
  const next = nextAutoStepDown(getAutoStarfieldLevel(matches));
  if (!next) return null;
  stored = { ...stored, autoLevel: next };
  save(stored);
  notify();
  return next;
}

export function subscribeGraphics(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useStarfieldSetting(): StarfieldSetting {
  return useSyncExternalStore(subscribeGraphics, getStarfieldSetting);
}

export function useEffectiveStarfieldLevel(): StarfieldLevel {
  return useSyncExternalStore(subscribeGraphics, () => getEffectiveStarfieldLevel());
}

/** Reloads graphics state from localStorage (for tests). */
export function reloadGraphicsForTests(): void {
  stored = load();
  notify();
}

const reducedQuery = typeof window !== "undefined" && typeof window.matchMedia === "function"
  ? window.matchMedia(REDUCED_MOTION_QUERY)
  : null;

const subscribeReducedMotion = (cb: () => void) => {
  if (!reducedQuery) return () => {};
  reducedQuery.addEventListener("change", cb);
  return () => reducedQuery.removeEventListener("change", cb);
};

/** Whether the OS/browser has `prefers-reduced-motion: reduce` enabled. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, () => reducedQuery?.matches ?? false);
}
