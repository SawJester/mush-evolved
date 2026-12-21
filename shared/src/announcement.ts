// ---- General announcements (#393, #581; owner, 2026-11-28, 2026-12-02) ----------------------------------------------
// The Comms Officer's "Annonce Générale": one free-text announcement for the whole ship at a time. Two sources grant
// it (0 AP, from any room, no cap; a mute player can't):
// - iTrackie: a working iTrackie in your inventory plus Comms Officer access (`hasTitleAccess`: the holder, a hack of
//   the Com center they stand at, the freeHacking cheat). Luyten-Ceti's brain probes don't stand in for it here.
// - Megaphone: a carried Megaphone (no iTrackie needed; Mush included; reusable).
// A Comms Officer carrying a Megaphone gets both buttons; they do the same thing. A new announcement replaces the last
// and outlives its author and their title. It goes into the announcements channel (`ChatMessage.announcement`) and
// stays in every view (`PlayerView.announcement`); each player's pop-up shows once per announcement
// (`PlayerState.announcementSeen`). Free text, so posting is a direct input the server moderates first (like chat),
// not an enumerable Action.

import { MAX_CHAT_LENGTH, pushChat } from "./chat.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { ITRACKIE_ITEM } from "./itemIds.ts";
import { isWorking, itemsIn } from "./items.ts";
import { isMute, spokenText } from "./modifiers.ts";
import { isComatose } from "./statuses.ts";
import { recordStat } from "./stats.ts";
import { hasTitleAccess } from "./titles.ts";
import { ANNOUNCEMENTS_CHANNEL, type AnnounceFrom, type AnnounceSource, type GameState, type PlayerId, type PlayerState } from "./types.ts";

/** The item that lets anyone post (Haut-Parleur). Reusable: posting never uses it up. */
export const MEGAPHONE_ITEM = "megaphone";

/** Whether `player` carries a Megaphone (in their inventory, not on the floor). */
export function carriesMegaphone(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  return itemsIn(state, { kind: "player", id: player.id }).some((i) => i.type === MEGAPHONE_ITEM);
}

/**
 * Which sources `player` may post a general announcement from now (`PlayerView.announceFrom`):
 * - `itrackie`: carrying a working iTrackie and holding Comms Officer access;
 * - `megaphone`: carrying a Megaphone (no iTrackie needed, Mush included).
 * Both require the player to be alive, awake, in play, and not mute.
 */
export function announceFrom(state: Readonly<GameState>, player: Readonly<PlayerState>): AnnounceFrom {
  if (state.phase !== "playing" || !player.alive || isComatose(player) || isMute(player)) {
    return { itrackie: false, megaphone: false };
  }
  const hasWorkingITrackie = itemsIn(state, { kind: "player", id: player.id }).some((i) => i.type === ITRACKIE_ITEM && isWorking(i));
  return {
    itrackie: hasWorkingITrackie && hasTitleAccess(state, player, "comms_officer"),
    megaphone: carriesMegaphone(state, player),
  };
}

/** Whether `player` may post a general announcement from `source` now. */
export function canAnnounceFrom(state: Readonly<GameState>, player: Readonly<PlayerState>, source: AnnounceSource): boolean {
  return announceFrom(state, player)[source];
}

/**
 * Posts `text` (already moderated by the server) as the ship's general announcement from `source`, replacing the
 * current one, with its entry in the announcements channel. The author has seen it: they get a confirmation, not the pop-up.
 */
export function postAnnouncement(state: GameState, playerId: PlayerId, text: string, source: AnnounceSource): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  // A mute player gets the chat error, so the reason is clear; anyone else not allowed gets one code.
  if (player.alive && isMute(player)) return fail("cant_speak");
  if (!canAnnounceFrom(state, player, source)) return fail("cant_announce");
  if (text.trim().length > MAX_CHAT_LENGTH) return fail("message_too_long");
  // Missing Teeth drops letters, as in chat.
  const body = spokenText(player, text.trim()).trim();
  if (!body) return fail("empty_message");

  const next = cloneState(state);
  const id = (state.announcement?.id ?? 0) + 1;
  next.announcement = { id, text: body, by: player.id, character: player.character, cycle: next.cycle };
  pushChat(next, ANNOUNCEMENTS_CHANNEL, { from: player.id, isBot: player.isBot, text: body, announcement: id });
  const author = findPlayer(next, playerId)!;
  author.announcementSeen = id;
  recordStat(next, author, "announcements_made");
  return { ok: true, state: next };
}

/** `playerId` closed the pop-up of announcement `id`. Only the current one, and only once. */
export function seeAnnouncement(state: GameState, playerId: PlayerId, id: number): ActionResult {
  if (state.phase !== "playing") return fail("game_over");
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  if (state.announcement?.id !== id || player.announcementSeen === id) return fail("nothing_to_acknowledge");
  const next = cloneState(state);
  findPlayer(next, playerId)!.announcementSeen = id;
  return { ok: true, state: next };
}
