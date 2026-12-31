import type { CharacterId } from "../characters.ts";
import type { ItemTypeId } from "../itemIds.ts";
import type { MerchantDeal } from "../merchants.ts";
import type { PlanetTag } from "../planets.ts";
import type { ProjectId } from "../projects.ts";
import type { LogParams, PlayerId, RoomId } from "../types.ts";

/**
 * Crew-wide threads, one per ship feature, with the same permissions as global
 * chat (decided 2026-10-13). Order is the order the client lists them in.
 */
export const FEATURE_CHANNELS = ["botany", "research", "inventory", "space_battle", "comms", "pilgred", "neron", "astrophysics", "dirtiness"] as const;
export type FeatureChannel = (typeof FEATURE_CHANNELS)[number];
export type ChatChannel = "global" | FeatureChannel;
export const CHAT_CHANNELS: readonly ChatChannel[] = ["global", ...FEATURE_CHANNELS];

/**
 * The Mush's own channel. Only living Mush read or post (see chatChannels); the
 * game also posts system messages here when a human's contamination rises.
 */
export const MUSH_CHANNEL = "mush";

/** The graveyard: only the dead read or post (decided 2026-10-17). */
export const GRAVEYARD_CHANNEL = "graveyard";

/**
 * NERON's announcements and the general announcements (owner, 2026-12-02, #581): read like global chat, but nobody
 * chats in it. Only the game posts here (`neronAnnounce`, `postAnnouncement`).
 */
export const ANNOUNCEMENTS_CHANNEL = "announcements";

/** Id of a player-made private channel (`pc-1`, `pc-2`, ...). Never collides with a ChatChannel name. */
export type PrivateChannelId = `pc-${number}`;
/** Id of a thread under global chat (`th-1`, `th-2`, ...). */
export type ThreadId = `th-${number}`;
/** Id of a shared planet's entry in the Astrophysics feature, which is also its discussion thread (`sp-1`, ...). */
export type SharedPlanetId = `sp-${number}`;
/** Id of a room's verbal chat channel (`room-BRIDGE`, ...). Never contains a colon (see `chatMarkKey`). */
export type RoomChannelId = `room-${RoomId}`;
/** Anything a chat message can be posted to. */
export type ChannelId = ChatChannel | typeof ANNOUNCEMENTS_CHANNEL | typeof MUSH_CHANNEL | typeof GRAVEYARD_CHANNEL | PrivateChannelId | ThreadId | SharedPlanetId | RoomChannelId;

/**
 * A planet a player shared from the Astro terminal (owner, 2026-10-31): their own free text about it, never parsed,
 * listed in the Astrophysics feature with its own discussion thread (the entry's id is the thread's channel). Sent to
 * whoever can read the Astrophysics feature, without the planet it came from (see `SharedPlanetState`).
 * `name` is the planet's true name, never edited; `sectors` has one slot per sector of the planet when it was shared
 * (its true size), each the tag the sharer chose or null for unknown, lies included (owner, 2026-11-19,
 * docs/plans/archive/expedition-ui.md).
 */
export interface SharedPlanet {
  id: SharedPlanetId;
  name: string;
  sectors: (PlanetTag | null)[];
  /** Empty, and `by` null, on an entry entering orbit created that nobody has shared since (#675). */
  text: string;
  by: PlayerId | null;
  /** Day and cycle of that day of the latest share (or of the orbit that created it): sharing the planet again replaces the text. */
  day: number;
  cycleOfDay: number;
  /** "No longer applicable": the planet was lost (a travel, leaving orbit). Entries are never removed. */
  stale: boolean;
}

/** One plant row in a greenhouse status shared from the Hydroponics center (`PLANT_CONTROLLER`, sharedPlants.ts). */
export interface SharedPlantRow {
  /** Fruit species id (`fruit_banana`, `fruit01`–`fruit12`, or `graft_fruitXX_fruitYY`). */
  species: ItemTypeId;
  /** Effects claimed by the sharer, newline-separated (moderated free text, editable so players can lie). */
  effects: string;
  /** Thirst claimed by the sharer: 0 none, 1 thirsty, 2 dried out. */
  thirst: 0 | 1 | 2;
  /** Cycles diseased claimed by the sharer, or null if not claimed diseased (screens show it as cycles left, `sharedCyclesLeft`). */
  sickCycles: number | null;
  /** Whether the sharer claims the plant is young. */
  young: boolean;
}

/**
 * The latest greenhouse plant status shared from the Hydroponics center (`PLANT_CONTROLLER`, sharedPlants.ts), pinned
 * above the Botany feature thread. Sharing again replaces it. Sent to whoever can read the Botany feature.
 */
export interface SharedPlantStatus {
  plants: SharedPlantRow[];
  /** Optional free-text note (moderated). */
  text: string;
  by: PlayerId;
  day: number;
  cycleOfDay: number;
}

/**
 * Latest PILGRED repair progress shared from the PILGRED terminal in the PILGRED feature (sharedPilgred.ts):
 * an editable progress percent (lies allowed) and optional free-text note, pinned above the PILGRED thread.
 */
export interface SharedPilgredStatus {
  /** Claimed repair percent (integer 0..PILGRED_COMPLETE). */
  percent: number;
  /** Optional free-text note (moderated). */
  text: string;
  by: PlayerId;
  day: number;
  cycleOfDay: number;
}

/** Chat among the members only. Anyone in it may invite others; it ends when the last member leaves. */
export interface PrivateChannel {
  id: PrivateChannelId;
  /** Blank when the creator gave none; clients then list the members' usernames, comma separated (owner, 2026-12-18), or "Day N, Cycle M" from `day` and `cycleOfDay` if no member is known. */
  name: string;
  members: PlayerId[];
  createdBy: PlayerId;
  /**
   * The creator died or left (owner, 2026-10-31): its open plan was cancelled and no plan can be posted in it again.
   * Absent while the creator is still a member. The channel itself keeps working for chat.
   */
  planningClosed?: true;
  /** Day and cycle of that day when it was opened. */
  day: number;
  cycleOfDay: number;
}

/**
 * A Discord-style thread under global chat (decided 2026-10-21): named, started
 * from a global message or on its own, with global chat's read and post access.
 * No cap on how many; the server's chat rate limit is the only brake.
 */
export interface ChatThread {
  id: ThreadId;
  name: string;
  /** The `seq` of the global message it was started from. At most one thread per message. */
  from?: number;
  createdBy: PlayerId;
  cycle: number;
}

/** NERON's mood when it posted an announcement (#555): inhibited is neutral, with a chance of crazy; uninhibited is NERON with its AI inhibitors off. */
export type NeronMood = "neutral" | "crazy" | "uninhibited";

/**
 * A system message: the client translates `key` with `params`, like a log entry. A NERON announcement with mood lines
 * (neronMood.ts, #555) also keeps the mood NERON had when it posted (`mood`; absent when neutral), the mood line chosen then (`line`, a key
 * under `neronLines` shown instead of `key`'s neutral text; absent when that mood has no line of its own) and each
 * quip's index into its pool (`quips`, one per pool the line names), so the line never changes afterwards.
 */
export interface SystemMessage {
  key: string;
  params?: LogParams;
  mood?: NeronMood;
  line?: string;
  quips?: number[];
}

export interface ChatMessage {
  /**
   * Increasing per game, across channels; never reused. The server, the record and the replay use it. A live view
   * never carries it (`ChatLine`): a gap in it would show that someone posted where you can't read.
   */
  id: number;
  /** Position in its channel, 0, 1, 2… with no gaps (#355). Page n holds `seq` n·50 to n·50+49 (`CHAT_PAGE`). */
  seq: number;
  cycle: number;
  /** Wall-clock ms when the server recorded it (stamped by GameRoom; the rules have no clock). Missing on older games. */
  at?: number;
  channel: ChannelId;
  /** Null for a system message posted by the game, and in views for a message with `viaCamera`. */
  from: PlayerId | null;
  /**
   * Posted through a camera by a Watchman watching the room (watching.ts, #713). The stored message keeps its real
   * sender in `from` for moderators and all-seeing replays; every view shows the camera instead (`messageView`).
   */
  viaCamera?: true;
  isBot: boolean;
  /** Empty for a system message, which carries `system` instead. */
  text: string;
  /** A system message: the client translates `key` with `params`, like a log entry. */
  system?: SystemMessage;
  /**
   * A general announcement's entry in global chat (announcement.ts, #393): the `Announcement.id` it carries. Only
   * `postAnnouncement` sets it, so no chat message or markdown can look like one.
   */
  announcement?: number;
  /**
   * A NERON project share's cards (sharedProjects.ts), left to right, with the system message naming the sharer. Only
   * `shareProjects` sets it.
   */
  projects?: SharedProjectCard[];
  /**
   * A merchant trade share's card (sharedTrades.ts): the merchant's name and its deals when shared, with the system
   * message naming the sharer. Only `shareTrade` sets it.
   */
  trade?: SharedTrade;
}

/** A merchant's deals as shared in the Comms feature (sharedTrades.ts): its name and every deal, in order. */
export interface SharedTrade {
  name: { key: string; params?: LogParams };
  deals: MerchantDeal[];
}

/** One project card in a NERON project share (sharedProjects.ts): its true progress when shared. */
export interface SharedProjectCard {
  project: ProjectId;
  /** Percent done, 0..PROJECT_COMPLETE. */
  percent: number;
}

/**
 * The latest NERON project share (sharedProjects.ts): its cards, the offered projects' true progress then, and who
 * shared it and when. Kept so the NERON projects tracker can show those percentages away from the core.
 */
export interface SharedProjectsStatus {
  cards: SharedProjectCard[];
  by: PlayerId;
  day: number;
  cycleOfDay: number;
}

/** Which carried item a general announcement is posted from (#393, #581). */
export type AnnounceSource = "itrackie" | "megaphone";

/** Which sources the viewer may post a general announcement from now (`PlayerView.announceFrom`). */
export interface AnnounceFrom {
  itrackie: boolean;
  megaphone: boolean;
}

/**
 * The ship's one general announcement (announcement.ts, #393; owner, 2026-11-28): free text a player with Comms Officer
 * access or a Megaphone posted. Public: every view carries it. A new one replaces it; it outlives its author and their title.
 */
export interface Announcement {
  /** 1, 2, 3… one per announcement posted this game. The pop-up shows once per id (`PlayerState.announcementSeen`). */
  id: number;
  /** As moderated, like chat (markdown). */
  text: string;
  /** The author's body. */
  by: PlayerId;
  /** The author's character when they posted, shown on it even after they die or a Transfer moves their mind. */
  character: CharacterId;
  cycle: number;
}

/** A chat message as a live view carries it: no game-wide `id` (see `ChatMessage.id`). Named by `channel` and `seq`. */
export type ChatLine = Omit<ChatMessage, "id">;

/**
 * Which task lines of a checklist message are ticked (#355, docs/plans/archive/chat-pages.md phase 2). Kept in the state beside
 * the chat (`GameState.chatMarks`), so a message's text stays as typed and a sealed page is never written again. Every
 * view applies it to the text (`markedText`).
 */
export interface ChatMark {
  /** The author: only they may tick. */
  from: PlayerId;
  /** The 0-based lines that are task items outside code fences (`taskLines`, chat.ts), ascending. */
  tasks: number[];
  /** The task lines ticked now, ascending. */
  checked: number[];
}

/** A full page that left the state, for the server to store (`chatPageKey`). */
export interface SealedChatPage {
  channel: ChannelId;
  page: number;
  messages: ChatMessage[];
}

/**
 * Who wrote a joke or a post-it, and which joke a log line told (#978), so a report reaches the writer. `writer` is a
 * mind (`PlayerState.mind`) and `line` a `LogEntry.id`. For the server's storage only: never in a view or a replay.
 */
export type WrittenText =
  | { kind: "joke"; id: string; writer: PlayerId; cycle: number }
  | { kind: "post_it"; id: string; writer: PlayerId; cycle: number }
  | { kind: "heard"; line: number; joke: string };

/**
 * What the rules hand the server to store (#355): pages that sealed, private channels deleted with how many pages
 * they had stored, and who wrote the jokes and post-its (#978). The server empties it after every input (`takeChatOutbox`); the rules never read storage.
 */
export interface ChatOutbox {
  sealed: SealedChatPage[];
  dropped: { channel: ChannelId; pages: number }[];
  texts: WrittenText[];
}

/** A run of a channel's messages by position, `from` inclusive to `to` exclusive (`ChatMessage.seq`). */
export type SeqRange = [from: number, to: number];
