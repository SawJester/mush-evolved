// Owns a game socket's live `PlayerView` stream (#338): structural sharing (`shareUnchanged` on full views, `applyDiff`
// on diffs), one `{ type: "resync" }` request on a sequence gap or apply failure, and a reconnect fallback if no full
// `view` answers in `RESYNC_TIMEOUT_MS` (for example, if `resync` was dropped by the per-seat rate limit).

import {
  applyLiveView,
  INITIAL_LIVE_VIEW,
  resetLiveViewOnClose,
  type GameClientMessage,
  type LiveViewMessage,
  type PlayerView,
  type ViewMeta,
} from "@mush2/shared";
import { shareUnchanged } from "./shareView.ts";

/** How long a `resync` waits for a full `view` before reconnecting the socket. */
export const RESYNC_TIMEOUT_MS = 5_000;

export interface LiveViewClient {
  onMessage(msg: LiveViewMessage): void;
  onClose(): void;
  dispose(): void;
}

export function createLiveViewClient(
  send: (msg: GameClientMessage) => boolean,
  reconnect: () => void,
  onView: (view: PlayerView, meta: ViewMeta) => void,
): LiveViewClient {
  let state = INITIAL_LIVE_VIEW;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  return {
    onMessage(msg) {
      const result = applyLiveView(state, msg, shareUnchanged);
      if (result.kind === "view") {
        clearTimer();
        state = result.state;
        onView(result.view, result.meta);
      } else if (result.kind === "resync") {
        if (!send({ type: "resync" })) {
          reconnect();
          return;
        }
        state = result.state;
        clearTimer();
        timer = setTimeout(() => {
          timer = undefined;
          state = { ...state, resyncing: false };
          reconnect();
        }, RESYNC_TIMEOUT_MS);
      } else {
        state = result.state;
      }
    },
    onClose() {
      clearTimer();
      state = resetLiveViewOnClose(state);
    },
    dispose: clearTimer,
  };
}
