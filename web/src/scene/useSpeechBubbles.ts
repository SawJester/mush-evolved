import { useEffect, useRef, useState } from "react";
import { isRoomChannel, type ChannelId, type ChatLine } from "@mush2/shared";
import { landed } from "./logPops.ts";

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
 * BUBBLE_MS. Only messages that arrive live pop up: history in the first view, and the history a channel brings when
 * it becomes readable (a room you walk into, an iTrackie picked up again), never does. `readable` is the channels the
 * view reads now (`PlayerView.readChannels`). Pass undefined chat until the first view has arrived, so history that
 * loads after mount isn't mistaken for new messages.
 * `snap`: a replay's jump (`GameView`'s `snapWalks`). It clears the bubbles, pops none of the messages passed over, and
 * counts on from where it lands, so a stretch played again pops its messages again. With `landedAt`, the replay only
 * went on to its next stop: nothing is cleared, and what that step wrote pops up.
 */
export function useSpeechBubbles(chat: readonly ChatLine[] | undefined, readable: readonly ChannelId[], alive = true, snap = false, landedAt?: number): ReadonlyMap<string, Bubble[]> {
  const [bubbles, setBubbles] = useState<ReadonlyMap<string, Bubble[]>>(new Map());
  /** Highest `seq` seen per bubble channel. A channel missing from the map is seeded on first sight (no history pop). */
  const seen = useRef<Map<ChannelId, number> | null>(null);
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    if (!chat) return;
    const maxByChannel = new Map<ChannelId, number>();
    // Only channels readable now are tracked: one that stops being readable is forgotten, so when it comes back its
    // history (messages posted meanwhile included) is seeded, not popped.
    for (const ch of readable) if (isBubbleChannel(ch)) maxByChannel.set(ch, -1);
    for (const c of chat) {
      if (!maxByChannel.has(c.channel)) continue;
      maxByChannel.set(c.channel, Math.max(maxByChannel.get(c.channel) ?? -1, c.seq));
    }
    if (!alive || (snap && landedAt === undefined)) {
      seen.current = maxByChannel;
      // A message can pop up again after a jump back: its old timer mustn't end it early.
      for (const t of timers.current) clearTimeout(t);
      timers.current.clear();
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
      if (!maxByChannel.has(c.channel) || c.from === null) continue;
      const last = prevSeen.get(c.channel);
      // A channel that just became readable (walked into a room, picked up an iTrackie): seed its history, no bubbles.
      if (last === undefined) continue;
      if (c.seq > last && landed(c, snap, landedAt)) fresh.push(c);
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
  }, [chat, readable, alive, snap, landedAt]);

  useEffect(() => {
    const set = timers.current;
    return () => {
      for (const t of set) clearTimeout(t);
    };
  }, []);

  return bubbles;
}
