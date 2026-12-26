// What a public spectator sees of a running ship (#844): the ship's busiest room as a plain human standing in it would
// see it, with nothing to do or say. Spectators are logged-in accounts without a seat, and dead players (owner,
// 2026-12-25). A dead Mush watching a teammate is spectatorView.ts.
//
// Everything here takes the DELAYED full view, eight cycles old (#845), and decides from it alone: which room, which
// channels, which messages and which ticks. Never pass it the live state. The one thing newer than the delayed state is
// a count of room chat messages per room, which breaks the camera's ties (owner, 2026-12-25). This is the only door
// from a running game to the replay's room camera (replayView.ts), which Biome keeps out of `server/src`; all-seeing is
// fixed off.

import { chatPageOf } from "./chat.ts";
import { daedalusRooms } from "./fire.ts";
import type { FullView } from "./fullView.ts";
import { isInactive } from "./inactivity.ts";
import { replayChatPage, replayRoomChatAccess, roomViewFor } from "./replayView.ts";
import type { LobbyLanguage } from "./lobby.ts";
import { isComatose } from "./statuses.ts";
import type { ChannelId, ChatLine, ChatMessage, GameState, PlayerView, RoomId } from "./types.ts";

/** How far behind the present spectators are, in the ship's own cycle lengths: 24 hours at the default 3 (owner, 2026-12-25, #845). */
export const SPECTATOR_DELAY_CYCLES = 8;

/**
 * A running multiplayer ship anyone may see listed (#846): `id` is its room, `day` its day eight cycles ago, never the
 * present one. Nothing else about the ship, its players included.
 */
export interface WatchableShip {
  id: string;
  /** The lobby it launched from; null for a room launched without one. */
  language: LobbyLanguage | null;
  day: number;
}

/** `GET /api/watch`: the ships old enough to watch, newest first. */
export interface WatchableShipsResponse {
  ships: WatchableShip[];
}

/** How long the camera stays on a room before it may move, in game time (ms). */
export const CAMERA_STAY_MS = 60_000;

/** Where the spectator camera is, and the game time (`GameState.now`) it got there. */
export interface SpectatorCamera {
  room: RoomId;
  since: number;
}

/** Fewer people than this in a room (`peopleIn`), and it is never shown (owner, 2026-12-25). */
const MIN_PEOPLE = 2;

/** How many people the camera counts in `room`: the living, without the comatose and the inactive (owner, 2026-12-25). */
const peopleIn = (state: Readonly<Pick<GameState, "players">>, room: RoomId): number =>
  state.players.filter((p) => p.alive && p.room === room && !isComatose(p) && !isInactive(p)).length;

/**
 * The camera at `state`, given where it was (`previous`; null when it had no room): the room of the ship with the most
 * people (`peopleIn`), or null when no room has two. Crafts, planets and space aren't rooms of the ship.
 *
 * It moves only to a room with strictly more people than its own, and stays at least `CAMERA_STAY_MS`, but leaves at
 * once when its own room drops below two. When it picks between tied rooms, the one with more messages in `chatAhead`
 * wins, then the first in ship order. `chatAhead` is how many room chat messages each room gets between the delayed
 * state and the present (absent is 0): counts only, never the messages. Returns `previous` itself when the camera stays.
 */
export function busiestRoom(
  state: Readonly<Pick<GameState, "config" | "players" | "now">>,
  previous: Readonly<SpectatorCamera> | null,
  chatAhead: Readonly<Partial<Record<RoomId, number>>>,
): SpectatorCamera | null {
  const current = previous ? peopleIn(state, previous.room) : 0;
  const settled = previous !== null && current >= MIN_PEOPLE;
  if (settled && state.now - previous.since < CAMERA_STAY_MS) return previous;
  const atLeast = settled ? current + 1 : MIN_PEOPLE;
  let best: { room: RoomId; people: number; chat: number } | null = null;
  for (const room of daedalusRooms(state as GameState)) {
    const people = peopleIn(state, room);
    if (people < atLeast) continue;
    const chat = chatAhead[room] ?? 0;
    if (!best || people > best.people || (people === best.people && chat > best.chat)) best = { room, people, chat };
  }
  if (best) return { room: best.room, since: state.now };
  return settled ? previous : null;
}

/** Whether spectators may be shown `room` at all: the game is running, and `busiestRoom` could pick the room. */
const canShow = (full: Readonly<FullView>, room: RoomId): boolean => full.phase === "playing" && peopleIn(full, room) >= MIN_PEOPLE;

/**
 * The view every spectator of the ship gets with the camera on `room`. Null once the game has ended (its end screen
 * names accounts and roles; the replay takes over), and for a room with fewer than two people (`peopleIn`), which
 * `busiestRoom` never picks: a secret action's busy bar there would have no witness. With no room to show,
 * spectators get no view at all, only that there is none (#845). Log line and chat message ids are left out as in
 * `viewFor`: a gap in them would show that something hidden was written.
 */
export function publicSpectatorView(full: Readonly<FullView>, room: RoomId): PlayerView | null {
  if (!canShow(full, room)) return null;
  const { view } = roomViewFor(full, room, false);
  return {
    ...view,
    log: view.log.map(({ id: _id, ...line }) => line),
    chat: view.chat.map(({ id: _id, ...line }) => line),
  };
}

/**
 * Where page `page` of `channel` is for a spectator with the camera on `room` (as `chatPageSource` for a seat): in the
 * delayed view, in storage, or null when they may not have it (a channel they can't see now, a page not begun at the
 * delayed state, or a room or game `publicSpectatorView` refuses). One null for every refusal. Read storage only after
 * this says "stored".
 */
export function publicSpectatorPageSource(full: Readonly<FullView>, room: RoomId, channel: ChannelId, page: number): "state" | "stored" | null {
  if (!canShow(full, room) || !Number.isSafeInteger(page) || page < 0) return null;
  const access = replayRoomChatAccess(full, room, false);
  if (access === "all" || !("channels" in access) || !access.channels.has(channel)) return null;
  const count = full.chatSeq[channel] ?? 0;
  const last = chatPageOf(count - 1);
  if (count === 0 || page > last) return null;
  return page >= last - 1 ? "state" : "stored";
}

/**
 * Page `page` of `channel` for a spectator with the camera on `room`, without message ids, or null for every refusal
 * (`publicSpectatorPageSource`). `stored` is the page as the server stored it, needed only for a "stored" page. It may
 * have been written after the delayed state: later messages are dropped, and the ticks are the delayed state's.
 */
export function publicSpectatorPage(
  full: Readonly<FullView>,
  room: RoomId,
  channel: ChannelId,
  page: number,
  stored?: readonly ChatMessage[],
): ChatLine[] | null {
  const source = publicSpectatorPageSource(full, room, channel, page);
  const messages = source === "state" ? full.chat : source === "stored" ? stored : undefined;
  if (!messages) return null;
  return replayChatPage(full, messages, channel, page, replayRoomChatAccess(full, room, false)).map(({ id: _id, ...line }) => line);
}
