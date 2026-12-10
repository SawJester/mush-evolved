// Which iTrackie tab each chat channel is read in, and the unread on each tab (#400).

import { ANNOUNCEMENTS_CHANNEL, FEATURE_CHANNELS, GRAVEYARD_CHANNEL, hasUnreadMention, isRoomChannel, MUSH_CHANNEL, unreadCount, type ChannelId, type ChatLine, type ChatRead, type ChatThread, type FeatureChannel, type PlayerView, type SharedPlanet } from "@mush2/shared";
import type { ReadSnapshot } from "../chatRead.ts";

export type TabId = "room" | "announcements" | "global" | "threads" | "private" | "mush" | "graveyard";

/** Which tab a channel's messages are read in. */
export function tabOf(channel: ChannelId): TabId {
  if (isRoomChannel(channel)) return "room";
  if (channel === ANNOUNCEMENTS_CHANNEL) return "announcements";
  if (channel === "global") return "global";
  if (channel === MUSH_CHANNEL) return "mush";
  if (channel === GRAVEYARD_CHANNEL) return "graveyard";
  if (channel.startsWith("pc-")) return "private";
  // Global chat's threads and the features (with their shared planets and reports) share the Threads tab.
  return "threads";
}

/**
 * Unread per tab: each readable channel's count less the count read, the messages read one at a time (#513) and what you
 * couldn't hear, summed by `tabOf`.
 */
export function unreadByTab(view: Pick<PlayerView, "readChannels" | "chatCounts" | "chatUnheard">, snap: ReadSnapshot): Record<TabId, number> {
  const counts: Record<TabId, number> = { room: 0, announcements: 0, global: 0, threads: 0, private: 0, mush: 0, graveyard: 0 };
  for (const channel of view.readChannels) counts[tabOf(channel)] += unreadCount(view.chatCounts, snap.read, channel, view.chatUnheard, snap.local);
  return counts;
}

/** Total unread across all readable channels (#400). */
export function totalUnread(view: Pick<PlayerView, "readChannels" | "chatCounts" | "chatUnheard">, snap: ReadSnapshot): number {
  let total = 0;
  for (const channel of view.readChannels) total += unreadCount(view.chatCounts, snap.read, channel, view.chatUnheard, snap.local);
  return total;
}

type MentionViewPart = Pick<PlayerView, "readChannels" | "chatUnheard"> & { you?: Partial<Pick<PlayerView["you"], "mentions">> };

/** Whether each tab holds at least one channel with an unread mention (#637). */
export function mentionsByTab(view: MentionViewPart, snap: ReadSnapshot): Record<TabId, boolean> {
  const alerts: Record<TabId, boolean> = { room: false, announcements: false, global: false, threads: false, private: false, mush: false, graveyard: false };
  const mentions = view.you?.mentions;
  if (!mentions) return alerts;
  for (const channel of view.readChannels) {
    if (hasUnreadMention(mentions, snap.read, channel, view.chatUnheard, snap.local)) alerts[tabOf(channel)] = true;
  }
  return alerts;
}

/** Whether any readable channel has an unread mention (#637), for the phone's bottom nav. */
export function hasAnyUnreadMention(view: MentionViewPart, snap: ReadSnapshot): boolean {
  const mentions = view.you?.mentions;
  if (!mentions) return false;
  return view.readChannels.some((channel) => hasUnreadMention(mentions, snap.read, channel, view.chatUnheard, snap.local));
}

/** Whether each feature (its own channel or any of its shared entries) has an unread mention (#637). */
export function mentionsByFeature(view: MentionViewPart, snap: ReadSnapshot): Partial<Record<FeatureChannel, boolean>> {
  const alerts: Partial<Record<FeatureChannel, boolean>> = {};
  const mentions = view.you?.mentions;
  if (!mentions) return alerts;
  for (const channel of view.readChannels) {
    const feature = featureOf(channel);
    if (feature && hasUnreadMention(mentions, snap.read, channel, view.chatUnheard, snap.local)) alerts[feature] = true;
  }
  return alerts;
}

/** What Mark all read raises on `tab`: each channel read there, at its message count (#400). */
export function readAllOn(view: Pick<PlayerView, "readChannels" | "chatCounts">, tab: TabId): ChatRead {
  return Object.fromEntries(view.readChannels.filter((c) => tabOf(c) === tab).map((c) => [c, view.chatCounts[c] ?? 0]));
}

/** Which feature a Threads-tab channel belongs to: shared planets to Astrophysics, shared reports to Expeditions. */
export function featureOf(channel: ChannelId): FeatureChannel | null {
  if (channel.startsWith("sp-")) return "astrophysics";
  if (channel.startsWith("sr-")) return "expeditions";
  return (FEATURE_CHANNELS as readonly string[]).includes(channel) ? (channel as FeatureChannel) : null;
}

/** Unread per feature, for its row in the Threads tab: each feature's own channel plus its shared entries (#400). */
export function unreadByFeature(view: Pick<PlayerView, "readChannels" | "chatCounts" | "chatUnheard">, snap: ReadSnapshot): Partial<Record<FeatureChannel, number>> {
  const counts: Partial<Record<FeatureChannel, number>> = {};
  for (const channel of view.readChannels) {
    const feature = featureOf(channel);
    const n = feature ? unreadCount(view.chatCounts, snap.read, channel, view.chatUnheard, snap.local) : 0;
    if (feature && n > 0) counts[feature] = (counts[feature] ?? 0) + n;
  }
  return counts;
}

/** The channels Mark all read clears with `feature` open: `picked` (a shared planet or report) alone, else every channel of the feature. */
export function readAllInFeature(view: Pick<PlayerView, "readChannels" | "chatCounts">, feature: FeatureChannel, picked: ChannelId | null): ChatRead {
  const channels = picked ? [picked] : view.readChannels.filter((c) => featureOf(c) === feature);
  return Object.fromEntries(channels.map((c) => [c, view.chatCounts[c] ?? 0]));
}

/** When a channel was last posted in: its newest message's cycle, then its wall-clock time (missing on older games). */
export interface Activity {
  cycle: number;
  at: number;
}

/** Positive when `a` is more recent than `b`. A missing activity (a channel with no messages) is the oldest. */
export function compareActivity(a: Activity | undefined, b: Activity | undefined): number {
  if (!a || !b) return (a ? 1 : 0) - (b ? 1 : 0);
  return a.cycle - b.cycle || a.at - b.at;
}

/** Each channel's last activity, from its newest message in the view (the view holds each channel's latest page). */
export function lastActivity(chat: readonly Pick<ChatLine, "channel" | "cycle" | "at">[]): Map<ChannelId, Activity> {
  const last = new Map<ChannelId, Activity>();
  for (const m of chat) {
    const next = { cycle: m.cycle, at: m.at ?? 0 };
    if (compareActivity(next, last.get(m.channel)) > 0) last.set(m.channel, next);
  }
  return last;
}

/** Each feature's last activity: the newest message in its own channel or its shared entries. Unposted features have none. */
export function featureActivity(last: ReadonlyMap<ChannelId, Activity>): Map<FeatureChannel, Activity> {
  const byFeature = new Map<FeatureChannel, Activity>();
  for (const [channel, activity] of last) {
    const feature = featureOf(channel);
    if (feature && compareActivity(activity, byFeature.get(feature)) > 0) byFeature.set(feature, activity);
  }
  return byFeature;
}

/** A row in the Threads tab's list: a global chat thread, a feature or a planet, each reading as one more thread. */
export type ThreadsTabRow<T, P = SharedPlanet> = { kind: "thread"; thread: T } | { kind: "feature"; feature: FeatureChannel } | { kind: "planet"; planet: P };

/** The features listed as rows: all but Astrophysics, whose planets are threads of their own (#675). */
export const LISTED_FEATURES = FEATURE_CHANNELS.filter((f) => f !== "astrophysics");

/**
 * The Threads tab's list: global chat's threads, the features and the planets still applicable (#675) interleaved, most
 * recently active first. A thread with no messages counts from the cycle it was started in; a feature or planet never
 * posted in has no activity and goes after everything that has, features in `FEATURE_CHANNELS` order, then planets.
 * Ties go to threads before features before planets, newer threads first.
 */
export function threadsTabRows<T extends Pick<ChatThread, "id" | "cycle">, P extends Pick<SharedPlanet, "id" | "stale"> = SharedPlanet>(
  threads: readonly T[],
  last: ReadonlyMap<ChannelId, Activity>,
  planets: readonly P[] = [],
): ThreadsTabRow<T, P>[] {
  const byFeature = featureActivity(last);
  const listed = planets.filter((p) => !p.stale);
  const rows = [
    ...threads.map((thread, i) => ({ row: { kind: "thread", thread } as const, at: last.get(thread.id) ?? { cycle: thread.cycle, at: 0 }, order: -i })),
    ...LISTED_FEATURES.map((feature, i) => ({ row: { kind: "feature", feature } as const, at: byFeature.get(feature), order: threads.length + i })),
    ...listed.map((planet, i) => ({ row: { kind: "planet", planet } as const, at: last.get(planet.id), order: threads.length + LISTED_FEATURES.length + i })),
  ];
  return rows.sort((x, y) => compareActivity(y.at, x.at) || x.order - y.order).map(({ row }) => row);
}
