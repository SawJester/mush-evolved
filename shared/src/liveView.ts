// Client-side state machine for applying live `view` and `viewDiff` server messages (#338).
// Kept pure in shared so both the web client and server test harness share the exact apply/resync logic.

import type { GameServerMessage, ViewMeta } from "./protocol.ts";
import type { PlayerView } from "./types.ts";
import { applyDiff } from "./viewDiff.ts";

export type LiveViewMessage = Extract<GameServerMessage, { type: "view" | "viewDiff" }>;

export interface LiveViewState {
  view: PlayerView | null;
  seq: number | null;
  /** True after requesting a resync following a gap or apply error; cleared when the next full `view` lands. */
  resyncing: boolean;
}

export const INITIAL_LIVE_VIEW: LiveViewState = { view: null, seq: null, resyncing: false };

export type LiveViewResult =
  | { kind: "view"; state: LiveViewState; view: PlayerView; meta: ViewMeta }
  | { kind: "resync"; state: LiveViewState }
  | { kind: "ignore"; state: LiveViewState };

/**
 * Applies a live `view` or `viewDiff` message to `current`.
 * - Full `view`: replaces the baseline (passing through `share` if supplied) and clears any pending resync.
 * - `viewDiff`: applies onto `current.view` when `current.seq === msg.base`; on any gap or apply error, asks the
 *   caller to send `{ type: "resync" }` once and ignores further diffs until the full `view` arrives.
 */
export function applyLiveView(
  current: LiveViewState,
  msg: LiveViewMessage,
  share?: (prev: PlayerView | null, next: PlayerView) => PlayerView,
): LiveViewResult {
  const meta: ViewMeta = {
    cheatsAllowed: msg.cheatsAllowed,
    botSpawning: msg.botSpawning,
    now: msg.now,
    nextCycleAt: msg.nextCycleAt,
    botsPaused: msg.botsPaused,
  };
  if (msg.type === "view") {
    const view = share ? share(current.view, msg.view) : msg.view;
    return { kind: "view", state: { view, seq: msg.seq, resyncing: false }, view, meta };
  }
  if (current.view === null || current.seq !== msg.base) {
    if (current.resyncing) return { kind: "ignore", state: current };
    return { kind: "resync", state: { ...current, resyncing: true } };
  }
  try {
    const next = applyDiff(current.view, msg.diff) as PlayerView;
    return { kind: "view", state: { view: next, seq: msg.seq, resyncing: false }, view: next, meta };
  } catch {
    if (current.resyncing) return { kind: "ignore", state: current };
    return { kind: "resync", state: { ...current, resyncing: true } };
  }
}

/** Resets sequence tracking on disconnect while keeping the last rendered view on screen until reconnect. */
export function resetLiveViewOnClose(current: LiveViewState): LiveViewState {
  return { view: current.view, seq: null, resyncing: false };
}
