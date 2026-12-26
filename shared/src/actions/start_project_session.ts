import { Action, isString } from "./action.ts";
import { canWorkProject } from "../bios.ts";
import { equipmentHere } from "../equipment.ts";
import { logPublic } from "../log.ts";
import { offeredProjects } from "../projectEffects.ts";
import { SESSION_ROOM, sessionProject, startSession } from "../projectRelay.ts";
import type { ProjectId } from "../projects.ts";
import type { GameState, PlayerState } from "../types.ts";

export type StartProjectSessionActionData = { type: "start_project_session"; equipment: string; project: string };

/** Sessions are started only in the Nexus: shown disabled at an auxiliary terminal. */
export const NOT_IN_NEXUS = "not_in_nexus";

/**
 * Start the ship's one session on an offered NERON project (owner, 2026-12-26): free, adds no progress, and until it
 * closes (projectRelay.ts `closeSessions`) only that project can be worked on. The starter holds it like a contributor.
 * Only at the Nexus's core, by whoever could work on the project there. Public room log.
 */
export class StartProjectSessionAction extends Action<StartProjectSessionActionData> {
  override terminal = true;

  constructor() {
    super("start_project_session", { equipment: isString, project: isString });
  }

  override getCandidates(state: Readonly<GameState>, player: Readonly<PlayerState>): StartProjectSessionActionData[] {
    if (!canWorkProject(state, player) || sessionProject(state) !== null) return [];
    const offered = offeredProjects(state, player);
    return equipmentHere(state, player, "NERON_CORE").flatMap((core) =>
      offered.map((project): StartProjectSessionActionData => ({ type: "start_project_session", equipment: core.id, project })),
    );
  }

  override validate(state: Readonly<GameState>, player: Readonly<PlayerState>, target: StartProjectSessionActionData): string | null {
    if (!equipmentHere(state, player, "NERON_CORE").some((core) => core.id === target.equipment)) return "cant_project";
    if (!canWorkProject(state, player)) return "crew_lock";
    if (sessionProject(state) !== null) return "project_session_open";
    if (!offeredProjects(state, player).includes(target.project as ProjectId)) return "invalid_project";
    if (player.room !== SESSION_ROOM) return NOT_IN_NEXUS;
    if (player.statuses.includes("dirty")) return "dirty";
    return null;
  }

  override apply(state: GameState, player: PlayerState, target: StartProjectSessionActionData): void {
    const project = target.project as ProjectId;
    startSession(state, project, player.id);
    logPublic(state, player.room, "projectSessionStarted", { name: player.character, project });
  }
}
