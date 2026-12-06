// How components reach the game socket's transport (#608). `GameScreen` provides its live one; `GameView` wraps its
// tree in `GameTransportScope`, which keeps an outer one and otherwise makes a synchronous stand-in from
// `GameViewProps.send`, so the replay viewer, the design kit and `<GameView send={spy} />` tests need no socket.

import { createContext, type ReactNode, useContext, useMemo, useSyncExternalStore } from "react";
import type { GameClientMessage } from "@mush2/shared";
import { addAckListener, type GameTransport, type WireMessage } from "./gameTransport.ts";
import { newReqId } from "./reqId.ts";

const GameTransportContext = createContext<GameTransport | null>(null);

export const GameTransportProvider = GameTransportContext.Provider;

/** The game's transport. Inside `GameView` there always is one. */
export function useGameTransport(): GameTransport {
  const transport = useContext(GameTransportContext);
  if (!transport) throw new Error("useGameTransport outside GameView"); // i18n-ignore: programmer error
  return transport;
}

/**
 * A transport over a plain `send`: every send "goes out" at once (none when there is no `send`, a read-only view), and
 * a request carries its `reqId` to `send`. A request that went out counts as acked at once (#589), so a form waiting
 * for its ack closes as it did before acks.
 */
export function sendTransport(send: ((msg: GameClientMessage) => void) | undefined): GameTransport {
  const ackListeners = new Map<string, Set<(error: string | undefined) => void>>();
  const out = (msg: WireMessage) => {
    if (!send) return false;
    send(msg);
    return true;
  };
  return {
    send: out,
    request(msg, reqId = newReqId()) {
      if (!out({ ...msg, reqId })) return false;
      for (const fn of [...(ackListeners.get(reqId) ?? [])]) fn(undefined);
      return true;
    },
    isOpen: () => !!send,
    subscribe: () => () => {},
    onAck: (reqId, fn) => addAckListener(ackListeners, reqId, fn),
  };
}

const alwaysOpen = () => true;
const noSubscribe = () => () => {};

/**
 * Whether the game socket is open now, redrawing when it opens or closes (#609). True outside any transport (the design
 * kit's bare components), so nothing there reads as disconnected.
 */
export function useConnected(): boolean {
  const transport = useContext(GameTransportContext);
  return useSyncExternalStore(transport?.subscribe ?? noSubscribe, transport?.isOpen ?? alwaysOpen);
}

/** The outer transport, or a stand-in over `send` when there is none (what `GameTransportScope` provides). */
export function useScopedTransport(send: ((msg: GameClientMessage) => void) | undefined): GameTransport {
  const outer = useContext(GameTransportContext);
  const fallback = useMemo(() => (outer ? null : sendTransport(send)), [outer, send]);
  return outer ?? fallback!;
}

/** Keeps an outer transport, or provides one over `send`. */
export function GameTransportScope({ send, children }: { send: ((msg: GameClientMessage) => void) | undefined; children: ReactNode }) {
  return <GameTransportProvider value={useScopedTransport(send)}>{children}</GameTransportProvider>;
}
