// What a public spectator sees of a running ship (#844): the ship's busiest room as a plain human standing in it would
// see it, with nothing to do or say. Spectators are logged-in accounts without a seat, and dead players (owner,
// 2026-12-25). A dead Mush watching a teammate is spectatorView.ts.
//
// Everything here takes the DELAYED full view, four cycles old (#845), and decides from it alone: which room, which
// channels, which messages and which ticks. Never pass it the live state. This is the only door from a running game to
// the replay's room camera (replayView.ts), which Biome keeps out of `server/src`; all-seeing is fixed off.

import { actionItemType, actionVisibility } from "./actions.ts";
import { chatPageOf } from "./chat.ts";
import { daedalusRooms } from "./fire.ts";
import { stateOfFull, type FullView } from "./fullView.ts";
import { replayChatPage, replayRoomChatAccess, roomViewFor } from "./replayView.ts";
import type { ChannelId, ChatLine, ChatMessage, GameState, PlayerId, PlayerView, RoomId } from "./types.ts";

/** How long the camera stays on a room before it may move, in game time (ms). */
export const CAMERA_STAY_MS = 60_000;

/** Where the spectator camera is, and the game time (`GameState.now`) it got there. */
export interface SpectatorCamera {
  room: RoomId;
  since: number;
}

/**
 * The camera at `state`, given where it was (`previous`; null when it has no room yet): the room of the ship with the
 * most living people. It moves only to a room with strictly more people than its own, and stays at least
 * `CAMERA_STAY_MS`. Ties go to the first room in ship order. Crafts, planets and space aren't rooms of the ship.
 * Returns `previous` itself when the camera stays.
 */
export function busiestRoom(state: Readonly<Pick<GameState, "config" | "players" | "now">>, previous: Readonly<SpectatorCamera> | null): SpectatorCamera {
  if (previous && state.now - previous.since < CAMERA_STAY_MS) return previous;
  const people = (room: RoomId) => state.players.filter((p) => p.alive && p.room === room).length;
  const rooms = daedalusRooms(state as GameState);
  let best = previous?.room ?? rooms[0]!;
  let most = people(best);
  for (const room of rooms) {
    const count = people(room);
    if (count > most) [best, most] = [room, count];
  }
  return previous?.room === best ? previous : { room: best, since: state.now };
}

/**
 * The view every spectator of the ship gets with the camera on `room`, or null once the game has ended (its end screen
 * names accounts and roles; the replay takes over). Log line and chat message ids are left out as in `viewFor`: a gap
 * in them would show that something hidden was written.
 */
export function publicSpectatorView(full: Readonly<FullView>, room: RoomId): PlayerView | null {
  if (full.phase !== "playing") return null;
  const { view } = roomViewFor(full, room, false);
  const unseen = unwitnessedBusy(stateOfFull(full), room);
  return {
    ...view,
    players: view.players.map((p) => {
      if (p.id !== unseen) return p;
      const { busy: _busy, ...rest } = p;
      return rest;
    }),
    log: view.log.map(({ id: _id, ...line }) => line),
    chat: view.chat.map(({ id: _id, ...line }) => line),
  };
}

/**
 * Who is alone in `room` and busy with a secret or covert action, if anyone. A person standing there would see the bar,
 * but would also be a witness; the spectator isn't one, so the bar would show an action nobody aboard knows of.
 */
function unwitnessedBusy(state: Readonly<GameState>, room: RoomId): PlayerId | undefined {
  const here = state.players.filter((p) => p.alive && p.room === room);
  const [actor] = here;
  // An Outcast's secret actions are public room history anyway (anathema.ts).
  if (here.length !== 1 || !actor?.current || actor.outcastBy !== undefined) return undefined;
  const { action } = actor.current;
  return actionVisibility(action.type, actor, actionItemType(state.items, action)) === "public" ? undefined : actor.id;
}

/**
 * Where page `page` of `channel` is for a spectator with the camera on `room` (as `chatPageSource` for a seat): in the
 * delayed view, in storage, or null when they may not have it (a channel they can't see now, a page not begun at the
 * delayed state, or an ended game). One null for every refusal. Read storage only after this says "stored".
 */
export function publicSpectatorPageSource(full: Readonly<FullView>, room: RoomId, channel: ChannelId, page: number): "state" | "stored" | null {
  if (full.phase !== "playing" || !Number.isSafeInteger(page) || page < 0) return null;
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
