// The chat outbox (#588, part of #585): every chat message from Send until the server acks it, so nothing typed is lost.
// Owned by `GameScreen`, one per seat, over its `GameTransport` (#608); components read one channel's items with
// `useOutbox`, which redraws only that channel.
//
// A message is pending until acked, then gone; or failed, shown inline with Retry and Edit. Delivery:
// - An ack with an error is a refusal: failed with that code, never retried by itself.
// - Verbal room chat (`room:*`) is never resent across a reconnect, since people may have come into the room or left
//   it: it fails when the socket closes, isn't open, or the ack takes over `ROOM_ACK_MS`.
// - iTrackie chat is resent with the same `reqId` each time the socket opens (the server posts it at most once, #587)
//   until `ITRACKIE_DEADLINE_MS` after Send, then fails. The transport's own ack timeout judges a silent socket dead
//   and reconnects it (gameTransport.ts), which is what brings the resend.
// - Retry sends the failed message again with its own `reqId`: a message that landed with only its ack lost is acked
//   again, never posted twice, and a refused one is checked again (refusals aren't remembered).
// - Edit takes the message out; the composer sends the edited text as a new message with a fresh `reqId`.
// An ack without an error removes a message even after it failed: it landed after all. Not at once: the ack comes just
// before the view that shows the message, as a separate socket message, so removing it then would leave a frame with
// neither. It stays (as pending) until `GameScreen` has committed the next view (`viewArrived`, from a layout effect,
// so both change before the browser paints), or `DELIVERED_MS` passes with no view (a repeated ack brings none).

import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import { isRoomChannel, type ChannelId, type PlayerId } from "@mush2/shared";
import type { GameTransport } from "./gameTransport.ts";
import { newReqId } from "./reqId.ts";

/** How long verbal room chat waits for its ack before it fails. */
export const ROOM_ACK_MS = 5_000;
/** How long after Send (or Retry) iTrackie chat keeps being resent before it fails. */
export const ITRACKIE_DEADLINE_MS = 15_000;
/** How long an acked message waits for the view that shows it before it is removed anyway. */
export const DELIVERED_MS = 1_000;

/** Why a message wasn't sent: the server's refusal code, or the client's own `offline` (the socket closed) or `timeout`. */
export type OutboxFailure = { error: string } | { lost: "offline" | "timeout" };

export interface OutboxItem {
  /** Also the message's `reqId`. */
  id: string;
  channel: ChannelId;
  text: string;
  /** When it was last sent (or sent again), by this device's clock. */
  at: number;
  /** Radio Piracy target it was posted as. */
  as?: PlayerId | undefined;
  status: "pending" | "failed";
  failure?: OutboxFailure | undefined;
}

export interface ChatOutbox {
  /** Sends a message and holds it until acked. */
  submit(channel: ChannelId, text: string, as?: PlayerId): void;
  /** Sends a failed message again, with the same `reqId`. */
  retry(id: string): void;
  /** Takes a failed message out, returning it for the composer. */
  edit(id: string): OutboxItem | undefined;
  /** `channel`'s messages in the order sent; the same array until one of them changes. */
  items(channel: ChannelId): readonly OutboxItem[];
  subscribe(channel: ChannelId, fn: () => void): () => void;
  /** An ack from the server; whether it was one of ours. */
  ack(id: string, error?: string): boolean;
  /** Call once a new view is on screen (before paint): removes the acked messages it now shows. */
  viewArrived(): void;
  /** Call whenever the socket opens or closes (the transport's `subscribe`). */
  connectionChanged(): void;
  /** Stops every timer. */
  dispose(): void;
}

const EMPTY: readonly OutboxItem[] = [];

interface Entry {
  item: OutboxItem;
  timer?: ReturnType<typeof setTimeout> | undefined;
  /** Acked: waiting only for the view that shows it (`viewArrived`). */
  delivered?: boolean;
}

export function createChatOutbox(transport: Pick<GameTransport, "request" | "isOpen">): ChatOutbox {
  /** Every message, in the order sent. */
  const entries = new Map<string, Entry>();
  const lists = new Map<ChannelId, readonly OutboxItem[]>();
  const listeners = new Map<ChannelId, Set<() => void>>();
  let wasOpen = transport.isOpen();

  const changed = (channel: ChannelId) => {
    const list = [...entries.values()].filter((e) => e.item.channel === channel).map((e) => e.item);
    if (list.length > 0) lists.set(channel, list);
    else lists.delete(channel);
    for (const fn of [...(listeners.get(channel) ?? [])]) fn();
  };

  const update = (e: Entry, patch: Partial<OutboxItem>) => {
    e.item = { ...e.item, ...patch };
    changed(e.item.channel);
  };

  const fail = (e: Entry, failure: OutboxFailure) => {
    clearTimeout(e.timer);
    e.timer = undefined;
    update(e, { status: "failed", failure });
  };

  const remove = (e: Entry) => {
    clearTimeout(e.timer);
    if (entries.get(e.item.id) !== e) return;
    entries.delete(e.item.id);
    changed(e.item.channel);
  };

  /** Sends a pending message if the socket is open; whether it went out. */
  const send = (e: Entry) => {
    const { channel, text, as, id } = e.item;
    return transport.request({ type: "chat", channel, text, ...(as !== undefined && { as }) }, id);
  };

  /** A message just submitted or retried: sends it and arms its timer. */
  const start = (e: Entry) => {
    const sent = send(e);
    if (isRoomChannel(e.item.channel)) {
      if (!sent) return fail(e, { lost: "offline" });
      e.timer = setTimeout(() => fail(e, { lost: "timeout" }), ROOM_ACK_MS);
    } else {
      // Not sent: the next `open` sends it.
      e.timer = setTimeout(() => fail(e, { lost: "timeout" }), ITRACKIE_DEADLINE_MS);
    }
  };

  return {
    submit(channel, text, as) {
      const e: Entry = { item: { id: newReqId(), channel, text, at: Date.now(), ...(as !== undefined && { as }), status: "pending" } };
      entries.set(e.item.id, e);
      changed(channel);
      start(e);
    },
    retry(id) {
      const e = entries.get(id);
      if (!e || e.item.status !== "failed") return;
      // Moves to the back, as a new message would.
      entries.delete(id);
      entries.set(id, e);
      update(e, { status: "pending", failure: undefined, at: Date.now() });
      start(e);
    },
    edit(id) {
      const e = entries.get(id);
      if (!e || e.item.status !== "failed") return undefined;
      entries.delete(id);
      changed(e.item.channel);
      return e.item;
    },
    items: (channel) => lists.get(channel) ?? EMPTY,
    subscribe(channel, fn) {
      let set = listeners.get(channel);
      if (!set) listeners.set(channel, (set = new Set()));
      set.add(fn);
      return () => {
        set.delete(fn);
        if (set.size === 0) listeners.delete(channel);
      };
    },
    ack(id, error) {
      const e = entries.get(id);
      if (!e) return false;
      if (e.delivered) return true;
      if (error !== undefined) {
        fail(e, { error });
        return true;
      }
      clearTimeout(e.timer);
      e.delivered = true;
      e.timer = setTimeout(() => remove(e), DELIVERED_MS);
      // A late ack on a failed message: no more "Not sent" (or Retry) while it waits for its view.
      if (e.item.status === "failed") update(e, { status: "pending", failure: undefined });
      return true;
    },
    viewArrived() {
      const touched = new Set<ChannelId>();
      for (const e of [...entries.values()]) {
        if (!e.delivered) continue;
        clearTimeout(e.timer);
        entries.delete(e.item.id);
        touched.add(e.item.channel);
      }
      for (const channel of touched) changed(channel);
    },
    connectionChanged() {
      const open = transport.isOpen();
      if (open === wasOpen) return;
      wasOpen = open;
      for (const e of [...entries.values()]) {
        if (e.item.status !== "pending" || e.delivered) continue;
        if (isRoomChannel(e.item.channel)) {
          if (!open) fail(e, { lost: "offline" });
        } else if (open) send(e);
      }
    },
    dispose() {
      for (const e of entries.values()) {
        clearTimeout(e.timer);
        e.timer = undefined;
      }
    },
  };
}

export const ChatOutboxContext = createContext<ChatOutbox | null>(null);

/** The seat's outbox; null where nothing is sent through one (a replay, the design kit). */
export const useChatOutbox = (): ChatOutbox | null => useContext(ChatOutboxContext);

const noSubscribe = () => () => {};
const empty = () => EMPTY;

/** `channel`'s pending and failed messages, redrawing only when they change. Empty without an outbox. */
export function useOutbox(channel: ChannelId): readonly OutboxItem[] {
  const outbox = useChatOutbox();
  const subscribe = useCallback((fn: () => void) => (outbox ? outbox.subscribe(channel, fn) : noSubscribe()), [outbox, channel]);
  const get = useCallback(() => (outbox ? outbox.items(channel) : empty()), [outbox, channel]);
  return useSyncExternalStore(subscribe, get);
}
