// ---- Radio Piracy ------------------------------------------------------------
// The Mush skill `radio_piracy`, reworked (owner, 2026-11-18, rules-design.md "Radio Pirate, reworked"). A hacker places
// a hack on an iTrackie at the Com center (actions/radio_piracy.ts), on someone in their room (radio_piracy_room.ts), or
// on one lying there or in their own inventory (radio_piracy_item.ts). It sits on that item and always acts as the
// item's owner, wherever it is and whoever carries it, the hacker included, and after the owner's death too (owner,
// 2026-12-27, #916). The hacker reads the owner's channels, private ones included, from the hack on, and can post as
// them in each. A dead owner has left their private channels, so only global chat and the threads remain, until #465
// keeps them in. A spoof reaches everyone in the channel but the owner: it goes into their `unheard` like a message a
// deaf player missed, so their view never carries it and it is never unread. Nobody is told. Broken or adrift in space,
// the iTrackie gives nothing, but the hack lasts. It ends on that iTrackie's factory reset (actions/factory_reset.ts) or
// destruction, the hacker's next hack, or the hacker's death.
//
// Owner's answers (2026-11-26): the hacker uses the hack through their own iTrackie (no iTrackie, comatose, or no longer
// Mush with the skill: the hack goes quiet but lasts); a spoof is written as the target would write it (the target's
// Torn Tongue refuses it, their Missing Teeth drops letters); the gaps a spoof leaves in the target's message numbers
// are accepted for now (only visible in network data, as for a deaf player).

import { chatChannels, inRanges, isRoomChannel, MAX_CHAT_LENGTH, pushChat, readChannels, recordChatStats, roomChannel, withITrackie, withSeq } from "./chat.ts";
import { cloneState, fail, type ActionResult } from "./helpers.ts";
import { iTrackieOwner, isWorking } from "./items.ts";
import { logPrivate } from "./log.ts";
import { everyoneRefusal } from "./mentions.ts";
import { isMute, spokenText } from "./modifiers.ts";
import { hasSkill } from "./skills.ts";
import { isComatose } from "./statuses.ts";
import { recordStat } from "./stats.ts";
import { MUSH_CHANNEL } from "./types.ts";
import type { ChannelId, GameState, ItemState, PlayerId, PlayerState } from "./types.ts";

/** What an active hack gives its hacker now: the target and the channels the hacker may post in as them. */
export interface ActiveHack {
  /** The hacked iTrackie's owner, alive or dead. */
  target: Readonly<PlayerState>;
  /** What the target reaches with an iTrackie (`withITrackie`) but the Mush channel and room chat, which are not a device's. */
  channels: ChannelId[];
}

/**
 * The hacker's hack if they can use it now, or null: a living, conscious Mush with the skill, who can reach global chat
 * themselves (their own iTrackie, never the hacked one, or a stand-in such as the rebel base's brain probes), and whose hacked
 * iTrackie works and belongs to someone else, alive, dead or in a coma (a hack that went quiet would tell the
 * hacker of a coma they can't see; owner, 2026-12-27). Where it is and whether its owner still has one don't
 * matter. A destroyed iTrackie never comes back (item ids aren't reused), so its hack is over.
 */
export function activeHack(state: Readonly<GameState>, hacker: Readonly<PlayerState>): ActiveHack | null {
  const hack = hacker.radioHack;
  if (!hack || !hacker.alive || hacker.role !== "mush" || !hasSkill(hacker, "radio_piracy") || isComatose(hacker)) return null;
  if (!chatChannels(state, hacker).includes("global")) return null;
  const item = state.items.find((i) => i.id === hack.item);
  if (!item || !isWorking(item) || item.owner === hacker.id) return null;
  const target = state.players.find((p) => p.id === item.owner);
  if (!target) return null;
  return { target, channels: withITrackie(state, target).filter((c) => c !== MUSH_CHANNEL && !isRoomChannel(c)) };
}

/** Whether `hackerId` has a usable hack on `targetId` (a chat input's `as` must name the hacked iTrackie's owner). */
export function activeHackOn(state: Readonly<GameState>, hackerId: PlayerId, targetId: PlayerId): boolean {
  const hacker = state.players.find((p) => p.id === hackerId);
  return !!hacker && activeHack(state, hacker)?.target.id === targetId;
}

/** The message positions (`seq`) a player may read in a channel: `[from, to)`, with `to` absent when unbounded. */
export interface ReadableBounds {
  from: number;
  /** Exclusive upper bound (`seq < to`), set on a dead player's frozen death-room channel (#605). */
  to?: number;
}

/** Whether `seq` falls inside `bounds`. */
export const inReadableBounds = (bounds: ReadableBounds | undefined, seq: number): boolean =>
  bounds !== undefined && seq >= bounds.from && (bounds.to === undefined || seq < bounds.to);

/** Visible message count in `channel` under `bounds` (`min(chatSeq, bounds.to)`). */
export const readableCount = (state: Readonly<GameState>, channel: ChannelId, bounds: ReadableBounds): number => {
  const seq = state.chatSeq[channel] ?? 0;
  return bounds.to === undefined ? seq : Math.min(seq, bounds.to);
};

/**
 * Every channel `player` reads now and the range of messages (`seq`) they may read in each: `[0, ∞)` for their own
 * live channels (`readChannels`), `[0, deathCutoff.chat)` for a dead player's frozen death room (#605), and for a
 * channel they read only through a hack, `[hack.chatSeq, ∞)`.
 */
export function readableFrom(state: Readonly<GameState>, player: Readonly<PlayerState>): Map<ChannelId, ReadableBounds> {
  const deathCh = !player.alive && player.deathCutoff ? roomChannel(player.deathCutoff.room) : null;
  const out = new Map<ChannelId, ReadableBounds>(
    readChannels(state, player).map((c) => [c, c === deathCh ? { from: 0, to: player.deathCutoff!.chat } : { from: 0 }]),
  );
  const hack = activeHack(state, player);
  if (hack) for (const c of hack.channels) if (!out.has(c)) out.set(c, { from: player.radioHack!.chatSeq[c] ?? 0 });
  return out;
}

/** The channels `player` reads only through their hack (the target's private channels they aren't in). */
export function tappedChannels(state: Readonly<GameState>, player: Readonly<PlayerState>): ChannelId[] {
  const own = new Set(readChannels(state, player));
  return activeHack(state, player)?.channels.filter((c) => !own.has(c)) ?? [];
}

/**
 * Places a hack on `item`, replacing the hacker's last one. Without an item (a target with no iTrackie) the last hack
 * still ends and the daily use is spent; the log line is the same, but the hacker can tell, as no hack shows (accepted by
 * the owner, 2026-12-27). Mutates a state that the caller already cloned.
 */
export function placeHack(state: GameState, hacker: PlayerState, item: Readonly<ItemState> | undefined): void {
  if (item) {
    hacker.radioHack = { item: item.id, chatSeq: { ...state.chatSeq } };
    if (item.owner !== undefined) {
      const hacked = (hacker.radioHackedOwners ??= []);
      if (!hacked.includes(item.owner)) {
        hacked.push(item.owner);
        recordStat(state, hacker, "skill_radio_piracy_players_hacked");
      }
    }
  } else delete hacker.radioHack;
  hacker.radioHackToday = true;
  recordStat(state, hacker, "radio_piracy_uses");
}

/**
 * `resetter`'s factory reset of `item`: every hack on it ends, and each hacker who lost one gets a private line naming
 * the iTrackie by its owner. Mutates a state that the caller already cloned.
 */
export function resetHacksOn(state: GameState, item: Readonly<ItemState>, resetter: Readonly<PlayerState>): void {
  for (const p of state.players) {
    if (p.radioHack?.item !== item.id) continue;
    delete p.radioHack;
    // An iTrackie has no owner only in a game stored before they had one.
    logPrivate(state, p.id, "radioHackLost", { target: iTrackieOwner(state, item) ?? resetter.character });
  }
}

/**
 * The hacker posts `text` in `channel` as their target. The message is the target's (`from`, `isBot`) and is written as
 * the target would write it; the target never receives it (`unheard`). Chat, not an Action; the server moderates first.
 */
export function spoofChat(state: GameState, hackerId: PlayerId, channel: ChannelId, text: string): ActionResult {
  const hacker = state.players.find((p) => p.id === hackerId);
  if (!hacker) return fail("unknown_player");
  const hack = activeHack(state, hacker);
  if (!hack || !hack.channels.includes(channel)) return fail("cant_post");
  // Astrophysics has no general thread, only one per planet, as in `sendChat` (#675).
  if (channel === "astrophysics") return fail("cant_post");
  if (isMute(hack.target)) return fail("cant_speak");
  if (text.trim().length > MAX_CHAT_LENGTH) return fail("message_too_long");
  const body = spokenText(hack.target, text.trim()).trim();
  if (!body) return fail("empty_message");
  // `@everyone` (#639) uses the target body's one per cycle, so nobody can unmask a hacker by who still has one left.
  const overused = everyoneRefusal(state.cycle, hack.target, channel, body);
  if (overused) return fail(overused);

  const next = cloneState(state);
  const target = next.players.find((p) => p.id === hack.target.id)!;
  const seq = next.chatSeq[channel] ?? 0;
  const nextHacker = next.players.find((p) => p.id === hackerId)!;
  pushChat(next, channel, { from: target.id, isBot: target.isBot, text: body });
  recordChatStats(next, nextHacker, channel, body);
  recordStat(next, nextHacker, "skill_radio_piracy_spoofs_sent");
  const unheard = (target.unheard ??= {});
  if (!inRanges(unheard[channel], seq)) unheard[channel] = withSeq(unheard[channel] ?? [], seq);
  // The hacker reads the channel through the hack, but their own post never mentions them (`@everyone`, #639).
  const own = nextHacker.chatMentions;
  if (own?.[channel]?.at(-1) === seq) own[channel] = own[channel].slice(0, -1);
  return { ok: true, state: next };
}
