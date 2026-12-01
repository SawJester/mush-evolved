// ---- Shared NERON project progress ---------------------------------------------
// Sharing the offered NERON projects' progress in the NERON feature (owner, 2026-11-30): at a working NERON core, a
// living player with an iTrackie posts the true progress of the projects on offer, in one press. Unlike Botany's and
// PILGRED's shares, nothing is editable, there is no note, and nothing is pinned: it is a chat message carrying the
// cards (`ChatMessage.projects`). Every offered project goes out, those at 0% included.
// Like chat, this is not an Action.

import { canWorkProject } from "./bios.ts";
import { chatChannels, pushChat } from "./chat.ts";
import { equipmentHere } from "./equipment.ts";
import { cloneState, fail, findPlayer, type ActionResult } from "./helpers.ts";
import { offeredProjects } from "./projectEffects.ts";
import type { GameState, PlayerId, PlayerState, SharedProjectCard } from "./types.ts";

/** The cards a share would post now: every offered project's true progress, 0% included. */
export function projectShareCards(state: Readonly<GameState>): SharedProjectCard[] {
  return offeredProjects(state).map((project) => ({ project, percent: state.projects[project] ?? 0 }));
}

/**
 * Whether this player may share the projects' progress now: alive at a working NERON core they may work at, with what
 * opens the NERON feature (an iTrackie, or the rebel base's brain probes), while a project is on offer.
 */
export const canShareProjects = (state: Readonly<GameState>, player: Readonly<PlayerState>): boolean =>
  player.alive &&
  canWorkProject(state, player) &&
  equipmentHere(state, player, "NERON_CORE").length > 0 &&
  chatChannels(state, player).includes("neron") &&
  offeredProjects(state).length > 0;

/** Posts the offered projects' progress to the NERON feature as a message with cards. Free. */
export function shareProjects(state: GameState, playerId: PlayerId): ActionResult {
  const p = findPlayer(state, playerId);
  if (!p || !canShareProjects(state, p)) return fail("projects_share_forbidden");
  const next = cloneState(state);
  pushChat(next, "neron", { from: null, isBot: false, text: "", system: { key: "projectsShared", params: { name: p.character } }, projects: projectShareCards(next) });
  return { ok: true, state: next };
}
