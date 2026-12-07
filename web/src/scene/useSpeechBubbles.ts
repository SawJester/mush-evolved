import { useEffect, useRef, useState } from "react";
import { isRoomChannel, roomChannel, type ChannelId, type ChatLine, type RoomId } from "@mush2/shared";

export interface Bubble {
  /** Unique key per message (`channel:seq`). */
  id: string;
  text: string;
}

/** How long a bubble stays up. */
export const BUBBLE_MS = 5000;
/** Most bubbles stacked over one head; older ones drop off first. */
const MAX_BUBBLES = 3;

const isBubbleChannel = (channel: ChannelId): boolean => channel === "global" || isRoomChannel(channel);

/**
 * Global and room chat messages that arrived since mount, grouped by sender, oldest first. Each expires after
 * BUBBLE_MS. History already in the first view (or in a room you just walked into) never pops up; pass undefined
 * until the first view has arrived, so history that loads after mount isn't mistaken for new messages.
 */
export function useSpeechBubbles(chat: readonly ChatLine[] | undefined, room?: RoomId, alive = true): ReadonlyMap<string, Bubble[]> {
  const [bubbles, setBubbles] = useState<ReadonlyMap<string, Bubble[]>>(new Map());
  /** Highest `seq` seen per bubble channel. A channel missing from the map is seeded on first sight (no history pop). */
  const seen = useRef<Map<ChannelId, number> | null>(null);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    if (!chat) return;
    const maxByChannel = new Map<ChannelId, number>();
    maxByChannel.set("global", -1);
    if (room !== undefined) maxByChannel.set(roomChannel(room), -1);
    for (const c of chat) {
      if (!isBubbleChannel(c.channel)) continue;
      maxByChannel.set(c.channel, Math.max(maxByChannel.get(c.channel) ?? -1, c.seq));
    }
    if (!alive) {
      seen.current = maxByChannel;
      setBubbles((prev) => (prev.size === 0 ? prev : new Map()));
      return;
    }
    if (seen.current === null) {
      seen.current = maxByChannel;
      return;
    }
    const prevSeen = seen.current;
    const fresh: ChatLine[] = [];
    for (const c of chat) {
      if (!isBubbleChannel(c.channel) || c.from === null) continue;
      const last = prevSeen.get(c.channel);
      // First time seeing this room channel (just walked in): seed its history without popping bubbles.
      if (last === undefined) continue;
      if (c.seq > last) fresh.push(c);
    }
    const nextSeen = new Map<ChannelId, number>();
    for (const [ch, max] of maxByChannel) nextSeen.set(ch, Math.max(prevSeen.get(ch) ?? -1, max));
    seen.current = nextSeen;

    if (fresh.length === 0) return;
    setBubbles((prev) => {
      const next = new Map(prev);
      for (const m of fresh) {
        const id = `${m.channel}:${m.seq}`;
        next.set(m.from!, [...(next.get(m.from!) ?? []), { id, text: m.text }].slice(-MAX_BUBBLES));
      }
      return next;
    });
    for (const m of fresh) {
      const id = `${m.channel}:${m.seq}`;
      const t = setTimeout(() => {
        timers.current.delete(t);
        setBubbles((prev) => {
          const list = prev.get(m.from!)?.filter((b) => b.id !== id);
          if (!list || list.length === prev.get(m.from!)?.length) return prev;
          const next = new Map(prev);
          if (list.length) next.set(m.from!, list);
          else next.delete(m.from!);
          return next;
        });
      }, BUBBLE_MS);
      timers.current.add(t);
    }
  }, [chat, room, alive]);

  useEffect(() => {
    const set = timers.current;
    return () => {
      for (const t of set) clearTimeout(t);
    };
  }, []);

  return bubbles;
}
