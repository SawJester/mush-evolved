import { PROJECT_COMPLETE, PROJECT_IDS, type ActionOption, type PlayerView, type ProjectId, type RoomId } from "@mush2/shared";
import { hasBotSkill } from "../duties.ts";
import { canAfford, where } from "./blocks.ts";
import type { BotMemory, Goal, GoalDef } from "./types.ts";
import { deskWorkReserve, mostAdvanced, workAt } from "./work.ts";

/**
 * Projects the crew works on first, in order, before any other (#428). Fire Detector alone for now (owner, 2026-11-14), so
 * the survival harness measures its effect by itself; the rest fall back to the most advanced.
 */
export const BOT_PROJECT_ORDER: readonly ProjectId[] = ["FIRE_SENSOR"];

/** Bots never work from an auxiliary terminal: it can only join a session started in the Nexus (#830). Using sessions well is #448. */
const CORE_ROOM: RoomId = "NEXUS_ROOM";

/**
 * Work on the open session's project; with none open, start one on the first offered project in `BOT_PROJECT_ORDER`, else
 * on the most advanced one.
 */
export function pickProject(view: PlayerView): ActionOption | undefined {
  const work = view.actions.find((o) => o.action.type === "project");
  if (work) return work;
  for (const id of BOT_PROJECT_ORDER) {
    const option = view.actions.find((o) => o.action.type === "start_project_session" && o.action.project === id);
    if (option) return option;
  }
  return mostAdvanced(view, "start_project_session", (a) => view.projects[a.project] ?? 0);
}

/**
 * Work on a NERON project at the core, the open session's, or start a session: those in `BOT_PROJECT_ORDER` first, then the most advanced. Designer and Computer points make a round free. Refuses
 * dirty players, like research; `assumeClean` asks as if the bot were clean (for the shower goal).
 */
export function projectOptions(view: PlayerView, memory: BotMemory, assumeClean = false): Goal[] {
  if (!assumeClean && view.statuses.includes("dirty")) return [];
  if (PROJECT_IDS.every((id) => (view.projects[id] ?? 0) >= PROJECT_COMPLETE)) return [];
  if (view.bios?.crew_lock === "projects" && !hasBotSkill(view, "designer")) return [];
  const free = view.you.resources.core > 0 || view.you.resources.comp > 0;
  const cost = free ? 0 : view.config.projectAp;
  if (memory.ended.has(`project:${CORE_ROOM}`)) return [];
  if (view.you.room === CORE_ROOM && pickProject(view) === undefined) return [];
  if (!canAfford(view, CORE_ROOM, cost, deskWorkReserve(view, memory), memory)) return [];
  return [workAt("project", CORE_ROOM, `Work on NERON projects at a terminal ${where(view, CORE_ROOM)}: the open session's, or start one, Fire Detector first, then the most advanced`, pickProject, deskWorkReserve)];
}

export const project: GoalDef = { id: "project", priority: 50, options: (view, memory) => projectOptions(view, memory) };
