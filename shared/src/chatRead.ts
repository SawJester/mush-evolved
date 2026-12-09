// ---- Chat read state (#400) -------------------------------------------------
// How far a seat has read each chat channel: one high-water count per channel, like Discord. Reading a message reads
// everything before it in its channel, so unread in a channel is `chatCounts[c] − read[c]`, right past the ~100
// messages a view carries. Not game state: the server keeps it per seat in its own storage, outside the input log
// (never recorded or replayed), and no view carries it. Keyed by seat (the mind), it follows a Transfer, which is also
// why it can't leak how far a body's previous mind had read (the reason `logSeen` restarts in `swapMinds`).
// docs/plans/archive/chat-pages.md, "Read state (#400)".

import { countInRanges, inRanges } from "./chat.ts";
import { readableCount, readableFrom } from "./radioPiracy.ts";
import type { ChannelId, GameState, PlayerState, SeqRange } from "./types.ts";

/** Messages read per channel: the count read, so 3 means `seq` 0 to 2. Missing means none. */
export type ChatRead = Partial<Record<ChannelId, number>>;

/**
 * Messages read one at a time past the count (#513), per channel: kept per device by the client, never sent to the
 * server. Only `seq`s at or past the channel's count mean anything.
 */
export type LocalReads = Partial<Record<ChannelId, readonly number[]>>;

/** Most channels a `chatRead` message may name, so a client can't make the server store a huge object. */
export const MAX_CHAT_READ_ENTRIES = 256;

/** `read`'s entries, typed. */
const entriesOf = (read: Readonly<ChatRead>) => Object.entries(read) as [ChannelId, number][];

/**
 * Raises `stored` by `incoming` for the channels `body` reads now, each clamped to the messages the channel has.
 * Counts only rise; a channel `body` can't read now, or one with no messages, is ignored the same way, so a refusal
 * says nothing about a channel. Entries `body` can't read now stay as stored: dropping your iTrackie for a moment
 * mustn't make all of global chat unread again. `raised` holds the entries that went up (empty when nothing did).
 */
export function mergeChatRead(state: Readonly<GameState>, body: Readonly<PlayerState>, stored: Readonly<ChatRead>, incoming: Readonly<ChatRead>): { read: ChatRead; raised: ChatRead } {
  const readable = readableFrom(state, body);
  const read: ChatRead = { ...stored };
  const raised: ChatRead = {};
  for (const [channel, count] of entriesOf(incoming)) {
    const bounds = readable.get(channel);
    if (!bounds) continue;
    const next = Math.min(count, readableCount(state, channel, bounds));
    if (next <= (read[channel] ?? 0)) continue;
    read[channel] = next;
    raised[channel] = next;
  }
  return { read, raised };
}

/** What the seat in `body` is sent: its counts for the channels `body` reads now, clamped, without zeros. */
export function chatReadFor(state: Readonly<GameState>, body: Readonly<PlayerState>, read: Readonly<ChatRead>): ChatRead {
  const sent: ChatRead = {};
  for (const [channel, bounds] of readableFrom(state, body)) {
    const count = Math.min(read[channel] ?? 0, readableCount(state, channel, bounds));
    if (count > 0) sent[channel] = count;
  }
  return sent;
}

/**
 * Drops the channels that no longer have messages in `state.chatSeq`: a private channel deleted when its last member
 * left (`removeFromChannel`). Channel ids are never reused, so this only tidies storage.
 */
export function pruneChatRead(state: Readonly<GameState>, read: Readonly<ChatRead>): ChatRead {
  return Object.fromEntries(entriesOf(read).filter(([channel]) => state.chatSeq[channel] !== undefined)) as ChatRead;
}

/**
 * Messages in `channel` not read yet: its count (`PlayerView.chatCounts`) less the count read, never below 0, less
 * the ones after it you couldn't hear (`PlayerView.chatUnheard`: Damaged or Destroyed Ears), which never notify, and
 * less the ones read one at a time past the count (`local`, #513).
 */
export function unreadCount(
  counts: Readonly<Partial<Record<ChannelId, number>>>,
  read: Readonly<ChatRead>,
  channel: ChannelId,
  unheard?: Readonly<Partial<Record<ChannelId, readonly SeqRange[]>>>,
  local?: Readonly<LocalReads>,
): number {
  const total = counts[channel] ?? 0;
  const from = read[channel] ?? 0;
  const ranges = unheard?.[channel];
  let one = 0;
  for (const seq of local?.[channel] ?? []) if (seq >= from && seq < total && !inRanges(ranges, seq)) one++;
  return Math.max(0, total - from - countInRanges(ranges, from, total) - one);
}

/**
 * Whether `channel` has an unread mention (#637): any mention position (`PlayerView.you.mentions[channel]`) at or past
 * the channel's read count, not read one at a time on this device (`local`), and not in `unheard`. Uses the same notion
 * of read as `unreadCount`.
 */
export function hasUnreadMention(
  mentions: Readonly<Partial<Record<ChannelId, readonly number[]>>> | undefined,
  read: Readonly<ChatRead>,
  channel: ChannelId,
  unheard?: Readonly<Partial<Record<ChannelId, readonly SeqRange[]>>>,
  local?: Readonly<LocalReads>,
): boolean {
  const seqs = mentions?.[channel];
  if (!seqs || seqs.length === 0) return false;
  const from = read[channel] ?? 0;
  const ranges = unheard?.[channel];
  const seen = local?.[channel];
  return seqs.some((seq) => seq >= from && !seen?.includes(seq) && !inRanges(ranges, seq));
}
