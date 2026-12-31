// ---- Chat ------------------------------------------------------------------
// Storage (pushChat, removeFromChannel), which infection.ts and death.ts also
// use, then the player-facing chat and private-channel rules. Chat is not an
// Action: free text can't be enumerated in legalActions. Moderation (filtering,
// rate limits) is the server's job before these run.

import { nameFits } from "./emoteTokens.ts";
import { REBEL_BLASTER_ITEM } from "./itemIds.ts";
import { hasITrackie, itemsIn, isWorking } from "./items.ts";
import { channelLimit, isDeaf, isMute, spokenText } from "./modifiers.ts";
import { noITrackieNeeded } from "./comms.ts";
import { shipsInFlight } from "./patrol.ts";
import { cloneState, fail, dayOf, findPlayer, seemsAlive, type ActionResult } from "./helpers.ts";
import { everyoneRefusal, MAX_MENTIONS, mentionsIn, playerUsernames, usesEveryone } from "./mentions.ts";
import { dropChannelPlans, leavePlans } from "./plans.ts";
import { neronVoice } from "./neronMood.ts";
import { inReadableBounds, readableFrom } from "./radioPiracy.ts";
import { isComatose } from "./statuses.ts";
import { hasSkill, withoutSkill } from "./skills.ts";
import { recordShipStat, recordStat } from "./stats.ts";
import { ANNOUNCEMENTS_CHANNEL, CHAT_CHANNELS, FEATURE_CHANNELS, GRAVEYARD_CHANNEL, MUSH_CHANNEL } from "./types.ts";
import { perceivedRooms, watchedRoom } from "./watching.ts";
import type { ChannelId, ChatMark, ChatMessage, ChatOutbox, GameState, LogParams, PlayerId, PlayerState, PrivateChannelId, RoomChannelId, RoomId, SeqRange, SharedPlanetId, ThreadId } from "./types.ts";
import { MAX_CHAT_LENGTH, MAX_CHAT_LINES } from "./chatLimits.ts";
import { recordMushMessage } from "./mushLedger.ts";

export { MAX_CHAT_LENGTH, MAX_CHAT_LINES };

/** Prefix of a room's verbal chat channel id (`room-BRIDGE`, ...). */
export const ROOM_CHANNEL_PREFIX = "room-";

/** The verbal chat channel for `room`. */
export const roomChannel = (room: RoomId): RoomChannelId => `${ROOM_CHANNEL_PREFIX}${room}`;

/** Whether `channel` is a room's verbal chat channel. */
export const isRoomChannel = (channel: ChannelId): channel is RoomChannelId => channel.startsWith(ROOM_CHANNEL_PREFIX);

/** The room id a room channel belongs to. */
export const roomFromChannel = (channel: RoomChannelId): RoomId => channel.slice(ROOM_CHANNEL_PREFIX.length);

/** A room channel's id from untrusted input, or null. */
export function roomChannelId(value: unknown): RoomChannelId | null {
  return typeof value === "string" && /^room-[A-Za-z0-9_-]{1,64}$/.test(value) ? (value as RoomChannelId) : null;
}

/** Longest chat message the rules accept. Moderation trims before this. */
/** A private channel's id from untrusted input, or null. */
export function privateChannelId(value: unknown): PrivateChannelId | null {
  return typeof value === "string" && /^pc-\d{1,9}$/.test(value) ? (value as PrivateChannelId) : null;
}

/** Messages in a chat page (owner, 2026-11-04, #355). A full page is sealed: nothing is added to it or removed again. */
export const CHAT_PAGE = 50;

/** The page a message with this `seq` is on. */
export const chatPageOf = (seq: number): number => Math.floor(seq / CHAT_PAGE);

/** Shortest and longest chat search query (#617, chatSearch.ts), in characters after trimming. */
export const CHAT_SEARCH_MIN = 2;
export const CHAT_SEARCH_MAX = 100;

/**
 * What a chat search asks for (#617, #619): text to find, and optionally the character who posted. The filters only
 * narrow; later ones (channel, cycles) join this object.
 */
export interface ChatSearchFilter {
  /** Trimmed; 2 to 100 characters, or empty when `author` is set ("everything they said"). */
  query: string;
  /** The body that posted (`ChatMessage.from`), never the person playing it. An unknown id just finds nothing. */
  author?: PlayerId;
}

/** Longest author id a search takes, so a bad one is bounded before it ever matches nothing. */
const MAX_AUTHOR_LENGTH = 64;

/**
 * A chat search filter from untrusted input, `query` trimmed, or null when it's malformed: `query` must be a string of
 * 2 to 100 characters, or empty when there is an `author`, a non-empty string of at most 64.
 */
export function chatSearchFilter(query: unknown, author?: unknown): ChatSearchFilter | null {
  if (typeof query !== "string") return null;
  if (author !== undefined && (typeof author !== "string" || author === "" || author.length > MAX_AUTHOR_LENGTH)) return null;
  const q = query.trim();
  const sized = q.length >= CHAT_SEARCH_MIN && q.length <= CHAT_SEARCH_MAX;
  if (!sized && !(q === "" && author !== undefined)) return null;
  return author === undefined ? { query: q } : { query: q, author: author as PlayerId };
}

/** Whether two filters ask the same thing: an answer for any other filter than the latest is stale. */
export function sameChatSearch(a: Readonly<ChatSearchFilter>, b: Readonly<ChatSearchFilter>): boolean {
  return a.query === b.query && (a.author ?? null) === (b.author ?? null);
}

/** Where the server stores a sealed page. */
export const chatPageKey = (channel: ChannelId, page: number): string => `chat:${channel}:${page}`;

/**
 * Mutates a state that the caller already cloned. Assigns the id, `seq` and cycle. The first message of a new page
 * seals the full page before it: that page becomes the tail and goes to the outbox to be stored, and the old tail
 * leaves the state (it was stored when it sealed). Sealing on overflow, not when the page fills, keeps the message an
 * input just posted in `state.chat`, where the server stamps and finds it.
 */
export function pushChat(state: GameState, channel: ChannelId, message: Omit<ChatMessage, "id" | "seq" | "cycle" | "channel">): void {
  const seq = state.chatSeq[channel] ?? 0;
  if (seq > 0 && seq % CHAT_PAGE === 0) {
    const page = chatPageOf(seq) - 1;
    const messages = state.chat.filter((m) => m.channel === channel && chatPageOf(m.seq) === page).map((m) => ({ ...m }));
    state.chatOutbox.sealed.push({ channel, page, messages });
    state.chat = state.chat.filter((m) => m.channel !== channel || chatPageOf(m.seq) >= page);
  }
  state.chatSeq[channel] = seq + 1;
  state.chat.push({ id: state.nextChatId++, seq, cycle: state.cycle, channel, ...message });
  // Comatose players permanently miss every message written during their coma, system messages included (#489).
  for (const p of state.players) {
    if (!isComatose(p)) continue;
    const unheard = (p.unheard ??= {});
    unheard[channel] = withSeq(unheard[channel] ?? [], seq);
  }
  // A checklist keeps its ticks beside the chat, starting from the boxes as typed (phase 2 of the plan).
  if (message.from === null) return;
  // Whoever is deaf now never hears it (Damaged or Destroyed Ears; owner, 2026-11-17). A general announcement reaches
  // everyone (#393): it is read, not heard.
  for (const p of state.players) {
    if (message.announcement !== undefined || p.id === message.from || !isDeaf(p) || isComatose(p)) continue;
    const unheard = (p.unheard ??= {});
    unheard[channel] = withSeq(unheard[channel] ?? [], seq);
  }
  // A message through a camera keeps none: only its sender could tick it, which would tell who sent it (#713).
  const tasks = message.viaCamera ? [] : taskLines(message.text);
  if (tasks.length > 0) {
    state.chatMarks[chatMarkKey(channel, seq)] = { from: message.from, tasks: tasks.map((t) => t.line), checked: tasks.filter((t) => t.ticked).map((t) => t.line) };
  }
  // Record `@username` mentions (#636) for anyone who can read and hear this message (never the sender). `@everyone`
  // (#639) mentions every living reader instead, once per cycle for the sending body (refused before this when used).
  const sender = findPlayer(state, message.from);
  const everyone = message.announcement === undefined && sender !== undefined && usesEveryone(channel, message.text);
  if (everyone) sender.everyoneCycle = state.cycle;
  const mentioned = everyone ? state.players.filter((p) => p.alive).map((p) => p.id) : mentionsIn(message.text, playerUsernames(state.players));
  for (const id of mentioned) {
    if (id === message.from) continue;
    const target = findPlayer(state, id);
    if (!target) continue;
    const bounds = readableFrom(state, target).get(channel);
    if (!inReadableBounds(bounds, seq) || !heardBy(target, { channel, seq })) continue;
    const chatMentions = (target.chatMentions ??= {});
    const prev = chatMentions[channel] ?? [];
    chatMentions[channel] = prev.length >= MAX_MENTIONS ? [...prev.slice(prev.length - MAX_MENTIONS + 1), seq] : [...prev, seq];
  }
}

/**
 * Explicit NERON announcements, in the Announcements channel (owner, 2026-11-22 and 2026-11-29, #176; moved out of
 * global chat 2026-12-02, #581):
 * shown with NERON's 38x38 eye icon and a "NERON" name row.
 */
const NERON_KEYS = [
  "rebelCalling",
  "merchantHailing",
  "merchantLeft",
  "merchantTraded",
  "bricBrocPrevented",
  "neronProjectCompleted",
  "equipmentBroken",
  "gravityRestarted",
  "itemBroken",
  "fireStarted",
  "fireExtinguishedSprinklers",
  "oxygenSavedDucts",
  "fireReported",
  "equipmentReported",
  "doorReported",
  "diedHuman",
  "diedMush",
  "tradedHuman",
  "tradedMush",
  "quarantinedHuman",
  "quarantinedMush",
  "titlePassed",
  "titleVacant",
  "pilgredDoneCrew",
  // A PILGRED repair stage was reached (owner, 2026-12-28).
  "pilgredStage",
  // Banked repairs will reach a later stage, or 100%, in some cycles; and they completed PILGRED (owner, 2026-12-29).
  "pilgredStageAhead",
  "pilgredDoneBanked",
  "leftOrbit",
  "shipInOrbit",
  "shipMoving",
  "solLinkEstablished",
  "solLinkLost",
  "hunterWave",
  "shieldBreach",
  "plantDiseased",
  // The Pheromodem's answer: whether any living player is Mush (actions/query_pheromodem.ts, #957).
  "pheromodemYes",
  "pheromodemNo",
  "neronStartGame",
  // NERON's AI inhibitors switched on or off at the BIOS (#555).
  "neronInhibited",
  "neronUninhibited",
  // A Mush used NERON's Depression, freezing the BIOS (actions/neron_depress.ts).
  "neronIntrusion",
  // Ship-wide events, once room-less log lines (owner, 2026-12-02, #579).
  "oxygenOut",
  "asteroidImpact",
  "pirateShipLeft",
  "piratesBoarded",
  "patrolDestroyed",
  "patrolLost",
  "patrolLeftOnPlanet",
  "patrolRecalled",
  "icarusRecalled",
  "icarusLost",
  "crewLost",
  "shipDestroyed",
  "shipDestroyedInactive",
  "returnedToSol",
  "returnedToEden",
] as const;
export type NeronMessageKey = (typeof NERON_KEYS)[number];
export const NERON_MESSAGE_KEYS: ReadonlySet<string> = new Set(NERON_KEYS);

export function isNeronMessage(key: string): key is NeronMessageKey {
  return NERON_MESSAGE_KEYS.has(key);
}

/**
 * Posts a NERON system announcement to the Announcements channel (#176, #581). Mutates a state that the caller
 * already cloned. Only fixed keys and non-hidden params are passed here; the client translates the key.
 */
export function neronAnnounce(state: GameState, key: string, params?: LogParams): void {
  // NERON's mood when it speaks (#555): rolled and stored now, so the line never changes afterwards.
  const voice = neronVoice(state, key, params);
  recordShipStat(state, "neron_announcements");
  if (voice.mood === "crazy") recordShipStat(state, "neron_crazy_announcements");
  pushChat(state, ANNOUNCEMENTS_CHANNEL, { from: null, isBot: false, text: "", system: { key, ...(params ? { params } : {}), ...voice } });
}

/** Where `GameState.chatMarks` keeps a message's ticks. Channel ids never contain a colon. */
export const chatMarkKey = (channel: ChannelId, seq: number): string => `${channel}:${seq}`;

/** Empties the state's outbox and returns what was in it. The server stores it after every input; a replay keeps it. */
export function takeChatOutbox(state: GameState): ChatOutbox {
  const outbox = state.chatOutbox;
  state.chatOutbox = { sealed: [], dropped: [], texts: [] };
  return outbox;
}

/**
 * Takes a member out of a private channel, with their claims on its plan (plans.ts). The last one out deletes the
 * channel, its messages and its plans. Returns whether the channel still exists. Mutates a state that the caller
 * already cloned.
 */
export function removeFromChannel(state: GameState, channelId: PrivateChannelId, playerId: PlayerId): boolean {
  const channel = state.channels.find((c) => c.id === channelId);
  if (!channel) return false;
  leavePlans(state, channelId, playerId);
  channel.members = channel.members.filter((m) => m !== playerId);
  if (channel.members.length > 0) return true;
  state.channels = state.channels.filter((c) => c.id !== channelId);
  state.chat = state.chat.filter((m) => m.channel !== channelId);
  for (const key of Object.keys(state.chatMarks)) if (key.startsWith(`${channelId}:`)) delete state.chatMarks[key];
  // Its stored pages go too, and any that sealed in this same input are never stored.
  const count = state.chatSeq[channelId] ?? 0;
  delete state.chatSeq[channelId];
  state.chatOutbox.sealed = state.chatOutbox.sealed.filter((p) => p.channel !== channelId);
  if (count > CHAT_PAGE) state.chatOutbox.dropped.push({ channel: channelId, pages: chatPageOf(count - 1) });
  for (const p of state.players) {
    if (!p.chatMentions || !(channelId in p.chatMentions)) continue;
    delete p.chatMentions[channelId];
    if (Object.keys(p.chatMentions).length === 0) delete p.chatMentions;
  }
  dropChannelPlans(state, channelId);
  return false;
}

/**
 * Whether `player` hears this message: anything but another player's message posted while they were deaf (Damaged or
 * Destroyed Ears, `PlayerState.unheard`; owner 2026-11-17). Their own and the game's (system) messages always arrive.
 */
export function heardBy(player: Readonly<PlayerState>, m: Readonly<Pick<ChatMessage, "channel" | "seq">>): boolean {
  return !inRanges(player.unheard?.[m.channel], m.seq);
}

/** `ranges` with `seq` added: it extends the last range when it follows on, so a deaf or comatose stretch stays one range. */
export function withSeq(ranges: readonly SeqRange[], seq: number): SeqRange[] {
  const last = ranges.at(-1);
  if (last && last[1] === seq) return [...ranges.slice(0, -1), [last[0], seq + 1]];
  return [...ranges, [seq, seq + 1]];
}

/** Whether `seq` is in one of `ranges`. */
export function inRanges(ranges: readonly SeqRange[] | undefined, seq: number): boolean {
  return (ranges ?? []).some(([from, to]) => seq >= from && seq < to);
}

/** How many positions from `from` (inclusive) to `to` (exclusive) are in `ranges`. */
export function countInRanges(ranges: readonly SeqRange[] | undefined, from: number, to: number): number {
  let n = 0;
  for (const [a, b] of ranges ?? []) n += Math.max(0, Math.min(b, to) - Math.max(a, from));
  return n;
}

/**
 * Channels a player may read. The living read what they can post to, plus the Announcements channel wherever they
 * read global chat (#581); the dead read global chat, Announcements and the feature threads without an iTrackie, their
 * death room's chat frozen at death (#605, owner 2026-12-05), and a dead Mush also the Mush channel. Private channels
 * are never theirs, though they stay a member until their death is known (#465). Once the game has ended, read-only (`chatChannels` is empty), the living read what they
 * could post to with an iTrackie and the dead keep their set (owner, 2026-12-19).
 */
export function readChannels(state: Readonly<GameState>, player: Readonly<PlayerState>): ChannelId[] {
  if (state.phase === "ended" && player.alive) return [...withITrackie(state, player), ANNOUNCEMENTS_CHANNEL];
  if (isComatose(player)) return [];
  if (player.alive) {
    const posts = chatChannels(state, player);
    return posts.includes("global") ? [...posts, ANNOUNCEMENTS_CHANNEL] : posts;
  }
  const deathRoom: ChannelId[] = player.deathCutoff ? [roomChannel(player.deathCutoff.room)] : [];
  const mush: ChannelId[] = player.role === "mush" ? [MUSH_CHANNEL] : [];
  return [...deathRoom, ...CHAT_CHANNELS, ANNOUNCEMENTS_CHANNEL, ...threadIds(state), ...mush, GRAVEYARD_CHANNEL];
}

/**
 * Threads go wherever global chat goes, and so do shared planets' threads: they have their feature's access (owner,
 * 2026-10-31), which is global chat's.
 */
const threadIds = (state: Readonly<GameState>): (ThreadId | SharedPlanetId)[] => [...state.threads.map((t) => t.id), ...state.sharedPlanets.map((s) => s.id)];

/**
 * Channels a player may post to (and so read). The dead post only in the graveyard. Global chat and every feature thread
 * need your own iTrackie, in your inventory or on your room's floor (owner, 2026-12-28), a working Rebel Blaster in your
 * inventory, or a ship you're flying in space. Walk away from it and you lose them; get it back and you see the whole
 * history. Someone else's iTrackie gives nothing (owner, 2026-12-27, #916).
 */
export function chatChannels(state: Readonly<GameState>, player: Readonly<PlayerState>): ChannelId[] {
  if (state.phase !== "playing" || isComatose(player)) return [];
  // The graveyard is the one place the dead may post (decided 2026-10-17), and no iTrackie is needed.
  if (!player.alive) return [GRAVEYARD_CHANNEL];
  // The Mush channel is a link between the Mush, not a device: no iTrackie needed (decided 2026-10-16).
  const mush: ChannelId[] = player.role === "mush" ? [MUSH_CHANNEL] : [];
  // Room chat is verbal communication in your current room: no iTrackie needed, living only (owner, 2026-11-28).
  const rooms = roomChannelsOf(state, player);
  // A working Rebel Blaster carried stands in for it too, whoever carries it (owner, 2026-12-07).
  const carried = itemsIn(state, { kind: "player", id: player.id });
  const hasRebelBlaster = carried.some((i) => i.type === REBEL_BLASTER_ITEM && isWorking(i));
  // Being aboard a patrol ship or the Pasiphae while it flies in space stands in too, for chat only: not on a planet, and
  // not for tracking the Daedalus (`hasITrackie` in `viewFor`) (owner, 2026-12-18).
  const flying = shipsInFlight(state).some((s) => s.id === player.room);
  // Luyten-Ceti's brain probes stand in for the iTrackie once that rebel base is reached (owner, 2026-10-21).
  const reachesEveryone = hasITrackie(state, player) || hasRebelBlaster || flying || noITrackieNeeded(state);
  if (!reachesEveryone) return [...rooms, ...mush];
  return withITrackie(state, player);
}

/** The room chats a living player hears and speaks in: their own room's, and the one they watch through a camera (#713). */
function roomChannelsOf(state: Readonly<GameState>, player: Readonly<PlayerState>): RoomChannelId[] {
  return perceivedRooms(state, player).map(({ room }) => roomChannel(room));
}

/** What a player reads and posts to with an iTrackie, and what a Radio Piracy hack on theirs reaches, alive or dead (radioPiracy.ts): their room (and the one they watch), global chat, the threads, the Mush channel for a Mush, their private channels. */
export function withITrackie(state: Readonly<GameState>, player: Readonly<PlayerState>): ChannelId[] {
  const mush: ChannelId[] = player.role === "mush" ? [MUSH_CHANNEL] : [];
  return [...roomChannelsOf(state, player), ...CHAT_CHANNELS, ...threadIds(state), ...mush, ...state.channels.filter((c) => c.members.includes(player.id)).map((c) => c.id)];
}

export function sendChat(state: GameState, playerId: PlayerId, channel: ChannelId, text: string): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p) return { ok: false, error: "unknown_player" };
  if (!chatChannels(state, p).includes(channel)) return { ok: false, error: "cant_post" };
  // Astrophysics has no general thread, only one per planet (owner, 2026-12-09, #675).
  if (channel === "astrophysics") return { ok: false, error: "cant_post" };
  // Torn Tongue: no post in any channel (owner, 2026-11-17).
  if (isMute(p)) return { ok: false, error: "cant_speak" };
  if (text.trim().length > MAX_CHAT_LENGTH) return { ok: false, error: "message_too_long" };
  // In the room they watch, the camera speaks for them (#713).
  const watched = watchedRoom(state, p);
  const viaCamera = watched !== undefined && channel === roomChannel(watched);
  // Missing Teeth drops letters (owner, 2026-11-22); a message left with nothing to say is refused as empty. Not through
  // a camera: the injury is public, so the missing letters would say whose message it is.
  const body = viaCamera ? text.trim() : spokenText(p, text.trim()).trim();
  if (!body) return { ok: false, error: "empty_message" };
  const overused = everyoneRefusal(state.cycle, p, channel, body);
  if (overused) return { ok: false, error: overused };

  const next: GameState = {
    ...state,
    players: clonePlayersForChat(state, body, p.id),
    chat: state.chat.map((m) => (m.at === undefined ? { ...m } : m)),
    chatSeq: { ...state.chatSeq },
    ...(channel === MUSH_CHANNEL && { mushChat: state.mushChat.map((c) => ({ ...c })) }),
    chatMarks: { ...state.chatMarks },
    chatOutbox: {
      sealed: state.chatOutbox.sealed.map((p) => ({ ...p, messages: p.messages.map((m) => ({ ...m })) })),
      dropped: [...state.chatOutbox.dropped],
      texts: [...state.chatOutbox.texts],
    },
    shipStats: { ...state.shipStats },
  };
  pushChat(next, channel, { from: p.id, ...(viaCamera && { viaCamera }), isBot: p.isBot, text: body });
  const sender = findPlayer(next, p.id)!;
  recordChatStats(next, sender, channel, body);
  if (channel === MUSH_CHANNEL) recordMushMessage(next);
  // #761: a message sent while in more private channels than the sender could be in without Polymath.
  if (hasSkill(sender, "polymath") && channelCount(next, sender.id) > channelLimit(next, withoutSkill(sender, "polymath"))) {
    recordStat(next, sender, "skill_polymath_extra_channel_messages");
  }
  return { ok: true, state: next };
}

/** Records total, per-channel, and character-count chat stats for one posted message (shared with `spoofChat`). */
export function recordChatStats(state: GameState, sender: PlayerState, channel: ChannelId, body: string): void {
  recordStat(state, sender, "chat_messages_total");
  recordStat(state, sender, "chat_characters_typed", body.length);
  if (channel === "global" || channel.startsWith("th-")) recordStat(state, sender, "chat_messages_global");
  else if (isRoomChannel(channel)) recordStat(state, sender, "chat_messages_room");
  else if (channel === MUSH_CHANNEL) recordStat(state, sender, "chat_messages_mush");
  else if (channel.startsWith("pc-")) recordStat(state, sender, "chat_messages_private");
  else if ((FEATURE_CHANNELS as readonly string[]).includes(channel) || channel.startsWith("sp-")) recordStat(state, sender, "chat_messages_feature");
}

/** Clones only the players `sendChat` / `pushChat` may mutate (`stats` for sender, `unheard` for deaf/comatose, `chatMentions` when `body` has `@`). */
function clonePlayersForChat(state: GameState, body: string, senderId: PlayerId): PlayerState[] {
  const hasMentions = body.includes("@");
  const needsClone = (pl: PlayerState) => pl.id === senderId || hasMentions || isDeaf(pl) || isComatose(pl);
  if (!state.players.some(needsClone)) return state.players;
  return state.players.map((pl) => {
    if (!needsClone(pl)) return pl;
    return {
      ...pl,
      ...(pl.id === senderId && { stats: { ...pl.stats } }),
      ...(pl.unheard && { unheard: { ...pl.unheard } }),
      ...(pl.chatMentions && { chatMentions: { ...pl.chatMentions } }),
    };
  });
}

/** A markdown task-list line: optional quote marks and indent, a list marker, then `[ ]` or `[x]`. */
const TASK_LINE = /^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])\s+\[)([ xX])(\])/;

/** The task-list items of `text` outside fenced code blocks: each one's 0-based line and whether it was typed ticked. */
export function taskLines(text: string): { line: number; ticked: boolean }[] {
  const tasks: { line: number; ticked: boolean }[] = [];
  let fence: string | null = null;
  text.split("\n").forEach((source, line) => {
    const marker = /^\s*(`{3,}|~{3,})/.exec(source)?.[1];
    if (marker) fence = fence === null ? marker[0]! : source.trimStart().startsWith(fence) ? null : fence;
    else if (fence === null) {
      const box = TASK_LINE.exec(source)?.[2];
      if (box !== undefined) tasks.push({ line, ticked: box !== " " });
    }
  });
  return tasks;
}

/**
 * `text` with each task line's box drawn from the ticks: `[x]` for a line in `checked`, `[ ]` for the others. Without
 * ticks (no entry: not a checklist, or a private channel since deleted), the text as typed. Every view uses it; the
 * state and the stored pages keep the text as typed.
 */
export function markedText(text: string, mark: Readonly<Pick<ChatMark, "tasks" | "checked">> | undefined): string {
  if (!mark) return text;
  const lines = text.split("\n");
  for (const line of mark.tasks) {
    if (lines[line] === undefined) continue;
    const box = mark.checked.includes(line) ? "x" : " ";
    lines[line] = lines[line].replace(TASK_LINE, (_, head: string, _mark: string, tail: string) => `${head}${box}${tail}`);
  }
  return lines.join("\n");
}

/**
 * Tick or untick a markdown checkbox in a message (`line` is the 0-based line of the item). Only the author may, and
 * only while they can still post to the channel. The ticks live in `chatMarks`, not the text (owner, 2026-11-06), so
 * this needs only the state and works the same on a message in any page, sealed or not.
 */
export function toggleCheckbox(state: GameState, playerId: PlayerId, channel: ChannelId, seq: number, line: number): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p) return fail("unknown_player");
  const key = chatMarkKey(channel, seq);
  const mark = Object.hasOwn(state.chatMarks, key) ? state.chatMarks[key] : undefined;
  if (!mark || !chatChannels(state, p).includes(channel)) return fail("message_not_found");
  if (mark.from !== p.id) return fail("message_not_yours");
  if (!mark.tasks.includes(line)) return fail("checkbox_not_found");

  const next = cloneState(state);
  const target = next.chatMarks[key]!;
  target.checked = target.checked.includes(line) ? target.checked.filter((l) => l !== line) : [...target.checked, line].sort((a, b) => a - b);
  return { ok: true, state: next };
}

// ---- Threads ---------------------------------------------------------------
// Discord-style threads under global chat (decided 2026-10-21). Anyone who can
// post in global chat may start one, on its own or from a global message (one
// thread per message), and its access is global chat's. No cap on how many.

/** A known emote counts as one character (`nameLength`, #526). */
export const MAX_THREAD_NAME_LENGTH = 40;

/**
 * `fromMessage` is a global message's `seq`. Global messages are never deleted, so any `seq` below the count exists.
 * A non-blank `text` is the thread's first message (#589), posted by `sendChat` under every chat rule: if it is
 * refused, so is the thread.
 */
export function createThread(state: GameState, playerId: PlayerId, rawName: string, fromMessage?: number, text?: string): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p || !chatChannels(state, p).includes("global")) return fail("thread_forbidden");
  // A name is one line.
  const name = rawName.replace(/\s+/g, " ").trim();
  if (!name || !nameFits(name, MAX_THREAD_NAME_LENGTH)) return fail("thread_name_invalid");
  if (fromMessage !== undefined) {
    if (!Number.isSafeInteger(fromMessage) || fromMessage < 0 || fromMessage >= (state.chatSeq.global ?? 0)) return fail("message_not_found");
    if (state.threads.some((t) => t.from === fromMessage)) return fail("thread_exists");
  }

  const next = cloneState(state);
  const id: ThreadId = `th-${next.nextThreadId++}`;
  next.threads.push({ id, name, ...(fromMessage !== undefined && { from: fromMessage }), createdBy: playerId, cycle: next.cycle });
  if (text === undefined || !text.trim()) return { ok: true, state: next };
  return sendChat(next, playerId, id, text);
}

// ---- Private channels ------------------------------------------------------
// Membership is the only access control (confirmed 2026-10-13): anyone in a
// channel may invite anyone, from any room, and new members see the history.
// Creating one and reading and posting need an iTrackie (chatChannels). Joining is
// immediate, with no accept step. The dead read and
// do nothing in them, but stay members, and can be invited, until their death is known (death.ts, #465). Errors are codes, not sentences (i18n rule 4).

/** A known emote counts as one character (`nameLength`, #526). */
export const MAX_CHANNEL_NAME_LENGTH = 24;

function channelCount(state: GameState, playerId: PlayerId): number {
  return state.channels.filter((c) => c.members.includes(playerId)).length;
}

/**
 * A player not known to be dead (#465) with no free channel slot (their own limit, after modifiers), so no invite can add them. Public to
 * everyone as `channelsFull` (#515, owner 2026-11-27): it tells others someone is full, never how many channels or which.
 */
export function channelsFull(state: GameState, player: PlayerState): boolean {
  return seemsAlive(player) && channelCount(state, player.id) >= channelLimit(state, player);
}

/**
 * Opens a channel with you in it, then adds each of `members` as if you had
 * invited them one by one: anyone an invite would refuse is skipped, so the
 * member list shows who got in and nothing more than a refused invite would.
 */
export function createChannel(state: GameState, playerId: PlayerId, rawName = "", members: readonly PlayerId[] = []): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p || !p.alive || isComatose(p) || state.phase !== "playing") return fail("channel_forbidden");
  // Torn Tongue: no new private channel either (owner, 2026-11-17).
  if (isMute(p)) return fail("cant_speak");
  // Opening a channel needs an iTrackie, or whatever stands in for one in chat (owner, 2026-11-27): the access to
  // global chat. Invites don't (the invitee reads once they hold one).
  if (!chatChannels(state, p).includes("global")) return fail("channel_needs_itrackie");
  const name = rawName.trim();
  if (!nameFits(name, MAX_CHANNEL_NAME_LENGTH)) return fail("channel_name_invalid");
  if (channelCount(state, playerId) >= channelLimit(state, p)) return fail("channel_limit_reached");

  const next = cloneState(state);
  const id: PrivateChannelId = `pc-${next.nextChannelId++}`;
  const channel = { id, name, members: [playerId], createdBy: playerId, ...dayOf(next) };
  next.channels.push(channel);
  const creator = findPlayer(next, playerId)!;
  recordStat(next, creator, "private_channels_created");
  let invited = 0;
  for (const m of members) {
    if (canJoin(next, channel.members, m)) {
      join(next, channel, m);
      invited++;
    }
  }
  if (invited > 0) recordStat(next, creator, "channel_invites_sent", invited);
  return { ok: true, state: next };
}

/**
 * Any member can invite any player not known to be dead: an unknown-dead one really joins (owner, 2026-12-06, #465). Every failure on the invitee's side
 * gets the same error; whether someone is full is public anyway (`channelsFull`
 * in the view, #515), how many channels they are in is not.
 */
export function inviteToChannel(state: GameState, playerId: PlayerId, channelId: PrivateChannelId, inviteeId: PlayerId): ActionResult {
  const p = findPlayer(state, playerId);
  const channel = state.channels.find((c) => c.id === channelId);
  if (!p || !p.alive || isComatose(p) || state.phase !== "playing" || !channel?.members.includes(playerId)) return fail("channel_forbidden");
  if (!canJoin(state, channel.members, inviteeId)) return fail("channel_invite_refused");
  const next = cloneState(state);
  join(next, next.channels.find((c) => c.id === channelId)!, inviteeId);
  recordStat(next, findPlayer(next, playerId)!, "channel_invites_sent");
  return { ok: true, state: next };
}

/** Adds a member and posts "X joined the discussion" in the channel (the line eMush posts). Mutates a cloned state. */
function join(state: GameState, channel: GameState["channels"][number], playerId: PlayerId): void {
  channel.members.push(playerId);
  const character = findPlayer(state, playerId)!.character;
  pushChat(state, channel.id, { from: null, isBot: false, text: "", system: { key: "channelJoined", params: { name: character } } });
}

/** Whether a player not known to be dead (#465), outside the channel, has a free channel slot. */
function canJoin(state: GameState, members: readonly PlayerId[], inviteeId: PlayerId): boolean {
  const invitee = findPlayer(state, inviteeId);
  return !!invitee && seemsAlive(invitee) && !members.includes(inviteeId) && channelCount(state, inviteeId) < channelLimit(state, invitee);
}

/** The last member to leave deletes the channel and its messages; otherwise the rest see "X left the discussion". */
export function leaveChannel(state: GameState, playerId: PlayerId, channelId: PrivateChannelId): ActionResult {
  const p = findPlayer(state, playerId);
  const channel = state.channels.find((c) => c.id === channelId);
  if (!p?.alive || isComatose(p) || !channel?.members.includes(playerId)) return fail("channel_forbidden");
  const next = cloneState(state);
  if (removeFromChannel(next, channelId, playerId)) {
    pushChat(next, channelId, { from: null, isBot: false, text: "", system: { key: "channelLeft", params: { name: p.character } } });
  }
  return { ok: true, state: next };
}

/**
 * Renames a private channel. Only its creator may, while alive, non-comatose, and still a member during play.
 * Blank input clears the name so it reverts to its default "Day N, Cycle M" label. Posts a system message in the
 * channel when the name changes.
 */
export function renameChannel(state: GameState, playerId: PlayerId, channelId: PrivateChannelId, rawName: string): ActionResult {
  const p = findPlayer(state, playerId);
  const channel = state.channels.find((c) => c.id === channelId);
  if (!p || !p.alive || isComatose(p) || state.phase !== "playing" || !channel?.members.includes(playerId) || channel.createdBy !== playerId) {
    return fail("channel_forbidden");
  }
  const name = rawName.replace(/\s+/g, " ").trim();
  if (!nameFits(name, MAX_CHANNEL_NAME_LENGTH)) return fail("channel_name_invalid");
  if (name === channel.name) return { ok: true, state };
  const next = cloneState(state);
  next.channels.find((c) => c.id === channelId)!.name = name;
  pushChat(next, channelId, {
    from: null,
    isBot: false,
    text: "",
    system: name
      ? { key: "channelRenamed", params: { name: p.character, channelName: name } }
      : { key: "channelNameCleared", params: { name: p.character } },
  });
  return { ok: true, state: next };
}

