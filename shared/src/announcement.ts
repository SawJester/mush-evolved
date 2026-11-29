// ---- General announcements (#393; owner, 2026-11-28) --------------------------------------------------------------
// The Comms Officer's "Annonce Générale": one free-text announcement for the whole ship at a time. Anyone with Comms
// Officer access (`hasTitleAccess`: the holder, a hack of the Com center they stand at, the freeHacking cheat) or a
// Megaphone in their inventory may post, Mush included, from their own iTrackie (a working one they carry; owner,
// 2026-11-28: Luyten-Ceti's brain probes don't stand in for it here): 0 AP, from any room, no cap. A mute player can't.
// A new one
// replaces the last and it outlives its author and their title. It goes into global chat as an announcement entry
// (`ChatMessage.announcement`) and stays in every view (`PlayerView.announcement`); each player's pop-up shows once
// per announcement (`PlayerState.announcementSeen`). Free text, so posting is a direct input the server moderates
// first (like chat), not an enumerable Action.

import { MAX_CHAT_LENGTH, pushChat } from "./chat.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { ITRACKIE_ITEM } from "./itemIds.ts";
import { isWorking, itemsIn } from "./items.ts";
import { isMute, spokenText } from "./modifiers.ts";
import { isComatose } from "./statuses.ts";
import { hasTitleAccess } from "./titles.ts";
import type { GameState, PlayerId, PlayerState } from "./types.ts";

/** The item that lets anyone post (Haut-Parleur). Reusable: posting never uses it up. */
export const MEGAPHONE_ITEM = "megaphone";

/** Whether `player` carries a Megaphone (in their inventory, not on the floor). */
export function carriesMegaphone(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  return itemsIn(state, { kind: "player", id: player.id }).some((i) => i.type === MEGAPHONE_ITEM);
}

/**
 * Whether `player` may post a general announcement now (`PlayerView.canAnnounce`): alive, awake, in play, not mute,
 * carrying a working iTrackie (the action is on it; owner 2026-11-28), and with Comms Officer access or a Megaphone.
 */
export function canAnnounce(state: Readonly<GameState>, player: Readonly<PlayerState>): boolean {
  if (state.phase !== "playing" || !player.alive || isComatose(state, player) || isMute(player)) return false;
  if (!itemsIn(state, { kind: "player", id: player.id }).some((i) => i.type === ITRACKIE_ITEM && isWorking(i))) return false;
  return hasTitleAccess(state, player, "comms_officer") || carriesMegaphone(state, player);
}

/**
 * Posts `text` (already moderated by the server) as the ship's general announcement, replacing the current one, with
 * its entry in global chat. The author has seen it: they get a confirmation, not the pop-up.
 */
export function postAnnouncement(state: GameState, playerId: PlayerId, text: string): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  // A mute player gets the chat error, so the reason is clear; anyone else not allowed gets one code.
  if (player.alive && isMute(player)) return fail("cant_speak");
  if (!canAnnounce(state, player)) return fail("cant_announce");
  if (text.trim().length > MAX_CHAT_LENGTH) return fail("message_too_long");
  // Missing Teeth drops letters, as in chat.
  const body = spokenText(player, text.trim()).trim();
  if (!body) return fail("empty_message");

  const next = cloneState(state);
  const id = (state.announcement?.id ?? 0) + 1;
  next.announcement = { id, text: body, by: player.id, character: player.character, cycle: next.cycle };
  pushChat(next, "global", { from: player.id, isBot: player.isBot, text: body, announcement: id });
  findPlayer(next, playerId)!.announcementSeen = id;
  return { ok: true, state: next };
}

/** `playerId` closed the pop-up of announcement `id`. Only the current one, and only once. */
export function seeAnnouncement(state: GameState, playerId: PlayerId, id: number): ActionResult {
  const player = findPlayer(state, playerId);
  if (!player) return fail("unknown_player");
  if (state.announcement?.id !== id || player.announcementSeen === id) return fail("nothing_to_acknowledge");
  const next = cloneState(state);
  findPlayer(next, playerId)!.announcementSeen = id;
  return { ok: true, state: next };
}
