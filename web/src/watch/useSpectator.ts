// A spectator's connection to a running ship (#846): the socket of server/src/spectatorFeed.ts, held as one state the
// page draws. The feed sends its status first, then a full view while there is something to watch, then the changes.
//
// The server drops whatever arrives before it has let the socket in (it checks the session first), so nothing is sent
// until its first `spectator` message: `send` answers false, and a chat page asked for meanwhile stays wanted.

import { type GameClientMessage, type GameServerMessage, type PlayerView, SPECTATE_CLOSE, type SpectateRefusal, type SpectatorStatus, TOO_MANY_SOCKETS_CLOSE } from "@mush2/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CLIENT_BUILD, createBuildGate } from "../buildCheck.ts";
import { type ChatPages, useChatPageCache } from "../chatPages.tsx";
import { reloadOnce } from "../CrashBoundary.tsx";
import { createGameTransport, type GameTransport, type OwnedGameTransport } from "../gameTransport.ts";
import type { ServerClock } from "../hud/serverClock.ts";
import { createLiveViewClient } from "../liveViewClient.ts";
import { spectatorSocket } from "../net.ts";
import { refusalText } from "../reliableSubmit.ts";
import { showError } from "../Toasts.tsx";

/** Why the ship can't be watched: the server's reason, or too many connections from this address. */
export type WatchRefusal = SpectateRefusal | "too_many_connections";

export type SpectatorState =
  | { status: "connecting" }
  | { status: "waiting"; why: Exclude<SpectatorStatus, "watching">; delayMs: number }
  | {
      status: "watching";
      view: PlayerView;
      /** The camera has just moved to another room: everyone is put in place, nobody walks there. */
      snap: boolean;
      /** The delayed clock, so countdowns and action bars run on the ship's time as shown. */
      clock: ServerClock;
      nextCycleAt: number | null;
      delayMs: number;
    }
  | { status: "refused"; why: WatchRefusal };

/** Every `SpectateRefusal`, so a reason this build doesn't know reads as a failure. */
const REFUSALS: Record<SpectateRefusal, true> = { sign_in_required: true, site_banned: true, aboard: true, ended: true, stopped: true, full: true, unavailable: true };

/** What a closed socket means, or null for one that was only lost (it reconnects by itself). */
export function refusalOf(code: number, reason: string): WatchRefusal | null {
  if (code === TOO_MANY_SOCKETS_CLOSE) return "too_many_connections";
  if (code === SPECTATE_CLOSE) return Object.hasOwn(REFUSALS, reason) ? (reason as SpectateRefusal) : "unavailable";
  // 4001 = the ship was retired. 4002 = this build of the server can't load it.
  if (code === 4001) return "stopped";
  if (code === 4002) return "unavailable";
  return null;
}

export interface Spectator {
  state: SpectatorState;
  chatPages: ChatPages;
  /** For the "Reconnecting…" pill. */
  transport: GameTransport;
  /** Connects again after a refusal. */
  retry: () => void;
}

export function useSpectator(roomId: string): Spectator {
  const [state, setState] = useState<SpectatorState>({ status: "connecting" });
  const [attempt, setAttempt] = useState(0);
  const socketRef = useRef<OwnedGameTransport | null>(null);
  const admitted = useRef(false);
  const listeners = useRef(new Set<() => void>());
  const send = useCallback((msg: GameClientMessage) => admitted.current && (socketRef.current?.send(msg) ?? false), []);
  const { value: chatPages, handle: handleChatPages, opened: chatPagesOpened, closed: chatPagesClosed, reset: chatPagesReset } = useChatPageCache(send);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is a trigger: Try again opens a new socket.
  useEffect(() => {
    setState({ status: "connecting" });
    const socket = spectatorSocket(roomId);
    const live = createGameTransport(socket);
    socketRef.current = live;
    const connectionChanged = () => {
      for (const fn of [...listeners.current]) fn();
    };
    live.subscribe(connectionChanged);
    const buildGate = createBuildGate(CLIENT_BUILD, live.reconnect, () => reloadOnce("the server's build never matched"));
    let delayMs = 0;
    const views = createLiveViewClient(send, live.reconnect, (view, meta) => {
      const offset = meta.now - Date.now();
      setState((prev) => {
        const shown = prev.status === "watching" ? prev : null;
        const clock = shown && "offset" in shown.clock && Math.abs(shown.clock.offset - offset) < 50 ? shown.clock : { offset };
        return { status: "watching", view, snap: shown?.view.you.room !== view.you.room, clock, nextCycleAt: meta.nextCycleAt, delayMs };
      });
    });
    socket.addEventListener("open", () => buildGate.onOpen());
    socket.addEventListener("message", (e: MessageEvent<string>) => {
      const msg = JSON.parse(e.data) as GameServerMessage;
      if (msg.type === "build") buildGate.onBuild(msg.version);
      else if (msg.type === "spectator") {
        delayMs = msg.delayMs;
        const { status } = msg;
        // The full view follows "watching"; until then what is on screen stays (a reconnect).
        if (status !== "watching") setState({ status: "waiting", why: status, delayMs });
        if (!admitted.current) {
          admitted.current = true;
          chatPagesOpened();
        }
      } else if (msg.type === "view" || msg.type === "viewDiff") {
        if (buildGate.acceptView()) views.onMessage(msg);
      } else if (handleChatPages(msg)) {
        // A fetched page (chatPages.tsx).
      } else if (msg.type === "error" && msg.message !== "chat_page_unavailable" && msg.message !== "too_many_messages") {
        // A page refused shows in its feed, with Try again.
        showError(refusalText(msg.message));
      }
    });
    socket.addEventListener("close", (e: CloseEvent) => {
      admitted.current = false;
      views.onClose();
      chatPagesClosed();
      const why = refusalOf(e.code, e.reason);
      if (why === null) return;
      // Final until the user tries again: no reconnecting.
      socket.close();
      setState({ status: "refused", why });
    });
    return () => {
      admitted.current = false;
      buildGate.dispose();
      views.dispose();
      live.dispose();
      if (socketRef.current === live) socketRef.current = null;
      socket.close();
      chatPagesClosed();
      chatPagesReset();
      connectionChanged();
    };
  }, [roomId, attempt, send, handleChatPages, chatPagesOpened, chatPagesClosed, chatPagesReset]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const transport = useMemo<GameTransport>(
    () => ({
      send,
      // Nothing a spectator may send is acked.
      request: () => false,
      isOpen: () => socketRef.current?.isOpen() ?? false,
      subscribe(fn) {
        listeners.current.add(fn);
        return () => listeners.current.delete(fn);
      },
      onAck: () => () => {},
    }),
    [send],
  );
  return { state, chatPages, transport, retry };
}
