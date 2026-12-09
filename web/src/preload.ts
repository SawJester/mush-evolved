// What the game needs before the wake-up can play smoothly, fetched while the player is still picking a character:
// the game screen's code, the ship layout, the room renderer's code, and (for Pixi) the star field, made in a worker
// (it takes about 0.1 s). The lobby waits for it before boarding and shows how far along it is.

import { useSyncExternalStore } from "react";
import { ROOM_RENDERER } from "./rendererChoice.ts";

/** The game screen's chunk; App.tsx lazy-loads it from here so both share one request. */
export const loadGameScreen = () => import("./GameScreen.tsx");

let gamePrefetched = false;
/** Warm the GameScreen chunk before navigating to /play (ship hover, Resume); safe to call repeatedly. */
export function prefetchGameScreen(): void {
  if (gamePrefetched) return;
  gamePrefetched = true;
  void loadGameScreen().catch(() => {
    gamePrefetched = false;
  });
}

const loadShipLayout = () => import("./iso/shipLayout.ts").then((m) => m.gameShipLayout());
/** Each step settles (loaded or failed) once; a failure doesn't block boarding, the game just loads it later itself. */
const STEPS: readonly (() => Promise<unknown>)[] =
  ROOM_RENDERER === "pixi"
    ? [
        loadGameScreen,
        loadShipLayout,
        () => import("./iso/pixi/PixiScene.tsx"),
        // The same module PixiScene uses, so the textures it caches are the ones the room draws with. The tiles are
        // made in a worker; only turning them into textures is on the main thread.
        () => import("./iso/pixi/PixiRenderer.ts").then((m) => m.warmSky()),
      ]
    : [loadGameScreen, loadShipLayout];

export interface PreloadProgress {
  done: number;
  total: number;
}

let progress: PreloadProgress = { done: 0, total: STEPS.length };
let all: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Starts the preload, once; returns a promise that settles when every step has. */
export function startPreload(): Promise<void> {
  all ??= Promise.all(
    STEPS.map((step) =>
      step()
        .catch((e: unknown) => console.warn("Preload step failed", e))
        .finally(() => {
          progress = { ...progress, done: progress.done + 1 };
          for (const fn of listeners) fn();
        }),
    ),
  ).then(() => undefined);
  return all;
}

/** How far the preload is, live. */
export function usePreload(): PreloadProgress {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => progress,
  );
}
