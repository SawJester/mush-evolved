// Chat export on the client (#701): the channel asked for and the transcript the server sent back, in one request.
// GameScreen owns it (it owns the socket), as it does chat search; a view with no socket (a replay) gets none, so the
// ⋯ menus leave Export out (replay export waits for #606).

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { ChannelId, ChatLine, GameClientMessage, GameServerMessage } from "@mush2/shared";

/** The open export: waiting for the server, failed (with an error code to translate), or ready to print. */
export type ChatExportState =
  | { status: "loading"; channel: ChannelId; name: string }
  | { status: "failed"; channel: ChannelId; name: string; error: string }
  | { status: "ready"; channel: ChannelId; name: string; messages: readonly ChatLine[]; at: number };

export interface ChatExport {
  state: ChatExportState | null;
  /** Asks for `channel`'s transcript; `name` is the channel's name for the transcript's header. */
  request: (channel: ChannelId, name: string) => void;
  close: () => void;
}

/** The client-side code for a request that never left: the socket is down. */
export const EXPORT_OFFLINE = "offline";
/** The server's refusals the export view shows itself (rather than as a toast). */
const EXPORT_REFUSALS = new Set(["chat_export_unavailable", "too_many_exports"]);

const ChatExportContext = createContext<ChatExport | null>(null);

/** The export, or null in a view with no socket. */
export const useChatExport = (): ChatExport | null => useContext(ChatExportContext);

/**
 * The export state and the handler for the server's answers. `handle` returns false for a message it doesn't take, so
 * GameScreen can pass it on; the export's own refusals are taken while one is waiting, and shown in the export view.
 */
export function useChatExportClient(send: (msg: GameClientMessage) => boolean) {
  const [state, setState] = useState<ChatExportState | null>(null);
  // The export waiting for an answer, read by `handle` without waiting for a render: anything else is stale.
  const waiting = useRef<{ channel: ChannelId; name: string } | null>(null);

  const request = useCallback(
    (channel: ChannelId, name: string) => {
      const sent = send({ type: "chatExport", channel });
      waiting.current = sent ? { channel, name } : null;
      setState(sent ? { status: "loading", channel, name } : { status: "failed", channel, name, error: EXPORT_OFFLINE });
    },
    [send],
  );

  const close = useCallback(() => {
    waiting.current = null;
    setState(null);
  }, []);

  const handle = useCallback((msg: GameServerMessage): boolean => {
    const asked = waiting.current;
    if (msg.type === "chatExport") {
      if (asked && msg.channel === asked.channel) {
        waiting.current = null;
        setState({ status: "ready", ...asked, messages: msg.messages, at: Date.now() });
      }
      return true;
    }
    if (msg.type === "error" && EXPORT_REFUSALS.has(msg.message) && asked) {
      waiting.current = null;
      setState({ status: "failed", ...asked, error: msg.message });
      return true;
    }
    return false;
  }, []);

  // The answer died with the socket: say so instead of waiting forever.
  const disconnected = useCallback(() => {
    const asked = waiting.current;
    if (!asked) return;
    waiting.current = null;
    setState({ status: "failed", ...asked, error: EXPORT_OFFLINE });
  }, []);

  const value = useMemo<ChatExport>(() => ({ state, request, close }), [state, request, close]);
  return { value, handle, disconnected };
}

export function ChatExportProvider({ value, children }: { value: ChatExport; children: ReactNode }) {
  return <ChatExportContext.Provider value={value}>{children}</ChatExportContext.Provider>;
}
