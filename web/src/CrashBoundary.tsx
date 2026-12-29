// The last line of defence against a blank page. Without an error boundary React unmounts the whole app when a render
// throws, which on a phone looks like a white screen with no way out but a manual reload.
//
// The usual cause is a deploy: a tab left open keeps the old code, and the first time it needs a chunk it hasn't loaded
// yet (the game screen on Resume, the Pixi renderer, the game text) that file's old hashed name is gone from the server,
// so the dynamic import rejects and `lazy` throws. The old code can also crash on a new server's view after a
// reconnect. Either way the page can't recover in place (a failed module import stays failed for the document), so the
// boundary reloads once by itself, and otherwise shows a message with a Reload button.

import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "i18next";
import { clientLooksStale } from "./buildCheck.ts";
import { SystemPanel } from "./SystemPanel.tsx";

/** Where the time of the last automatic reload is kept, so a page that crashes again right away doesn't loop. */
const RELOAD_KEY = "mush2.crashReloadAt";
/** An automatic reload happens at most once in this long; after that the player gets the button. */
export const AUTO_RELOAD_COOLDOWN_MS = 60_000;

/** Whether `error` is a failed chunk load (the browsers' wordings, and Vite's CSS preload failure). */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(message);
}

/** Whether to reload by itself: the tab looks out of date and it hasn't just done so. */
export function shouldAutoReload(error: unknown, stale: boolean, lastReloadAt: number | null, now: number): boolean {
  if (!isChunkLoadError(error) && !stale) return false;
  return lastReloadAt === null || now - lastReloadAt >= AUTO_RELOAD_COOLDOWN_MS;
}

function readLastReload(): number | null {
  try {
    const raw = sessionStorage.getItem(RELOAD_KEY);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
}

function markReload(now: number): boolean {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(now));
    return true;
  } catch {
    // Without storage there's no loop guard, so don't reload by itself.
    return false;
  }
}

/** Reloads the page unless an automatic reload happened in the last `AUTO_RELOAD_COOLDOWN_MS`; returns whether it did. */
export function reloadOnce(reason: string): boolean {
  const now = Date.now();
  const last = readLastReload();
  if (last !== null && now - last < AUTO_RELOAD_COOLDOWN_MS) return false;
  if (!markReload(now)) return false;
  console.info(`[crash] reloading to pick up the current build: ${reason}`);
  location.reload();
  return true;
}

export class CrashBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("[crash] the page crashed", error, info.componentStack);
    if (shouldAutoReload(error, clientLooksStale(), readLastReload(), Date.now())) reloadOnce("the page crashed");
  }

  override render() {
    if (this.state.error === null) return this.props.children;
    return (
      <SystemPanel>
        <p role="alert">{i18n.t(($) => $.update.crashed)}</p>
        <button type="button" onClick={() => location.reload()}>
          {i18n.t(($) => $.update.reload)}
        </button>
      </SystemPanel>
    );
  }
}
